import * as FramePacket from '../core/FramePacket.ts'
import * as Geometry from '../core/Geometry.ts'
import type * as SceneFrame from '../core/SceneFrame.ts'
import type { RenderThread, RenderThreadOptions } from './RenderThread.ts'
import {
  allocateRing,
  COMMAND_CAPACITY,
  COMMAND_WORDS,
  COMMANDS_ONLY,
  CTL_BUSY_MICROS,
  CTL_COMMANDS_APPLIED,
  CTL_DONE,
  CTL_EVENT,
  CTL_FLUSH,
  CTL_HEAD,
  CTL_TAIL,
  CTL_WORDS,
  type FromWorker,
  type InitMessage,
  NO_TEXT_SLOT,
  PACKET_WORDS,
  type ReserveMessage,
  type ResizeMessage,
  type Ring,
  SLOT_COMMAND_END,
  SLOT_COUNT,
  SLOT_HEADER_WORDS,
  SLOT_PACKET_BYTES,
  slotWords,
  type ToWorker,
  TRANSFORM_FLOATS,
  writeMaterial,
} from './renderThreadProtocol.ts'

interface Client {
  readonly worker: Worker
  readonly control: Int32Array
  readonly commandWords: Uint32Array
  readonly commandFloats: Float32Array
  ring: Ring
  stride: number
  head: number
  commandHead: number
  flushGeneration: number
  transforms: Float32Array
  viewWords: Uint32Array
  viewFloats: Float32Array
  viewSlot: number
  lastCount: number
}

const send = (worker: Worker, message: ToWorker, transfer: Array<Transferable> = []): void => {
  worker.postMessage(message, transfer)
}

const awaitMessage = (worker: Worker, expected: FromWorker['type']): Promise<void> =>
  new Promise((resolve, reject) => {
    const onMessage = (event: MessageEvent<FromWorker>): void => {
      const { data } = event
      if (data.type === 'error') {
        worker.removeEventListener('message', onMessage)
        reject(new Error(data.message))
      } else if (data.type === expected) {
        worker.removeEventListener('message', onMessage)
        resolve()
      }
    }
    worker.addEventListener('message', onMessage)
  })

const wake = (client: Client): void => {
  Atomics.add(client.control, CTL_EVENT, 1)
  Atomics.notify(client.control, CTL_EVENT, 1)
}

const bindSlot = (client: Client): void => {
  const { ring } = client
  const slot = client.head % ring.frames
  if (slot === client.viewSlot) return
  const packetBase = slot * client.stride + SLOT_HEADER_WORDS
  const previous = client.transforms
  client.transforms = ring.floats.subarray(
    packetBase + PACKET_WORDS,
    packetBase + PACKET_WORDS + ring.capacity * TRANSFORM_FLOATS,
  )
  const carried = client.lastCount * TRANSFORM_FLOATS
  if (carried > 0 && previous.length >= carried) {
    client.transforms.set(previous.subarray(0, carried))
  }
  client.viewWords = ring.words.subarray(packetBase, packetBase + PACKET_WORDS)
  client.viewFloats = ring.floats.subarray(packetBase, packetBase + PACKET_WORDS)
  client.viewSlot = slot
}

const publish = (client: Client, count: number, packetBytes: number): boolean => {
  const { ring, control } = client
  if (client.head - Atomics.load(control, CTL_TAIL) >= ring.frames) return false
  const base = (client.head % ring.frames) * client.stride
  ring.words[base + SLOT_COUNT] = count
  ring.words[base + SLOT_PACKET_BYTES] = packetBytes
  ring.words[base + SLOT_COMMAND_END] = client.commandHead
  if (count !== COMMANDS_ONLY) client.lastCount = count
  client.head++
  Atomics.store(control, CTL_HEAD, client.head)
  wake(client)
  return true
}

const flush = async (client: Client): Promise<void> => {
  const { control } = client
  client.flushGeneration++
  Atomics.store(control, CTL_FLUSH, client.flushGeneration)
  wake(client)
  for (;;) {
    const done = Atomics.load(control, CTL_DONE)
    if (done === client.flushGeneration) return
    const waiting = Atomics.waitAsync(control, CTL_DONE, done)
    if (waiting.async) await waiting.value
  }
}

