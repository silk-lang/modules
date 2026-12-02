import * as Err from '../core/Error.ts'
import * as Geometry from '../core/Geometry.ts'
import type { SurfaceHandle, UiHitMirrorEntry } from '../generated/_core.ts'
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
  CTL_HIT_SNAPSHOT_REV,
  CTL_TAIL,
  type FromWorker,
  type InitMessage,
  makeRing,
  NO_TEXT_SLOT,
  PACKET_WORDS,
  readMaterial,
  type ReserveMessage,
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
  surfaceKey,
  type ToWorker,
  TRANSFORM_FLOATS,
  type WorkerEndpoint,
  type WorkerSurfaceHitSnapshot,
} from './renderThreadProtocol.ts'

export type ServerEndpoint = WorkerEndpoint<ToWorker, FromWorker>

export type WorkerHitTestResult =
  | { readonly kind: 'ui'; readonly surface: SurfaceHandle; readonly nodeId: number }
  | {
      readonly kind: 'svg'
      readonly surface: SurfaceHandle
      readonly hit: import('../generated/_core.ts').SvgHitResult
    }

interface TrackedSurface {
  readonly handle: SurfaceHandle
  readonly kind: 'ui' | 'svg'
  width: number
  height: number
}

interface Served {
  readonly endpoint: ServerEndpoint
  readonly engine: GfxEngine
  readonly table: InstanceTable
  readonly control: Int32Array
  readonly commandWords: Uint32Array
  readonly commandFloats: Float32Array
  readonly pendingRpcs: Map<number, ResourceRpcMessage>
  readonly rpcWaiters: Set<() => void>
  readonly trackedSurfaces: Map<string, TrackedSurface>
  overlayOrder: SurfaceHandle[]
  ring: Ring
  tail: number
  commandsApplied: number
  retiredRpcSeq: number
  flushSeen: number
  hitSnapshotRev: number
  lastHitSignature: string
  stopped: boolean
  readonly closeOnStop: boolean
}

const reply = (endpoint: ServerEndpoint, message: FromWorker): void => {
  endpoint.postMessage(message, [])
}

const fail = (endpoint: ServerEndpoint, message: string): void => {
  reply(endpoint, { type: 'error', message })
}

const describe = (cause: unknown): string =>
  cause instanceof Error ? cause.message : String(cause)

const wakeWaiters = (served: Served): void => {
  if (served.rpcWaiters.size === 0) return
  const waiters = Array.from(served.rpcWaiters)
  served.rpcWaiters.clear()
  for (const wake of waiters) wake()
}

const waitForRpcOrStop = (served: Served): Promise<void> =>
  new Promise((resolve) => {
    served.rpcWaiters.add(resolve)
  })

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
    if (error !== undefined) fail(served.endpoint, error.message)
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
    try {
      const error = table.compose(count) ?? table.renderEncoded(packet, count)
      if (error !== undefined) fail(served.endpoint, error.message)
    } catch (cause) {
      fail(served.endpoint, describe(cause))
    }
  }
  served.tail++
  Atomics.store(served.control, CTL_TAIL, served.tail)
}

const mayAffectHitSnapshot = (op: ResourceRpcOp): boolean => {
  switch (op.kind) {
    case 'createUiSurface':
    case 'uiApplyMutations':
    case 'uiFocusSurface':
    case 'createSvgSurface':
    case 'resizeSurface':
    case 'setSurfaceScale':
    case 'destroySurface':
    case 'setOverlaySurfaces':
    case 'setMode2Root':
    case 'requestHitSnapshot':
      return true
    default:
      return false
  }
}

const buildSurfaceEntries = (
  served: Served,
  tracked: TrackedSurface,
): readonly UiHitMirrorEntry[] => {
  if (tracked.kind === 'svg') {
    return [
      {
        nodeId: 0,
        minX: 0,
        minY: 0,
        maxX: tracked.width,
        maxY: tracked.height,
        ambiguous: true,
      },
    ]
  }
  try {
    return served.engine.uiHitSnapshot(tracked.handle, 0)
  } catch {
    return [
      {
        nodeId: 0,
        minX: 0,
        minY: 0,
        maxX: tracked.width,
        maxY: tracked.height,
        ambiguous: true,
      },
    ]
  }
}

