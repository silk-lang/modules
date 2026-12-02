import { Deferred, Effect } from 'effect'
import * as Err from '../core/Error.ts'
import * as FramePacket from '../core/FramePacket.ts'
import * as Mat4 from '../core/Mat4.ts'
import * as PostFx from '../core/PostFx.ts'
import * as Ray from '../core/Ray.ts'
import type * as SceneFrame from '../core/SceneFrame.ts'
import type { UiSurfaceExtrudeInput } from '../engine/createEngine.ts'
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
import type {
  GfxEngineBaseOps,
  TestCustomMeshRecord,
  TestShaderHistoryEntry,
  TestSurfaceRecord,
  TestTextRecord,
} from './GfxEngine.ts'
import { makeTestInstanceTable } from './testInstanceTable.ts'

const TEST_ENGINE_ID = 9001n
const utf8Decoder = new TextDecoder('utf-8')

const cloneMat4 = (m: Mat4.Mat4): Mat4.Mat4 => [
  m[0],
  m[1],
  m[2],
  m[3],
  m[4],
  m[5],
  m[6],
  m[7],
  m[8],
  m[9],
  m[10],
  m[11],
  m[12],
  m[13],
  m[14],
  m[15],
]

const cloneFrame = (frame: SceneFrame.SceneFrame): SceneFrame.SceneFrame => {
  const prismOrb = frame.prismOrb ?? PostFx.defaultPrismOrb
  return {
    ...frame,
    mood: frame.mood ?? 'cyber',
    camera: {
      eye: { ...frame.camera.eye },
      target: { ...frame.camera.target },
      up: { ...frame.camera.up },
      fovYRad: frame.camera.fovYRad,
      near: frame.camera.near,
      far: frame.camera.far,
    },
    sun: {
      ...frame.sun,
      directionToLight: { ...frame.sun.directionToLight },
      color: { ...frame.sun.color },
    },
    postfx: { ...frame.postfx },
    prismOrb: { ...prismOrb, modelMat4: cloneMat4(prismOrb.modelMat4) },
    meshes: frame.meshes.map((m) => ({
      ...m,
      modelMat4: cloneMat4(m.modelMat4),
      material: {
        ...m.material,
        baseColor: { ...m.material.baseColor },
        emissive: { ...m.material.emissive },
        sheenColor: { ...m.material.sheenColor },
        attenuationColor: { ...m.material.attenuationColor },
      },
    })),
    lights: frame.lights.map((l) => ({ ...l, position: { ...l.position }, color: { ...l.color } })),
  }
}

export interface TestState {
  width: number
  height: number
  disposed: boolean
  deviceLostError: Err.DeviceLost | undefined
  readonly deviceLostDeferred: Deferred.Deferred<Err.DeviceLost>
  fontLoaded: boolean
  holdShaderMode: boolean
  readonly frameSnapshots: Array<SceneFrame.SceneFrame>
  readonly packetSnapshots: Array<Uint8Array>
  readonly fontSnapshots: Array<Uint8Array>
  readonly textSlotMap: Map<number, TestTextRecord>
  readonly resizeLog: Array<{ readonly width: number; readonly height: number }>
  readonly shaderLog: Array<{
    readonly id: number
    readonly spec: PostFx.ShaderGraphSpec
    state: TestShaderHistoryEntry['state']
  }>
  activeShaderSpec: PostFx.ShaderGraphSpec | undefined
  nextCompileId: number
  nextSurfaceSlot: number
  nextMeshSlot: number
  readonly surfaceMap: Map<number, TestSurfaceRecord>
  readonly customMeshMap: Map<number, TestCustomMeshRecord>
  readonly surfaceEdges: Map<number, Set<number>>
  readonly svgAssets: Map<string, Uint8Array>
  overlayList: Array<SurfaceHandle>
  worldPlaneList: Array<WorldPlaneConfig>
  sparseDrawList: Array<SparseMeshDraw>
  mode2RootSurface: SurfaceHandle | undefined
  mode2CanvasId: number | undefined
  readonly pendingWaiters: Map<
    number,
    {
      readonly spec: PostFx.ShaderGraphSpec
      readonly waiter: Deferred.Deferred<SceneFrame.ShaderUpdateOutcome, Err.GfxError>
    }
  >
  nextRenderFault: Err.GfxError | undefined
  nextShaderFault: { readonly error: Err.GfxError; readonly hold: boolean } | undefined
}

