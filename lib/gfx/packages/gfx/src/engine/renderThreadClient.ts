import * as FramePacket from '../core/FramePacket.ts'
import * as Geometry from '../core/Geometry.ts'
import type * as SceneFrame from '../core/SceneFrame.ts'
import type {
  Vec3 as BindgenVec3,
  CustomMeshHandle,
  PlaneRaycastHit,
  ShapedTextExtrudeOptions,
  ShapedTextMeshResult,
  SparseMeshDraw,
  SurfaceHandle,
  SvgExtrudeMeshResult,
  SvgExtrudeOptions,
  SvgHitResult,
  SvgSecurityMode,
  UiHitMirrorEntry,
  WorldPlaneConfig,
} from '../generated/_core.ts'
import type { UiSurfaceExtrudeInput } from './createEngine.ts'
import type { RenderThread, RenderThreadOptions, SyncHitTestResult } from './RenderThread.ts'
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
  CTL_HIT_SNAPSHOT_REV,
  CTL_TAIL,
  CTL_WORDS,
  type FromWorker,
  type InitMessage,
  NO_TEXT_SLOT,
  PACKET_WORDS,
  type ReserveMessage,
  type ResizeMessage,
  type ResourceRpcMessage,
  type ResourceRpcOp,
  type Ring,
  sameSurface,
  SLOT_COMMAND_END,
  SLOT_COUNT,
  SLOT_HEADER_WORDS,
  SLOT_PACKET_BYTES,
  SLOT_RESOURCE_SEQ,
  slotWords,
  type ToWorker,
  TRANSFORM_FLOATS,
  type WorkerEndpoint,
  type WorkerSurfaceHitSnapshot,
  writeMaterial,
} from './renderThreadProtocol.ts'
import type { WorkerHitTestResult } from './renderThreadServer.ts'

export type ClientEndpoint = WorkerEndpoint<FromWorker, ToWorker>

export interface ConnectEndpointOptions extends Omit<RenderThreadOptions, 'worker' | 'canvas'> {
  readonly endpoint: ClientEndpoint
  readonly canvas?: HTMLCanvasElement | OffscreenCanvas | undefined
  readonly transferCanvas?: (() => OffscreenCanvas) | undefined
}

interface PendingRpc {
  readonly resolve: (value: unknown) => void
  readonly reject: (reason: Error) => void
}

interface Client {
  readonly endpoint: ClientEndpoint
  readonly control: Int32Array
  readonly commandWords: Uint32Array
  readonly commandFloats: Float32Array
  readonly pendingRpcs: Map<number, PendingRpc>
  ring: Ring
  stride: number
  head: number
  commandHead: number
  resourceSeq: number
  flushGeneration: number
  mirrorRev: number
  mirrorSnapshots: readonly WorkerSurfaceHitSnapshot[]
  transforms: Float32Array
  viewWords: Uint32Array
  viewFloats: Float32Array
  viewSlot: number
  lastCount: number
  readonly detachListener: () => void
  disposed: boolean
}

const send = (
  endpoint: ClientEndpoint,
  message: ToWorker,
  transfer: Array<Transferable> = [],
): void => {
  endpoint.postMessage(message, transfer)
}