const signatureOfSnapshots = (snapshots: readonly WorkerSurfaceHitSnapshot[]): string => {
  const parts: string[] = []
  for (const s of snapshots) {
    const entryParts = s.entries.map(
      (e) => `${e.nodeId},${e.minX},${e.minY},${e.maxX},${e.maxY},${e.ambiguous ? 1 : 0}`,
    )
    parts.push(
      `${surfaceKey(s.surface)}:${s.kind}:${s.width}:${s.height}:${s.overlay ? 1 : 0}=[${entryParts.join(';')}]`,
    )
  }
  return parts.join('|')
}

const publishHitSnapshotIfChanged = (served: Served): void => {
  const snapshots: WorkerSurfaceHitSnapshot[] = []
  const overlayKeys = new Set<string>()
  for (let i = served.overlayOrder.length - 1; i >= 0; i--) {
    const handle = served.overlayOrder[i]
    if (handle === undefined) continue
    const key = surfaceKey(handle)
    const tracked = served.trackedSurfaces.get(key)
    if (tracked === undefined || overlayKeys.has(key)) continue
    overlayKeys.add(key)
    snapshots.push({
      surface: tracked.handle,
      kind: tracked.kind,
      width: tracked.width,
      height: tracked.height,
      overlay: true,
      entries: buildSurfaceEntries(served, tracked),
    })
  }
  const rest = Array.from(served.trackedSurfaces.values())
    .filter((s) => !overlayKeys.has(surfaceKey(s.handle)))
    .sort((a, b) => surfaceKey(a.handle).localeCompare(surfaceKey(b.handle)))
  for (const tracked of rest) {
    snapshots.push({
      surface: tracked.handle,
      kind: tracked.kind,
      width: tracked.width,
      height: tracked.height,
      overlay: false,
      entries: buildSurfaceEntries(served, tracked),
    })
  }
  const sig = signatureOfSnapshots(snapshots)
  if (sig === served.lastHitSignature) return
  served.lastHitSignature = sig
  served.hitSnapshotRev++
  Atomics.store(served.control, CTL_HIT_SNAPSHOT_REV, served.hitSnapshotRev)
  reply(served.endpoint, {
    type: 'hitSnapshot',
    rev: served.hitSnapshotRev,
    entries: snapshots,
  })
}

const resolveAuthoritativeHit = (
  served: Served,
  x: number,
  y: number,
  surface: SurfaceHandle | undefined,
  timeSec: number,
): WorkerHitTestResult | undefined => {
  if (surface !== undefined) {
    const tracked = served.trackedSurfaces.get(surfaceKey(surface))
    if (tracked?.kind === 'svg') {
      const hit = served.engine.svgHitTest(surface, x, y)
      return { kind: 'svg', surface, hit }
    }
    const nodeId = served.engine.uiHitTest(surface, x, y, timeSec)
    return nodeId > 0 ? { kind: 'ui', surface, nodeId } : undefined
  }
  for (let i = served.overlayOrder.length - 1; i >= 0; i--) {
    const handle = served.overlayOrder[i]
    if (handle === undefined) continue
    const tracked = served.trackedSurfaces.get(surfaceKey(handle))
    if (tracked === undefined) continue
    if (tracked.kind === 'svg') {
      const hit = served.engine.svgHitTest(handle, x, y)
      if (hit.hit) return { kind: 'svg', surface: handle, hit }
    } else {
      const nodeId = served.engine.uiHitTest(handle, x, y, timeSec)
      if (nodeId > 0) return { kind: 'ui', surface: handle, nodeId }
    }
  }
  return undefined
}