const ensureAlive = (state: TestState, op: string): Err.GfxError | undefined => {
  if (state.disposed) return Err.gfxError(new Err.Disposed({ operation: op }))
  if (state.deviceLostError !== undefined) return Err.gfxError(state.deviceLostError)
  return undefined
}

const requireAlive = (state: TestState, op: string): Effect.Effect<void, Err.GfxError> => {
  const dead = ensureAlive(state, op)
  return dead === undefined ? Effect.void : Effect.fail(dead)
}

const requireSurface = (
  state: TestState,
  handle: SurfaceHandle,
): Effect.Effect<TestSurfaceRecord, Err.GfxError> => {
  if (handle.engineId !== TEST_ENGINE_ID) {
    return Effect.fail(
      Err.gfxError(new Err.InvalidSurfaceHandle({ detail: 'Surface belongs to another engine' })),
    )
  }
  const rec = state.surfaceMap.get(handle.slot)
  if (rec === undefined || rec.handle.generation !== handle.generation) {
    return Effect.fail(
      Err.gfxError(new Err.InvalidSurfaceHandle({ detail: `Unknown surface slot ${handle.slot}` })),
    )
  }
  return Effect.succeed(rec)
}

const requireMesh = (
  state: TestState,
  mesh: CustomMeshHandle,
  op: string,
): Effect.Effect<TestCustomMeshRecord, Err.GfxError> => {
  if (mesh.engineId !== TEST_ENGINE_ID) {
    return Effect.fail(
      Err.gfxError(new Err.InvalidScenePacket({ detail: `${op}: foreign mesh handle` })),
    )
  }
  const rec = state.customMeshMap.get(mesh.slot)
  if (rec === undefined || rec.handle.generation !== mesh.generation) {
    return Effect.fail(
      Err.gfxError(new Err.InvalidScenePacket({ detail: `${op}: unknown mesh slot ${mesh.slot}` })),
    )
  }
  return Effect.succeed(rec)
}

const decodeTextOrBytes = (v: string | Uint8Array): string =>
  typeof v === 'string' ? v : utf8Decoder.decode(v)

const hasPathFrom = (edges: ReadonlyMap<number, ReadonlySet<number>>, from: number, goal: number): boolean => {
  if (from === goal) return true
  const seen = new Set<number>([from])
  const stack = [from]
  while (stack.length > 0) {
    const cur = stack.pop()!
    const nexts = edges.get(cur)
    if (nexts === undefined) continue
    for (const n of nexts) {
      if (n === goal) return true
      if (!seen.has(n)) {
        seen.add(n)
        stack.push(n)
      }
    }
  }
  return false
}

export const settlePending = (
  state: TestState,
  outcome: { readonly ok: true } | { readonly ok: false; readonly error: Err.GfxError },
  compileId?: number,
): void => {
  const targetId = compileId ?? Array.from(state.pendingWaiters.keys()).at(-1)
  if (targetId === undefined) return
  const entry = state.pendingWaiters.get(targetId)
  if (entry === undefined) return
  state.pendingWaiters.delete(targetId)
  const logEntry = state.shaderLog.find((l) => l.id === targetId)
  if (outcome.ok) {
    state.activeShaderSpec = entry.spec
    if (logEntry !== undefined) logEntry.state = 'applied'
    Deferred.doneUnsafe(entry.waiter, Effect.succeed('applied'))
  } else {
    if (logEntry !== undefined) logEntry.state = 'failed'
    Deferred.doneUnsafe(entry.waiter, Effect.fail(outcome.error))
  }
}