const awaitMessage = (endpoint: ClientEndpoint, expected: FromWorker['type']): Promise<void> =>
  new Promise((resolve, reject) => {
    const onMessage = (event: MessageEvent<FromWorker>): void => {
      const { data } = event
      if (data.type === 'error') {
        endpoint.removeEventListener('message', onMessage)
        reject(new Error(data.message))
      } else if (data.type === expected) {
        endpoint.removeEventListener('message', onMessage)
        resolve()
      }
    }
    endpoint.addEventListener('message', onMessage)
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
  ring.words[base + SLOT_RESOURCE_SEQ] = client.resourceSeq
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
  const reserved = awaitMessage(client.endpoint, 'reserved')
  const message: ReserveMessage = {
    type: 'reserve',
    ring: next.buffer,
    capacity: next.capacity,
    frames: next.frames,
  }
  send(client.endpoint, message)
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

const sendRpc = <T>(client: Client, op: ResourceRpcOp): Promise<T> => {
  if (client.disposed) {
    return Promise.reject(new Error('RenderThread has been disposed'))
  }
  const nextSeq = client.resourceSeq + 1
  const msg: ResourceRpcMessage = { type: 'rpc', seq: nextSeq, op }
  const promise = new Promise<T>((resolve, reject) => {
    client.pendingRpcs.set(nextSeq, {
      resolve: resolve as (value: unknown) => void,
      reject,
    })
  })
  try {
    send(client.endpoint, msg)
  } catch (cause) {
    client.pendingRpcs.delete(nextSeq)
    return Promise.reject(cause instanceof Error ? cause : new Error(String(cause)))
  }
  client.resourceSeq = nextSeq
  wake(client)
  return promise
}

const scanSnapshot = (
  snap: WorkerSurfaceHitSnapshot,
  x: number,
  y: number,
): SyncHitTestResult | undefined => {
  for (let i = 0; i < snap.entries.length; i++) {
    const e = snap.entries[i]
    if (e === undefined) continue
    if (x >= e.minX && x < e.maxX && y >= e.minY && y < e.maxY) {
      return e.ambiguous
        ? { kind: 'ambiguous', surface: snap.surface }
        : { kind: 'hit', surface: snap.surface, nodeId: e.nodeId }
    }
  }
  return undefined
}

const hitTestSync = (
  client: Client,
  x: number,
  y: number,
  surface?: SurfaceHandle,
): SyncHitTestResult => {
  const workerRev = Atomics.load(client.control, CTL_HIT_SNAPSHOT_REV)
  if (workerRev !== client.mirrorRev) {
    return surface === undefined ? { kind: 'ambiguous' } : { kind: 'ambiguous', surface }
  }
  if (surface !== undefined) {
    const snap = client.mirrorSnapshots.find((s) => sameSurface(s.surface, surface))
    if (snap === undefined) return { kind: 'ambiguous', surface }
    return scanSnapshot(snap, x, y) ?? { kind: 'miss' }
  }
  for (const snap of client.mirrorSnapshots) {
    if (!snap.overlay) break
    const res = scanSnapshot(snap, x, y)
    if (res !== undefined) return res
  }
  return { kind: 'miss' }
}

const hitTest = async (
  client: Client,
  x: number,
  y: number,
  surface?: SurfaceHandle,
  timeSec = 0,
): Promise<WorkerHitTestResult | undefined> => {
  const quick = hitTestSync(client, x, y, surface)
  if (quick.kind === 'miss') return undefined
  if (quick.kind === 'hit') return { kind: 'ui', surface: quick.surface, nodeId: quick.nodeId }
  const target = quick.surface ?? surface
  return sendRpc<WorkerHitTestResult | undefined>(client, {
    kind: 'resolveHit',
    x,
    y,
    ...(target === undefined ? {} : { surface: target }),
    timeSec,
  })
}

const start = async (options: ConnectEndpointOptions): Promise<Client> => {
  const { endpoint } = options
  const capacity = Math.max(1, Math.floor(options.capacity ?? 256))
  const frames = Math.max(2, Math.floor(options.queueFrames ?? 3))
  const controlBuffer = new SharedArrayBuffer(CTL_WORDS * 4)
  const commandBuffer = new SharedArrayBuffer(COMMAND_WORDS * COMMAND_CAPACITY * 4)
  const ring = allocateRing(capacity, frames)
  const pendingRpcs = new Map<number, PendingRpc>()

  const client: Client = {
    endpoint,
    control: new Int32Array(controlBuffer),
    commandWords: new Uint32Array(commandBuffer),
    commandFloats: new Float32Array(commandBuffer),
    pendingRpcs,
    ring,
    stride: slotWords(capacity),
    head: 0,
    commandHead: 0,
    resourceSeq: 0,
    flushGeneration: 0,
    mirrorRev: 0,
    mirrorSnapshots: [],
    transforms: new Float32Array(0),
    viewWords: new Uint32Array(0),
    viewFloats: new Float32Array(0),
    viewSlot: -1,
    lastCount: 0,
    detachListener: () => {},
    disposed: false,
  }

  const onMessage = (event: MessageEvent<FromWorker>): void => {
    const { data } = event
    if (data.type === 'error') {
      options.onError?.(data.message)
      return
    }
    if (data.type === 'rpcResult') {
      const pending = pendingRpcs.get(data.seq)
      if (pending === undefined) return
      pendingRpcs.delete(data.seq)
      if (data.ok) {
        pending.resolve(data.value)
      } else {
        const err = new Error(data.message)
        if (data.tag !== undefined) err.name = data.tag
        pending.reject(err)
      }
      return
    }
    if (data.type === 'hitSnapshot') {
      if (data.rev > client.mirrorRev) {
        client.mirrorRev = data.rev
        client.mirrorSnapshots = data.entries
      }
    }
  }
  endpoint.addEventListener('message', onMessage)
  ;(client as { detachListener: () => void }).detachListener = () => {
    endpoint.removeEventListener('message', onMessage)
  }

  const ready = awaitMessage(endpoint, 'ready')
  let offscreen: OffscreenCanvas
  const transferList: Array<Transferable> = []
  if (options.transferCanvas !== undefined) {
    offscreen = options.transferCanvas()
    transferList.push(offscreen)
  } else if (options.canvas !== undefined) {
    if ('transferControlToOffscreen' in options.canvas) {
      offscreen = options.canvas.transferControlToOffscreen()
      transferList.push(offscreen)
    } else {
      offscreen = options.canvas
      transferList.push(offscreen)
    }
  } else {
    offscreen = {} as OffscreenCanvas
  }

  const wasmUrl =
    options.wasmUrl === undefined
      ? undefined
      : options.wasmUrl instanceof URL
        ? options.wasmUrl.href
        : options.wasmUrl
  const init: InitMessage = {
    type: 'init',
    canvas: offscreen,
    ...(options.profile === undefined ? {} : { profile: options.profile }),
    ...(wasmUrl === undefined ? {} : { wasmUrl }),
    ...(options.initialFonts === undefined ? {} : { initialFonts: options.initialFonts }),
    width: options.width,
    height: options.height,
    control: controlBuffer,
    commands: commandBuffer,
    ring: ring.buffer,
    capacity,
    frames,
  }
  send(endpoint, init, transferList)
  await ready
  return client
}

export const connectEndpoint = async (options: ConnectEndpointOptions): Promise<RenderThread> => {
  const client = await start(options)
  const dispose = (): void => {
    if (client.disposed) return
    client.disposed = true
    send(client.endpoint, { type: 'dispose' })
    client.detachListener()
    for (const pending of client.pendingRpcs.values()) {
      pending.reject(new Error('RenderThread disposed'))
    }
    client.pendingRpcs.clear()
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
      send(client.endpoint, message)
    },
    loadFont: (bytes) => sendRpc(client, { kind: 'loadFont', bytes }),
    registerFont: (bytes) => sendRpc<number>(client, { kind: 'registerFont', bytes }),
    setText: (slot, text, textOpts) =>
      sendRpc<SceneFrame.TextMeshMetrics>(client, {
        kind: 'setText',
        slot,
        text,
        options: textOpts,
      }),
    clearText: (slot) => sendRpc(client, { kind: 'clearText', slot }),
    createUiSurface: (width, height) =>
      sendRpc<SurfaceHandle>(client, { kind: 'createUiSurface', width, height }),
    uiApplyMutations: (surface, wire) =>
      sendRpc(client, { kind: 'uiApplyMutations', surface, wire }),
    uiFocusSurface: (surface) => sendRpc(client, { kind: 'uiFocusSurface', surface }),
    createSvgSurface: (markup, width, height) =>
      sendRpc<SurfaceHandle>(client, { kind: 'createSvgSurface', markup, width, height }),
    createSvgSurfaceWithMode: (markup, mode: SvgSecurityMode, width, height) =>
      sendRpc<SurfaceHandle>(client, { kind: 'createSvgSurface', markup, mode, width, height }),
    registerSvgAsset: (url, bytes, mediaType) =>
      sendRpc(client, {
        kind: 'registerSvgAsset',
        url,
        bytes,
        ...(mediaType === undefined ? {} : { mediaType }),
      }),
    removeSvgAsset: (url) => sendRpc(client, { kind: 'removeSvgAsset', url }),
    resizeSurface: (surface, width, height) =>
      sendRpc(client, { kind: 'resizeSurface', surface, width, height }),
    setSurfaceScale: (surface, scale) =>
      sendRpc(client, { kind: 'setSurfaceScale', surface, scale }),
    destroySurface: (surface) => sendRpc(client, { kind: 'destroySurface', surface }),
    setOverlaySurfaces: (surfaces) => sendRpc(client, { kind: 'setOverlaySurfaces', surfaces }),
    connectSurfaces: (producer, consumer) =>
      sendRpc(client, { kind: 'connectSurfaces', producer, consumer }),
    disconnectSurfaces: (producer, consumer) =>
      sendRpc(client, { kind: 'disconnectSurfaces', producer, consumer }),
    setWorldPlanes: (planes: readonly WorldPlaneConfig[]) =>
      sendRpc(client, { kind: 'setWorldPlanes', planes }),
    raycastWorldPlanes: (origin: BindgenVec3, dir: BindgenVec3) =>
      sendRpc<PlaneRaycastHit>(client, { kind: 'raycastWorldPlanes', origin, dir }),
    setMode2Root: (root, canvasSurfaceId) =>
      sendRpc(client, {
        kind: 'setMode2Root',
        root,
        ...(canvasSurfaceId === undefined ? {} : { canvasSurfaceId }),
      }),
    createCustomMesh: (vertices, indices) =>
      sendRpc<CustomMeshHandle>(client, { kind: 'createCustomMesh', vertices, indices }),
    destroyCustomMesh: (mesh) => sendRpc(client, { kind: 'destroyCustomMesh', mesh }),
    setSparseDraws: (draws: readonly SparseMeshDraw[]) =>
      sendRpc(client, { kind: 'setSparseDraws', draws }),
    extrudeShapedText: (text, textOpts: ShapedTextExtrudeOptions) =>
      sendRpc<ShapedTextMeshResult>(client, {
        kind: 'extrudeShapedText',
        text,
        options: textOpts,
      }),
    extrudeUiSurface: (surface, uiOpts: UiSurfaceExtrudeInput) =>
      sendRpc<ShapedTextMeshResult>(client, {
        kind: 'extrudeUiSurface',
        surface,
        options: { ...uiOpts, timeSec: uiOpts.timeSec ?? 0 },
      }),
    extrudeSvg: (markup, svgOpts: SvgExtrudeOptions) =>
      sendRpc<SvgExtrudeMeshResult>(client, { kind: 'extrudeSvg', markup, options: svgOpts }),
    svgHitTest: (surface, x, y) => sendRpc<SvgHitResult>(client, { kind: 'svgHitTest', surface, x, y }),
    uiHitSnapshot: (surface, timeSec = 0) =>
      sendRpc<readonly UiHitMirrorEntry[]>(client, { kind: 'uiHitSnapshot', surface, timeSec }),
    uiHitTest: (surface, x, y, timeSec = 0) =>
      sendRpc<number>(client, { kind: 'uiHitTest', surface, x, y, timeSec }),
    updateShaderGraph: (spec) =>
      sendRpc<SceneFrame.ShaderUpdateOutcome>(client, { kind: 'updateShaderGraph', spec }),
    hitTestSync: (x, y, surface) => hitTestSync(client, x, y, surface),
    hitTest: (x, y, surface, timeSec = 0) => hitTest(client, x, y, surface, timeSec),
    hitSnapshotRev: () => ({
      workerRev: Atomics.load(client.control, CTL_HIT_SNAPSHOT_REV),
      mirrorRev: client.mirrorRev,
    }),
    dispose,
    [Symbol.dispose]: dispose,
  }
}

export const connectImpl = async (options: RenderThreadOptions): Promise<RenderThread> => {
  if (!globalThis.crossOriginIsolated) {
    throw new Error('A render thread needs a cross-origin isolated page (COOP and COEP headers)')
  }
  return connectEndpoint({
    ...options,
    endpoint: options.worker,
    transferCanvas: () => options.canvas.transferControlToOffscreen(),
  })
}
