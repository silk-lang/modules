import * as Geometry from '../core/Geometry.ts'
import { createEngine, type GfxEngine } from './createEngine.ts'
import type { InstanceTable } from './instanceTable.ts'
import {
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
  type FromWorker,
  type InitMessage,
  makeRing,
  NO_TEXT_SLOT,
  PACKET_WORDS,
  readMaterial,
  type ReserveMessage,
  type Ring,
  SLOT_COMMAND_END,
  SLOT_COUNT,
  SLOT_HEADER_WORDS,
  SLOT_PACKET_BYTES,
  slotWords,
  type ToWorker,
  TRANSFORM_FLOATS,
} from './renderThreadProtocol.ts'

interface Served {
  readonly engine: GfxEngine
  readonly table: InstanceTable
  readonly control: Int32Array
  readonly commandWords: Uint32Array
  readonly commandFloats: Float32Array
  ring: Ring
  tail: number
  commandsApplied: number
  flushSeen: number
  stopped: boolean
}

const reply = (message: FromWorker): void => {
  postMessage(message)
}

const fail = (message: string): void => {
  reply({ type: 'error', message })
}

const describe = (cause: unknown): string =>
  cause instanceof Error ? cause.message : String(cause)

const applyCommands = (served: Served, end: number): void => {
  const { table, commandWords, commandFloats } = served
  while (served.commandsApplied < end) {
    const at = (served.commandsApplied % COMMAND_CAPACITY) * COMMAND_WORDS
    const textSlot = commandWords[at + 2] ?? NO_TEXT_SLOT
    const error = table.set(commandWords[at] ?? 0, {
      geometry: Geometry.wireToGeometryKind(commandWords[at + 1] ?? 0) ?? 'sphere',
      material: readMaterial(commandFloats, at + 4),
      unlit: (commandWords[at + 3] ?? 0) !== 0,
      ...(textSlot === NO_TEXT_SLOT ? {} : { textSlot }),
    })
    if (error !== undefined) fail(error.message)
    served.commandsApplied++
  }
  Atomics.store(served.control, CTL_COMMANDS_APPLIED, served.commandsApplied)
}

const drawFrame = (served: Served): void => {
  const { ring, table } = served
  const base = (served.tail % ring.frames) * slotWords(ring.capacity)
  const count = ring.words[base + SLOT_COUNT] ?? 0
  applyCommands(served, ring.words[base + SLOT_COMMAND_END] ?? 0)
  if (count !== COMMANDS_ONLY) {
    const packetBase = base + SLOT_HEADER_WORDS
    const first = packetBase + PACKET_WORDS
    table.transforms().set(ring.floats.subarray(first, first + count * TRANSFORM_FLOATS))
    const packetBytes = ring.words[base + SLOT_PACKET_BYTES] ?? 0
    const packet = ring.bytes.subarray(packetBase * 4, packetBase * 4 + packetBytes)
    const error = table.compose(count) ?? table.renderEncoded(packet, count)
    if (error !== undefined) fail(error.message)
  }
  served.tail++
  Atomics.store(served.control, CTL_TAIL, served.tail)
}

const drawPending = (served: Served): void => {
  const { control } = served
  if (served.tail >= Atomics.load(control, CTL_HEAD)) return
  const started = performance.now()
  while (served.tail < Atomics.load(control, CTL_HEAD)) drawFrame(served)
  Atomics.add(control, CTL_BUSY_MICROS, Math.round((performance.now() - started) * 1000))
}

const pump = async (served: Served): Promise<void> => {
  const { control } = served
  while (!served.stopped) {
    const event = Atomics.load(control, CTL_EVENT)
    drawPending(served)
    const flush = Atomics.load(control, CTL_FLUSH)
    if (flush === served.flushSeen) {
      const waiting = Atomics.waitAsync(control, CTL_EVENT, event)
      if (waiting.async) await waiting.value
    } else {
      served.flushSeen = flush
      await served.engine.gpuIdle()
      Atomics.store(control, CTL_DONE, flush)
      Atomics.notify(control, CTL_DONE)
    }
  }
}

const start = async (message: InitMessage): Promise<Served> => {
  const engine = await createEngine({
    ...(message.wasmUrl === undefined ? {} : { wasmUrl: message.wasmUrl }),
    canvas: message.canvas,
    width: message.width,
    height: message.height,
    canvasSelector: '#silk-gfx-render-thread',
    onUncapturedError: fail,
  })
  const table = engine.instances
  const reserveError = table.reserve(message.capacity)
  if (reserveError !== undefined) {
    engine.dispose()
    throw reserveError
  }
  return {
    engine,
    table,
    control: new Int32Array(message.control),
    commandWords: new Uint32Array(message.commands),
    commandFloats: new Float32Array(message.commands),
    ring: makeRing(message.ring, message.capacity, message.frames),
    tail: 0,
    commandsApplied: 0,
    flushSeen: 0,
    stopped: false,
  }
}

const growRing = (served: Served, message: ReserveMessage): void => {
  const reserveError = served.table.reserve(message.capacity)
  if (reserveError !== undefined) throw reserveError
  served.ring = makeRing(message.ring, message.capacity, message.frames)
  served.tail = 0
  Atomics.store(served.control, CTL_TAIL, 0)
  Atomics.store(served.control, CTL_HEAD, 0)
  reply({ type: 'reserved' })
}

const stop = (served: Served): void => {
  served.stopped = true
  Atomics.notify(served.control, CTL_EVENT)
  served.engine.dispose()
  close()
}

export const serveImpl = (): void => {
  let served: Served | undefined
  const handle = async (message: ToWorker): Promise<void> => {
    if (message.type === 'init') {
      const started = await start(message)
      served = started
      reply({ type: 'ready' })
      void pump(started).catch((cause: unknown) => {
        fail(describe(cause))
      })
      return
    }
    if (served === undefined) return
    if (message.type === 'reserve') growRing(served, message)
    else if (message.type === 'resize') served.engine.resize(message.width, message.height)
    else stop(served)
  }
  addEventListener('message', (event: MessageEvent<ToWorker>) => {
    void handle(event.data).catch((cause: unknown) => {
      fail(describe(cause))
    })
  })
}