const checkActiveTextSlots = (
  state: TestState,
  frame: SceneFrame.SceneFrame,
): Effect.Effect<void, Err.GfxError> => {
  for (const m of frame.meshes) {
    if (
      m.geometry === 'text3d' &&
      (m.textSlot === undefined || !state.textSlotMap.has(m.textSlot))
    ) {
      return Effect.fail(
        Err.gfxError(
          new Err.InvalidScenePacket({
            detail: `text3d slot ${m.textSlot ?? 'undefined'} is not active`,
          }),
        ),
      )
    }
  }
  return Effect.void
}

const takeRenderFault = (state: TestState): Effect.Effect<void, Err.GfxError> => {
  if (state.nextRenderFault === undefined) return Effect.void
  const fault = state.nextRenderFault
  state.nextRenderFault = undefined
  return Effect.fail(fault)
}

const makeRenderFrameOp = (state: TestState): GfxEngineBaseOps['renderFrame'] =>
  Effect.fnUntraced(function* (frame: SceneFrame.SceneFrame) {
    yield* requireAlive(state, 'renderFrame')
    yield* takeRenderFault(state)
    yield* checkActiveTextSlots(state, frame)
    const encoded = FramePacket.encode(frame)
    if (encoded instanceof Err.GfxError) return yield* Effect.fail(encoded)
    state.packetSnapshots.push(encoded)
    state.frameSnapshots.push(cloneFrame(frame))
  })

const makeResizeOp =
  (state: TestState): GfxEngineBaseOps['resize'] =>
  (newW, newH) =>
    Effect.suspend(() => {
      const dead = ensureAlive(state, 'resize')
      if (dead !== undefined) return Effect.fail(dead)
      const w = Math.floor(newW)
      const h = Math.floor(newH)
      if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) {
        return Effect.fail(
          Err.gfxError(new Err.InvalidScenePacket({ detail: `Invalid resize ${newW}x${newH}` })),
        )
      }
      state.width = w
      state.height = h
      state.resizeLog.push({ width: w, height: h })
      return Effect.void
    })

const makeLoadFontOp =
  (state: TestState): GfxEngineBaseOps['loadFont'] =>
  (bytes) =>
    Effect.suspend(() => {
      const dead = ensureAlive(state, 'loadFont')
      if (dead !== undefined) return Effect.fail(dead)
      if (bytes.byteLength < 12) {
        return Effect.fail(Err.gfxError(new Err.FontInvalid({ detail: 'Invalid TTF header' })))
      }
      state.fontLoaded = true
      const copy = new Uint8Array(bytes.byteLength)
      copy.set(bytes)
      state.fontSnapshots.push(copy)
      return Effect.void
    })

const makeRegisterFontOp =
  (state: TestState): GfxEngineBaseOps['registerFont'] =>
  (bytes) =>
    Effect.map(makeLoadFontOp(state)(bytes), () => state.fontSnapshots.length)

export const makeTestRenderOps = (state: TestState) => ({
  instances: makeTestInstanceTable(state),
  renderFrame: makeRenderFrameOp(state),
  resize: makeResizeOp(state),
  loadFont: makeLoadFontOp(state),
  registerFont: makeRegisterFontOp(state),
})

const makeSetTextOp = (state: TestState): GfxEngineBaseOps['setText'] =>
  Effect.fnUntraced(function* (slot: number, text: string, opts: SceneFrame.TextExtrudeOptions) {
    yield* requireAlive(state, 'setText')
    if (!state.fontLoaded) return yield* Effect.fail(Err.gfxError(new Err.FontNotLoaded({ slot })))
    if (!Number.isInteger(slot) || slot < 0 || slot >= FramePacket.MAX_TEXT_SLOTS) {
      return yield* Effect.fail(
        Err.gfxError(
          new Err.InvalidScenePacket({ detail: `text slot ${slot} out of range 0..7` }),
        ),
      )
    }
    if (text.length === 0 || opts.depth <= 0 || opts.bevel < 0) {
      return yield* Effect.fail(Err.gfxError(new Err.FontExtrudeFailed({ slot, text })))
    }
    const halfW = Math.max(0.25, text.length * 0.24)
    const halfD = opts.depth * 0.5 + opts.bevel
    const metrics: SceneFrame.TextMeshMetrics = {
      triangleCount: text.length * 64,
      minX: -halfW,
      minY: -0.48,
      minZ: -halfD,
      maxX: halfW,
      maxY: 0.48,
      maxZ: halfD,
    }
    state.textSlotMap.set(slot, { text, options: opts, metrics })
    return metrics
  })