const dispatchRpcOp = async (served: Served, op: ResourceRpcOp): Promise<unknown> => {
  const { engine } = served
  switch (op.kind) {
    case 'loadFont':
      engine.loadFont(op.bytes)
      return undefined
    case 'registerFont':
      return engine.registerFont(op.bytes)
    case 'setText':
      return engine.setText(op.slot, op.text, op.options)
    case 'clearText':
      engine.clearText(op.slot)
      return undefined
    case 'createUiSurface': {
      const handle = engine.createUiSurface(op.width, op.height)
      served.trackedSurfaces.set(surfaceKey(handle), {
        handle,
        kind: 'ui',
        width: op.width,
        height: op.height,
      })
      return handle
    }
    case 'uiApplyMutations':
      engine.uiApplyMutations(op.surface, op.wire)
      return undefined
    case 'uiFocusSurface':
      engine.uiFocusSurface(op.surface)
      return undefined
    case 'createSvgSurface': {
      const handle =
        op.mode === undefined
          ? engine.createSvgSurface(op.markup, op.width, op.height)
          : engine.createSvgSurfaceWithMode(op.markup, op.mode, op.width, op.height)
      served.trackedSurfaces.set(surfaceKey(handle), {
        handle,
        kind: 'svg',
        width: op.width,
        height: op.height,
      })
      return handle
    }
    case 'registerSvgAsset':
      engine.registerSvgAsset(op.url, op.bytes, op.mediaType)
      return undefined
    case 'removeSvgAsset':
      engine.removeSvgAsset(op.url)
      return undefined
    case 'resizeSurface': {
      engine.resizeSurface(op.surface, op.width, op.height)
      const tracked = served.trackedSurfaces.get(surfaceKey(op.surface))
      if (tracked !== undefined) {
        tracked.width = op.width
        tracked.height = op.height
      }
      return undefined
    }
    case 'setSurfaceScale':
      engine.setSurfaceScale(op.surface, op.scale)
      return undefined
    case 'destroySurface':
      engine.destroySurface(op.surface)
      served.trackedSurfaces.delete(surfaceKey(op.surface))
      served.overlayOrder = served.overlayOrder.filter((s) => !sameSurface(s, op.surface))
      return undefined
    case 'setOverlaySurfaces':
      engine.setOverlaySurfaces(op.surfaces)
      served.overlayOrder = Array.from(op.surfaces)
      return undefined
    case 'connectSurfaces':
      engine.connectSurfaces(op.producer, op.consumer)
      return undefined
    case 'disconnectSurfaces':
      engine.disconnectSurfaces(op.producer, op.consumer)
      return undefined
    case 'setWorldPlanes':
      engine.setWorldPlanes(op.planes)
      return undefined
    case 'setMode2Root':
      engine.setMode2Root(op.root, op.canvasSurfaceId)
      return undefined
    case 'createCustomMesh':
      return engine.createCustomMesh(op.vertices, op.indices)
    case 'destroyCustomMesh':
      engine.destroyCustomMesh(op.mesh)
      return undefined
    case 'setSparseDraws':
      engine.setSparseDraws(op.draws)
      return undefined
    case 'extrudeShapedText':
      return engine.extrudeShapedText(op.text, op.options)
    case 'extrudeUiSurface':
      return engine.extrudeUiSurface(op.surface, op.options)
    case 'extrudeSvg':
      return engine.extrudeSvg(op.markup, op.options)
    case 'svgHitTest':
      return engine.svgHitTest(op.surface, op.x, op.y)
    case 'uiHitTest':
      return engine.uiHitTest(op.surface, op.x, op.y, op.timeSec)
    case 'uiHitSnapshot':
      return engine.uiHitSnapshot(op.surface, op.timeSec)
    case 'raycastWorldPlanes':
      return engine.raycastWorldPlanes(op.origin, op.dir)
    case 'resolveHit':
      return resolveAuthoritativeHit(served, op.x, op.y, op.surface, op.timeSec)
    case 'updateShaderGraph':
      return await engine.updateShaderGraph(op.spec)
    case 'requestHitSnapshot':
      return undefined
  }
}