const reserve = async (client: Client, count: number): Promise<void> => {
  if (count <= client.ring.capacity) return
  await flush(client)
  const next = allocateRing(Math.max(count, client.ring.capacity * 2), client.ring.frames)
  const reserved = awaitMessage(client.worker, 'reserved')
  const message: ReserveMessage = {
    type: 'reserve',
    ring: next.buffer,
    capacity: next.capacity,
    frames: next.frames,
  }
  send(client.worker, message)
  await reserved
  const kept = client.transforms.slice(0, client.lastCount * TRANSFORM_FLOATS)
  client.ring = next
  client.stride = slotWords(next.capacity)
  client.head = 0
  client.viewSlot = -1
  client.transforms = kept
}

const setInstance = (client: Client, index: number, spec: SceneFrame.InstanceSpec): void => {
  while (
    client.commandHead - Atomics.load(client.control, CTL_COMMANDS_APPLIED) >=
    COMMAND_CAPACITY
  ) {
    publish(client, COMMANDS_ONLY, 0)
  }
  const at = (client.commandHead % COMMAND_CAPACITY) * COMMAND_WORDS
  client.commandWords[at] = index
  client.commandWords[at + 1] = Geometry.geometryKindToWire[spec.geometry]
  client.commandWords[at + 2] = spec.textSlot ?? NO_TEXT_SLOT
  client.commandWords[at + 3] = spec.unlit === true ? 1 : 0
  writeMaterial(client.commandFloats, at + 4, spec.material)
  client.commandHead++
}

const render = (client: Client, view: SceneFrame.SceneView, count: number): boolean => {
  bindSlot(client)
  const encodeError = FramePacket.encodeViewIntoWords(view, client.viewFloats, client.viewWords, 0)
  if (encodeError !== undefined) throw encodeError
  return publish(client, count, FramePacket.viewByteLength(view))
}

const start = async (options: RenderThreadOptions): Promise<Client> => {
  const { worker } = options
  const capacity = Math.max(1, Math.floor(options.capacity ?? 256))
  const frames = Math.max(2, Math.floor(options.queueFrames ?? 3))
  const controlBuffer = new SharedArrayBuffer(CTL_WORDS * 4)
  const commandBuffer = new SharedArrayBuffer(COMMAND_WORDS * COMMAND_CAPACITY * 4)
  const ring = allocateRing(capacity, frames)
  worker.addEventListener('message', (event: MessageEvent<FromWorker>) => {
    if (event.data.type === 'error') options.onError?.(event.data.message)
  })
  const ready = awaitMessage(worker, 'ready')
  const canvas = options.canvas.transferControlToOffscreen()
  const wasmUrl =
    options.wasmUrl === undefined
      ? undefined
      : options.wasmUrl instanceof URL
        ? options.wasmUrl.href
        : options.wasmUrl
  const init: InitMessage = {
    type: 'init',
    canvas,
    ...(wasmUrl === undefined ? {} : { wasmUrl }),
    width: options.width,
    height: options.height,
    control: controlBuffer,
    commands: commandBuffer,
    ring: ring.buffer,
    capacity,
    frames,
  }
  send(worker, init, [canvas])
  await ready
  return {
    worker,
    control: new Int32Array(controlBuffer),
    commandWords: new Uint32Array(commandBuffer),
    commandFloats: new Float32Array(commandBuffer),
    ring,
    stride: slotWords(capacity),
    head: 0,
    commandHead: 0,
    flushGeneration: 0,
    transforms: new Float32Array(0),
    viewWords: new Uint32Array(0),
    viewFloats: new Float32Array(0),
    viewSlot: -1,
    lastCount: 0,
  }
}

export const connectImpl = async (options: RenderThreadOptions): Promise<RenderThread> => {
  if (!globalThis.crossOriginIsolated) {
    throw new Error('A render thread needs a cross-origin isolated page (COOP and COEP headers)')
  }
  const client = await start(options)
  const dispose = (): void => {
    send(client.worker, { type: 'dispose' })
  }
  return {
    reserve: (count) => reserve(client, count),
    transforms: () => {
      bindSlot(client)
      return client.transforms
    },
    set: (index, spec) => {
      setInstance(client, index, spec)
    },
    render: (view, count) => render(client, view, count),
    flush: () => flush(client),
    stats: () => ({
      frames: Atomics.load(client.control, CTL_TAIL),
      busyMs: Atomics.load(client.control, CTL_BUSY_MICROS) / 1000,
    }),
    resize: (width, height) => {
      const message: ResizeMessage = { type: 'resize', width, height }
      send(client.worker, message)
    },
    dispose,
    [Symbol.dispose]: dispose,
  }
}