const makeClearTextOp =
  (state: TestState): GfxEngineBaseOps['clearText'] =>
  (slot) =>
    Effect.suspend(() => {
      const dead = ensureAlive(state, 'clearText')
      if (dead !== undefined) return Effect.fail(dead)
      if (!Number.isInteger(slot) || slot < 0 || slot >= FramePacket.MAX_TEXT_SLOTS) {
        return Effect.fail(
          Err.gfxError(
            new Err.InvalidScenePacket({ detail: `text slot ${slot} out of range 0..7` }),
          ),
        )
      }
      state.textSlotMap.delete(slot)
      return Effect.void
    })

export const makeTestTextOps = (state: TestState) => ({
  setText: makeSetTextOp(state),
  clearText: makeClearTextOp(state),
})

const allocateSurface = (
  state: TestState,
  kind: 'ui' | 'svg',
  width: number,
  height: number,
  mode?: SvgSecurityMode,
  markup?: string,
): SurfaceHandle => {
  const slot = state.nextSurfaceSlot++
  const handle: SurfaceHandle = {
    engineId: TEST_ENGINE_ID,
    slot,
    generation: 1,
    deviceGeneration: 1n,
  }
  state.surfaceMap.set(slot, {
    handle,
    kind,
    width: Math.max(1, Math.floor(width)),
    height: Math.max(1, Math.floor(height)),
    ...(mode === undefined ? {} : { mode }),
    ...(markup === undefined ? {} : { markup }),
    wireCount: 0,
    focused: false,
    hitSnapshot: [],
  })
  return handle
}

const validateSvgInput = (markup: string, fallbackPlane: boolean): Err.GfxError | undefined => {
  const lower = markup.trim().toLowerCase()
  if (lower.length === 0 || !lower.includes('<svg')) {
    return Err.gfxError(new Err.InvalidSvg({ detail: 'Expected root <svg> element' }))
  }
  if (!fallbackPlane && lower.includes('<filter')) {
    return Err.gfxError(
      new Err.UnsupportedSvgExtrusionFeature({
        feature: 'filter',
        detail: '<filter> requires fallbackPlane: true',
      }),
    )
  }
  return undefined
}

const allocateCustomMesh = (
  state: TestState,
  kind: 'custom' | 'shapedText' | 'svg',
  triangleCount: number,
  label?: string,
): CustomMeshHandle => {
  const slot = state.nextMeshSlot++
  const handle: CustomMeshHandle = {
    engineId: TEST_ENGINE_ID,
    slot,
    generation: 1,
    deviceGeneration: 1n,
  }
  state.customMeshMap.set(slot, {
    handle,
    kind,
    triangleCount,
    ...(label === undefined ? {} : { label }),
  })
  return handle
}