const executeRpc = async (served: Served, msg: ResourceRpcMessage): Promise<void> => {
  try {
    const value = await dispatchRpcOp(served, msg.op)
    served.retiredRpcSeq = msg.seq
    reply(served.endpoint, { type: 'rpcResult', seq: msg.seq, ok: true, value })
    if (mayAffectHitSnapshot(msg.op)) publishHitSnapshotIfChanged(served)
  } catch (cause) {
    served.retiredRpcSeq = msg.seq
    const tag = Err.isGfxError(cause) ? cause._tag : undefined
    reply(served.endpoint, {
      type: 'rpcResult',
      seq: msg.seq,
      ok: false,
      message: describe(cause),
      ...(tag === undefined ? {} : { tag }),
    })
    if (mayAffectHitSnapshot(msg.op)) publishHitSnapshotIfChanged(served)
  }
}

const waitAndDrainRpcsUntil = async (served: Served, neededSeq: number): Promise<void> => {
  while (!served.stopped && served.retiredRpcSeq < neededSeq) {
    const msg = served.pendingRpcs.get(served.retiredRpcSeq + 1)
    if (msg !== undefined) {
      served.pendingRpcs.delete(msg.seq)
      await executeRpc(served, msg)
    } else {
      await waitForRpcOrStop(served)
    }
  }
}

const pump = async (served: Served): Promise<void> => {
  const { control } = served
  while (!served.stopped) {
    let progressed = false
    while (!served.stopped && served.tail < Atomics.load(control, CTL_HEAD)) {
      progressed = true
      const base = (served.tail % served.ring.frames) * slotWords(served.ring.capacity)
      const neededSeq = served.ring.words[base + SLOT_RESOURCE_SEQ] ?? 0
      if (served.retiredRpcSeq < neededSeq) {
        await waitAndDrainRpcsUntil(served, neededSeq)
        if (served.stopped) return
      }
      const started = performance.now()
      drawFrame(served)
      Atomics.add(control, CTL_BUSY_MICROS, Math.round((performance.now() - started) * 1000))
    }
    while (!served.stopped && served.tail >= Atomics.load(control, CTL_HEAD)) {
      const nextMsg = served.pendingRpcs.get(served.retiredRpcSeq + 1)
      if (nextMsg === undefined) break
      progressed = true
      served.pendingRpcs.delete(nextMsg.seq)
      await executeRpc(served, nextMsg)
    }
    if (served.stopped) return
    const flush = Atomics.load(control, CTL_FLUSH)
    if (flush !== served.flushSeen && served.tail >= Atomics.load(control, CTL_HEAD)) {
      served.flushSeen = flush
      await served.engine.gpuIdle()
      Atomics.store(control, CTL_DONE, flush)
      Atomics.notify(control, CTL_DONE)
      continue
    }
    if (!progressed) {
      const event = Atomics.load(control, CTL_EVENT)
      if (
        served.tail < Atomics.load(control, CTL_HEAD) ||
        served.pendingRpcs.has(served.retiredRpcSeq + 1) ||
        Atomics.load(control, CTL_FLUSH) !== served.flushSeen
      ) {
        continue
      }
      const waiting = Atomics.waitAsync(control, CTL_EVENT, event)
      if (waiting.async) await waiting.value
    }
  }
}

const defaultEngineFactory = (endpoint: ServerEndpoint) => (message: InitMessage): Promise<GfxEngine> =>
  createEngine({
    ...(message.profile === undefined ? {} : { profile: message.profile }),
    ...(message.wasmUrl === undefined ? {} : { wasmUrl: message.wasmUrl }),
    ...(message.initialFonts === undefined ? {} : { initialFonts: message.initialFonts }),
    canvas: message.canvas,
    width: message.width,
    height: message.height,
    canvasSelector: '#silk-gfx-render-thread',
    onUncapturedError: (msg) => fail(endpoint, msg),
  })