export const makeTestSurfaceAndMeshOps = (state: TestState) => ({
  createUiSurface: Effect.fnUntraced(function* (width: number, height: number) {
    yield* requireAlive(state, 'createUiSurface')
    if (width <= 0 || height <= 0) {
      return yield* Effect.fail(Err.gfxError(new Err.InvalidScenePacket({ detail: 'Invalid UI surface size' })))
    }
    return allocateSurface(state, 'ui', width, height)
  }),
  uiApplyMutations: Effect.fnUntraced(function* (surface: SurfaceHandle, wire: Uint8Array) {
    yield* requireAlive(state, 'uiApplyMutations')
    const rec = yield* requireSurface(state, surface)
    if (wire.byteLength === 0) {
      return yield* Effect.fail(Err.gfxError(new Err.InvalidUiWire({ detail: 'Empty UI wire batch' })))
    }
    rec.wireCount++
  }),
  uiFocusSurface: Effect.fnUntraced(function* (surface: SurfaceHandle) {
    yield* requireAlive(state, 'uiFocusSurface')
    const rec = yield* requireSurface(state, surface)
    for (const s of state.surfaceMap.values()) s.focused = false
    rec.focused = true
  }),
  createSvgSurface: Effect.fnUntraced(function* (
    markup: string | Uint8Array,
    width: number,
    height: number,
  ) {
    yield* requireAlive(state, 'createSvgSurface')
    const str = decodeTextOrBytes(markup)
    const err = validateSvgInput(str, true)
    if (err !== undefined) return yield* Effect.fail(err)
    return allocateSurface(state, 'svg', width, height, 'SecureStatic', str)
  }),
  createSvgSurfaceWithMode: Effect.fnUntraced(function* (
    markup: string | Uint8Array,
    mode: SvgSecurityMode,
    width: number,
    height: number,
  ) {
    yield* requireAlive(state, 'createSvgSurfaceWithMode')
    const str = decodeTextOrBytes(markup)
    const err = validateSvgInput(str, true)
    if (err !== undefined) return yield* Effect.fail(err)
    return allocateSurface(state, 'svg', width, height, mode, str)
  }),
  registerSvgAsset: Effect.fnUntraced(function* (url: string | Uint8Array, bytes: string | Uint8Array) {
    yield* requireAlive(state, 'registerSvgAsset')
    const key = decodeTextOrBytes(url)
    const raw = typeof bytes === 'string' ? new TextEncoder().encode(bytes) : bytes
    state.svgAssets.set(key, raw)
  }),
  removeSvgAsset: Effect.fnUntraced(function* (url: string | Uint8Array) {
    yield* requireAlive(state, 'removeSvgAsset')
    state.svgAssets.delete(decodeTextOrBytes(url))
  }),
  resizeSurface: Effect.fnUntraced(function* (surface: SurfaceHandle, width: number, height: number) {
    yield* requireAlive(state, 'resizeSurface')
    const rec = yield* requireSurface(state, surface)
    rec.width = Math.max(1, Math.floor(width))
    rec.height = Math.max(1, Math.floor(height))
  }),
  setSurfaceScale: Effect.fnUntraced(function* (surface: SurfaceHandle, scale: number) {
    yield* requireAlive(state, 'setSurfaceScale')
    yield* requireSurface(state, surface)
    if (!Number.isFinite(scale) || scale <= 0) {
      return yield* Effect.fail(Err.gfxError(new Err.InvalidScenePacket({ detail: 'Invalid surface scale' })))
    }
  }),
  destroySurface: Effect.fnUntraced(function* (surface: SurfaceHandle) {
    yield* requireAlive(state, 'destroySurface')
    yield* requireSurface(state, surface)
    state.surfaceMap.delete(surface.slot)
    state.overlayList = state.overlayList.filter((s) => s.slot !== surface.slot)
    state.surfaceEdges.delete(surface.slot)
    for (const edges of state.surfaceEdges.values()) edges.delete(surface.slot)
    if (state.mode2RootSurface?.slot === surface.slot) {
      state.mode2RootSurface = undefined
      state.mode2CanvasId = undefined
    }
  }),
  svgHitTest: Effect.fnUntraced(function* (
    surface: SurfaceHandle,
    x: number,
    y: number,
  ): Effect.fn.Return<SvgHitResult, Err.GfxError> {
    yield* requireAlive(state, 'svgHitTest')
    const rec = yield* requireSurface(state, surface)
    const hit = x >= 0 && y >= 0 && x < rec.width && y < rec.height
    return {
      hit,
      documentId: hit ? 1 : 0,
      nodeId: hit ? 1 : 0,
      hasHost: false,
      hostDocumentId: 0,
      hostNodeId: 0,
    }
  }),
  uiHitSnapshot: Effect.fnUntraced(function* (surface: SurfaceHandle) {
    yield* requireAlive(state, 'uiHitSnapshot')
    const rec = yield* requireSurface(state, surface)
    return rec.hitSnapshot
  }),
  uiHitTest: Effect.fnUntraced(function* (surface: SurfaceHandle, x: number, y: number) {
    yield* requireAlive(state, 'uiHitTest')
    const rec = yield* requireSurface(state, surface)
    for (const e of rec.hitSnapshot) {
      if (x >= e.minX && x < e.maxX && y >= e.minY && y < e.maxY) {
        return e.nodeId
      }
    }
    return 0
  }),
  setOverlaySurfaces: Effect.fnUntraced(function* (surfaces: ReadonlyArray<SurfaceHandle>) {
    yield* requireAlive(state, 'setOverlaySurfaces')
    for (const s of surfaces) yield* requireSurface(state, s)
    state.overlayList = surfaces.slice()
  }),
  connectSurfaces: Effect.fnUntraced(function* (producer: SurfaceHandle, consumer: SurfaceHandle) {
    yield* requireAlive(state, 'connectSurfaces')
    yield* requireSurface(state, producer)
    yield* requireSurface(state, consumer)
    if (hasPathFrom(state.surfaceEdges, consumer.slot, producer.slot)) {
      return yield* Effect.fail(
        Err.gfxError(new Err.SurfaceCycle({ detail: `${producer.slot} -> ${consumer.slot}` })),
      )
    }
    let set = state.surfaceEdges.get(producer.slot)
    if (set === undefined) {
      set = new Set()
      state.surfaceEdges.set(producer.slot, set)
    }
    set.add(consumer.slot)
  }),
  disconnectSurfaces: Effect.fnUntraced(function* (producer: SurfaceHandle, consumer: SurfaceHandle) {
    yield* requireAlive(state, 'disconnectSurfaces')
    state.surfaceEdges.get(producer.slot)?.delete(consumer.slot)
  }),
  setWorldPlanes: Effect.fnUntraced(function* (planes: ReadonlyArray<WorldPlaneConfig>) {
    yield* requireAlive(state, 'setWorldPlanes')
    for (const p of planes) yield* requireSurface(state, p.surface)
    state.worldPlaneList = planes.slice()
  }),
  raycastWorldPlanes: Effect.fnUntraced(function* (
    origin: BindgenVec3,
    dir: BindgenVec3,
  ): Effect.fn.Return<PlaneRaycastHit, Err.GfxError> {
    yield* requireAlive(state, 'raycastWorldPlanes')
    const ray: Ray.Ray = { origin, direction: dir }
    let bestT: number | undefined
    let bestPlane: WorldPlaneConfig | undefined
    let bestU = 0
    let bestV = 0
    for (const plane of state.worldPlaneList) {
      const m = plane.modelMat4 as unknown as Mat4.Mat4
      const inv = Mat4.inverse(m)
      if (inv === undefined) continue
      const local = Ray.transformUnnormalized(inv, ray)
      if (Math.abs(local.direction.z) < 1e-6) continue
      const t = -local.origin.z / local.direction.z
      if (t < 0) continue
      const x = local.origin.x + local.direction.x * t
      const y = local.origin.y + local.direction.y * t
      if (Math.abs(x) <= plane.halfWidth && Math.abs(y) <= plane.halfHeight) {
        if (bestT === undefined || t < bestT) {
          bestT = t
          bestPlane = plane
          bestU = (x + plane.halfWidth) / Math.max(1e-6, plane.halfWidth * 2)
          bestV = 1 - (y + plane.halfHeight) / Math.max(1e-6, plane.halfHeight * 2)
        }
      }
    }
    if (bestPlane === undefined || bestT === undefined) {
      return {
        hit: false,
        surface: { engineId: TEST_ENGINE_ID, slot: 0, generation: 0, deviceGeneration: 0n },
        u: 0,
        v: 0,
        distance: 0,
      }
    }
    return { hit: true, surface: bestPlane.surface, u: bestU, v: bestV, distance: bestT }
  }),
  setMode2Root: Effect.fnUntraced(function* (
    root: SurfaceHandle | undefined,
    canvasSurfaceId?: number,
  ) {
    yield* requireAlive(state, 'setMode2Root')
    if (root !== undefined) yield* requireSurface(state, root)
    state.mode2RootSurface = root
    state.mode2CanvasId = canvasSurfaceId
  }),
  createCustomMesh: Effect.fnUntraced(function* (
    vertices: Float32Array | ReadonlyArray<number>,
    indices: Uint32Array | ReadonlyArray<number>,
  ) {
    yield* requireAlive(state, 'createCustomMesh')
    if (vertices.length === 0 || indices.length === 0) {
      return yield* Effect.fail(Err.gfxError(new Err.InvalidScenePacket({ detail: 'Empty custom mesh' })))
    }
    return allocateCustomMesh(state, 'custom', Math.floor(indices.length / 3))
  }),
  destroyCustomMesh: Effect.fnUntraced(function* (mesh: CustomMeshHandle) {
    yield* requireAlive(state, 'destroyCustomMesh')
    yield* requireMesh(state, mesh, 'destroyCustomMesh')
    state.customMeshMap.delete(mesh.slot)
    state.sparseDrawList = state.sparseDrawList.filter((d) => d.mesh.slot !== mesh.slot)
  }),
  setSparseDraws: Effect.fnUntraced(function* (draws: ReadonlyArray<SparseMeshDraw>) {
    yield* requireAlive(state, 'setSparseDraws')
    for (const d of draws) {
      yield* requireMesh(state, d.mesh, 'setSparseDraws')
      if (d.albedoSurface !== undefined) yield* requireSurface(state, d.albedoSurface)
    }
    state.sparseDrawList = draws.slice()
  }),
  extrudeShapedText: Effect.fnUntraced(function* (
    text: string,
    opts: ShapedTextExtrudeOptions,
  ): Effect.fn.Return<ShapedTextMeshResult, Err.GfxError> {
    yield* requireAlive(state, 'extrudeShapedText')
    if (!state.fontLoaded) {
      return yield* Effect.fail(Err.gfxError(new Err.FontNotLoaded({ slot: 0 })))
    }
    if (text.length === 0 || opts.depth <= 0) {
      return yield* Effect.fail(Err.gfxError(new Err.FontExtrudeFailed({ slot: 0, text })))
    }
    const triCount = text.length * 48
    const mesh = allocateCustomMesh(state, 'shapedText', triCount, text)
    const halfW = Math.max(0.25, text.length * 0.22 * (opts.scale > 0 ? opts.scale : 1))
    const halfH = 0.45 * (opts.scale > 0 ? opts.scale : 1)
    const halfD = (opts.depth * 0.5 + opts.bevelSize) * (opts.scale > 0 ? opts.scale : 1)
    return {
      mesh,
      triangleCount: triCount,
      minX: -halfW,
      minY: -halfH,
      minZ: -halfD,
      maxX: halfW,
      maxY: halfH,
      maxZ: halfD,
      glyphCount: text.length,
      lineCount: text.split('\n').length,
      nonOutlineGlyphCount: 0,
    }
  }),
  extrudeUiSurface: Effect.fnUntraced(function* (
    surface: SurfaceHandle,
    opts: UiSurfaceExtrudeInput,
  ): Effect.fn.Return<ShapedTextMeshResult, Err.GfxError> {
    yield* requireAlive(state, 'extrudeUiSurface')
    const rec = yield* requireSurface(state, surface)
    if (rec.kind !== 'ui') {
      return yield* Effect.fail(
        Err.gfxError(new Err.InvalidSurfaceHandle({ detail: 'extrudeUiSurface requires a UI surface' })),
      )
    }
    if (!state.fontLoaded) {
      return yield* Effect.fail(Err.gfxError(new Err.FontNotLoaded({ slot: 0 })))
    }
    if (!Number.isFinite(opts.depth) || opts.depth <= 0 || !Number.isFinite(opts.scale) || opts.scale <= 0) {
      return yield* Effect.fail(
        Err.gfxError(new Err.FontExtrudeFailed({ slot: 0, text: `surface:${surface.slot}` })),
      )
    }
    const triCount = 96
    const mesh = allocateCustomMesh(state, 'shapedText', triCount, `surface:${surface.slot}`)
    const scale = opts.scale
    const halfW = Math.max(0.25, rec.width * 0.004 * scale)
    const halfH = Math.max(0.25, rec.height * 0.004 * scale)
    const halfD = (opts.depth * 0.5 + opts.bevelSize) * scale
    return {
      mesh,
      triangleCount: triCount,
      minX: -halfW,
      minY: -halfH,
      minZ: -halfD,
      maxX: halfW,
      maxY: halfH,
      maxZ: halfD,
      glyphCount: Math.max(1, rec.wireCount * 4),
      lineCount: 1,
      nonOutlineGlyphCount: 0,
    }
  }),
  extrudeSvg: Effect.fnUntraced(function* (
    markup: string | Uint8Array,
    opts: SvgExtrudeOptions,
  ): Effect.fn.Return<SvgExtrudeMeshResult, Err.GfxError> {
    yield* requireAlive(state, 'extrudeSvg')
    const str = decodeTextOrBytes(markup)
    const err = validateSvgInput(str, opts.fallbackPlane)
    if (err !== undefined) return yield* Effect.fail(err)
    const fellBack = str.toLowerCase().includes('<filter')
    const triCount = fellBack ? 2 : 36
    const mesh = allocateCustomMesh(state, 'svg', triCount)
    const scale = opts.scale > 0 ? opts.scale : 1
    const hw = Math.max(0.5, opts.width * 0.005 * scale)
    const hh = Math.max(0.5, opts.height * 0.005 * scale)
    const hd = Math.max(0.02, opts.depth * 0.5 * scale)
    return {
      mesh,
      triangleCount: triCount,
      minX: -hw,
      minY: -hh,
      minZ: -hd,
      maxX: hw,
      maxY: hh,
      maxZ: hd,
      fellBackToPlane: fellBack,
    }
  }),
})