const start = async (
  endpoint: ServerEndpoint,
  message: InitMessage,
  engineFactory: (message: InitMessage) => Promise<GfxEngine>,
  closeOnStop: boolean,
): Promise<Served> => {
  const engine = await engineFactory(message)
  const table = engine.instances
  const reserveError = table.reserve(message.capacity)
  if (reserveError !== undefined) {
    engine.dispose()
    throw reserveError
  }
  return {
    endpoint,
    engine,
    table,
    control: new Int32Array(message.control),
    commandWords: new Uint32Array(message.commands),
    commandFloats: new Float32Array(message.commands),
    pendingRpcs: new Map(),
    rpcWaiters: new Set(),
    trackedSurfaces: new Map(),
    overlayOrder: [],
    ring: makeRing(message.ring, message.capacity, message.frames),
    tail: 0,
    commandsApplied: 0,
    retiredRpcSeq: 0,
    flushSeen: 0,
    hitSnapshotRev: 0,
    lastHitSignature: '',
    stopped: false,
    closeOnStop,
  }
}

const growRing = (served: Served, message: ReserveMessage): void => {
  const reserveError = served.table.reserve(message.capacity)
  if (reserveError !== undefined) throw reserveError
  served.ring = makeRing(message.ring, message.capacity, message.frames)
  served.tail = 0
  Atomics.store(served.control, CTL_TAIL, 0)
  Atomics.store(served.control, CTL_HEAD, 0)
  reply(served.endpoint, { type: 'reserved' })
}

const stop = (served: Served): void => {
  served.stopped = true
  wakeWaiters(served)
  Atomics.add(served.control, CTL_EVENT, 1)
  Atomics.notify(served.control, CTL_EVENT)
  served.engine.dispose()
  if (served.closeOnStop && typeof close === 'function') close()
}

export const serveOnEndpoint = (
  endpoint: ServerEndpoint,
  options?: {
    readonly engineFactory?: ((message: InitMessage) => Promise<GfxEngine>) | undefined
    readonly closeOnStop?: boolean | undefined
  },
): (() => void) => {
  const factory = options?.engineFactory ?? defaultEngineFactory(endpoint)
  const closeOnStop = options?.closeOnStop ?? false
  let served: Served | undefined
  const handle = async (message: ToWorker): Promise<void> => {
    if (message.type === 'init') {
      const started = await start(endpoint, message, factory, closeOnStop)
      served = started
      reply(endpoint, { type: 'ready' })
      void pump(started).catch((cause: unknown) => {
        fail(endpoint, describe(cause))
      })
      return
    }
    if (served === undefined) return
    if (message.type === 'rpc') {
      served.pendingRpcs.set(message.seq, message)
      wakeWaiters(served)
      Atomics.add(served.control, CTL_EVENT, 1)
      Atomics.notify(served.control, CTL_EVENT, 1)
      return
    }
    if (message.type === 'reserve') growRing(served, message)
    else if (message.type === 'resize') served.engine.resize(message.width, message.height)
    else stop(served)
  }
  const onMessage = (event: MessageEvent<ToWorker>): void => {
    void handle(event.data).catch((cause: unknown) => {
      fail(endpoint, describe(cause))
    })
  }
  endpoint.addEventListener('message', onMessage)
  return () => {
    endpoint.removeEventListener('message', onMessage)
    if (served !== undefined && !served.stopped) stop(served)
  }
}

const defaultServerEndpoint = (): ServerEndpoint => ({
  postMessage: (message) => {
    postMessage(message)
  },
  addEventListener: (_type, listener) => {
    addEventListener('message', listener)
  },
  removeEventListener: (_type, listener) => {
    removeEventListener('message', listener)
  },
})

export const serveImpl = (): void => {
  serveOnEndpoint(defaultServerEndpoint(), { closeOnStop: true })
}