const startTestShaderCompile = (
  state: TestState,
  spec: PostFx.ShaderGraphSpec,
): Effect.Effect<SceneFrame.ShaderUpdateOutcome, Err.GfxError> => {
  const immediateFault = state.nextShaderFault
  if (immediateFault !== undefined && !immediateFault.hold) {
    state.nextShaderFault = undefined
    return Effect.fail(immediateFault.error)
  }
  const cid = state.nextCompileId++
  for (const [prevId, prev] of state.pendingWaiters.entries()) {
    state.pendingWaiters.delete(prevId)
    const logEntry = state.shaderLog.find((l) => l.id === prevId)
    if (logEntry !== undefined) logEntry.state = 'superseded'
    Deferred.doneUnsafe(prev.waiter, Effect.succeed('superseded'))
  }
  const waiter = Deferred.makeUnsafe<SceneFrame.ShaderUpdateOutcome, Err.GfxError>()
  state.shaderLog.push({ id: cid, spec, state: 'pending' })
  state.pendingWaiters.set(cid, { spec, waiter })
  if (!state.holdShaderMode) {
    if (immediateFault !== undefined && immediateFault.hold) {
      state.nextShaderFault = undefined
      settlePending(state, { ok: false, error: immediateFault.error }, cid)
    } else settlePending(state, { ok: true }, cid)
  }
  return Deferred.await(waiter).pipe(
    Effect.onInterrupt(() =>
      Effect.sync(() => {
        if (state.pendingWaiters.get(cid)?.waiter === waiter) state.pendingWaiters.delete(cid)
      }),
    ),
  )
}

export const makeTestShaderOp = (state: TestState) => (spec: PostFx.ShaderGraphSpec) =>
  Effect.suspend(() => {
    const dead = ensureAlive(state, 'updateShaderGraph')
    if (dead !== undefined) return Effect.fail(dead)
    if (spec.fresnelPower <= 0 || spec.pulseSpeed < 0) {
      return Effect.fail(
        Err.gfxError(new Err.ShaderCompileFailed({ stage: 'wgsl', detail: 'invalid params' })),
      )
    }
    return startTestShaderCompile(state, spec)
  })
