import * as Err from '../core/Error.ts'
import * as FramePacket from '../core/FramePacket.ts'
import type * as PostFx from '../core/PostFx.ts'
import type * as SceneFrame from '../core/SceneFrame.ts'
import { BinaryWriter, encode_TypedSceneFrame } from '../generated/_core.ts'
import type {
  CanonicalCamera as BindgenCanonicalCamera,
  CustomMeshHandle,
  FontAxisSetting,
  GeometryKind as BindgenGeometryKind,
  MeshDraw as BindgenMeshDraw,
  Mood as BindgenMood,
  PhysicalMaterial as BindgenPhysicalMaterial,
  PlaneRaycastHit,
  PointLight as BindgenPointLight,
  PostFxConfig as BindgenPostFxConfig,
  PrismOrbConfig as BindgenPrismOrbConfig,
  ShapedTextExtrudeOptions,
  ShapedTextMeshResult,
  SparseMeshDraw,
  SunLight as BindgenSunLight,
  SurfaceHandle,
  SvgExtrudeMeshResult,
  SvgExtrudeOptions,
  SvgHitResult,
  SvgSecurityMode,
  TypedSceneFrame,
  UiHitMirrorEntry,
  UiSurfaceExtrudeOptions,
  Vec3 as BindgenVec3,
  WasmSource,
  WorldPlaneConfig,
} from '../generated/index.ts'
import { defaultWasmUrl, type EngineProfile } from './defaultWasmUrl.ts'
import {
  type InstanceTable,
  makeInstanceTable,
  type SlabWordCache,
  syncSlabWords,
} from './instanceTable.ts'
import * as WasmHost from './WasmHost.ts'

export type {
  BindgenCanonicalCamera,
  BindgenGeometryKind,
  BindgenMeshDraw,
  BindgenMood,
  BindgenPhysicalMaterial,
  BindgenPointLight,
  BindgenPostFxConfig,
  BindgenPrismOrbConfig,
  BindgenSunLight,
  BindgenVec3,
  CustomMeshHandle,
  EngineProfile,
  FontAxisSetting,
  PlaneRaycastHit,
  ShapedTextExtrudeOptions,
  ShapedTextMeshResult,
  SparseMeshDraw,
  SurfaceHandle,
  SvgExtrudeMeshResult,
  SvgExtrudeOptions,
  SvgHitResult,
  SvgSecurityMode,
  TypedSceneFrame,
  UiHitMirrorEntry,
  UiSurfaceExtrudeOptions,
  WasmSource,
  WorldPlaneConfig,
}

/** Input options for `extrudeUiSurface`, allowing `timeSec` to default to `0`. */
export type UiSurfaceExtrudeInput = Omit<UiSurfaceExtrudeOptions, 'timeSec'> & {
  readonly timeSec?: number | undefined
}

const typedBenchWriter = new BinaryWriter()

/** Measures positional LE binary encoding latency (ms/frame) for `TypedSceneFrame`. */
export const measureTypedFrameEncodeMs = (frame: TypedSceneFrame): number => {
  for (let i = 0; i < 10; i++) {
    typedBenchWriter.reset()
    encode_TypedSceneFrame(typedBenchWriter, frame)
    typedBenchWriter.finish()
  }
  const t0 = performance.now()
  for (let i = 0; i < 40; i++) {
    typedBenchWriter.reset()
    encode_TypedSceneFrame(typedBenchWriter, frame)
    typedBenchWriter.finish()
  }
  return (performance.now() - t0) / 40
}

export interface CreateEngineOptions {
  readonly canvas: HTMLCanvasElement | OffscreenCanvas
  readonly width: number
  readonly height: number
  /** Profile selecting either the slim `'core'` (default) or `'full'` UI+SVG WASM build. */
  readonly profile?: EngineProfile | undefined
  /** URL of the WASM binary. Defaults to `defaultWasmUrl(profile)`. */
  readonly wasmUrl?: string | URL | undefined
  /** Pre-loaded or streaming WebAssembly source (`Module`, `Response`, `Promise<Response>`, or `BufferSource`). */
  readonly wasm?: WasmSource | undefined
  /** Pre-loaded WASM bytes; skips fetching `wasmUrl` when `wasm` and `wasmBytes` are supplied. */
  readonly wasmBytes?: Uint8Array | undefined
  /** Optional custom byte fetcher (used when loading `wasmUrl`). */
  readonly fetchBytes?: ((url: string) => Promise<Uint8Array>) | undefined
  /** Fonts pre-registered immediately after init (`'full'` profile only). */
  readonly initialFonts?: ReadonlyArray<Uint8Array> | undefined
  readonly canvasSelector?: string | undefined
  readonly initTimeoutMs?: number | undefined
  readonly onUncapturedError?: ((message: string) => void) | undefined
  readonly onDeviceLost?: ((error: Err.DeviceLost) => void) | undefined
}

/** Plain TypeScript WebGPU 3D engine backed by Silk WASM (zero `effect` dependency). */
export interface GfxEngine {
  readonly engineId: bigint
  readonly instances: InstanceTable
  /** Encodes and submits a full `SceneFrame`. Throws `GfxError` on validation or GPU failure. */
  readonly renderFrame: (frame: SceneFrame.SceneFrame) => void
  /** Non-throwing variant of `renderFrame` for tight animation loops. */
  readonly renderFrameSafe: (frame: SceneFrame.SceneFrame) => Err.GfxError | undefined
  /** Submits a bindgen-typed `TypedSceneFrame`. Throws `GfxError` on failure. */
  readonly renderFrameTyped: (frame: TypedSceneFrame) => void
  /** Non-throwing variant of `renderFrameTyped`. */
  readonly renderFrameTypedSafe: (frame: TypedSceneFrame) => Err.GfxError | undefined
  readonly resize: (width: number, height: number) => void
  readonly loadFont: (bytes: Uint8Array) => void
  readonly setText: (
    slot: number,
    text: string,
    options: SceneFrame.TextExtrudeOptions,
  ) => SceneFrame.TextMeshMetrics
  readonly clearText: (slot: number) => void
  /** Validates and registers runtime font bytes (`'full'` profile only), returning a 1-based font ID. */
  readonly registerFont: (bytes: Uint8Array) => number
  /** Creates or replaces the single-root UI overlay surface (`'full'` profile only). */
  readonly createUiSurface: (width: number, height: number) => SurfaceHandle
  /** Applies a binary UI wire batch to a UI surface (`'full'` profile only). */
  readonly uiApplyMutations: (surface: SurfaceHandle, wire: Uint8Array) => void
  /** Parses and GPU-bakes a `SecureStatic` SVG markup string/bytes into an overlay surface (`'full'` profile only). */
  readonly createSvgSurface: (
    markup: string | Uint8Array,
    width: number,
    height: number,
  ) => SurfaceHandle
  /** Parses and retains an SVG document under an explicit `SvgSecurityMode` (`'full'` profile only). */
  readonly createSvgSurfaceWithMode: (
    markup: string | Uint8Array,
    mode: SvgSecurityMode,
    width: number,
    height: number,
  ) => SurfaceHandle
  /** Resizes an existing UI or SVG surface (`'full'` profile only). */
  readonly resizeSurface: (surface: SurfaceHandle, width: number, height: number) => void
  /** Sets the HiDPI / Retina display scale factor on a UI surface (`'full'` profile only). */
  readonly setSurfaceScale: (surface: SurfaceHandle, scale: number) => void
  /** Moves keyboard focus to a UI surface's isolated root (`'full'` profile only). */
  readonly uiFocusSurface: (surface: SurfaceHandle) => void
  /** Registers an external asset for `HostAssets*` SVG documents (`'full'` profile only). */
  readonly registerSvgAsset: (
    url: string | Uint8Array,
    bytes: string | Uint8Array,
    mediaType?: string | Uint8Array,
  ) => void
  /** Removes a previously registered SVG host asset (`'full'` profile only). */
  readonly removeSvgAsset: (url: string | Uint8Array) => void
  /** Hit-tests a retained SVG document at surface coordinates `(x, y)` (`'full'` profile only). */
  readonly svgHitTest: (surface: SurfaceHandle, x: number, y: number) => SvgHitResult
  /** Destroys a previously created UI or SVG overlay surface (`'full'` profile only). */
  readonly destroySurface: (surface: SurfaceHandle) => void
  /** Sets ordered post-tonemap 2D overlay surfaces composited over subsequent 3D frames. */
  readonly setOverlaySurfaces: (surfaces: ReadonlyArray<SurfaceHandle>) => void
  /** Connects `producer -> consumer` in the surface composition DAG, rejecting cycles (`'full'` profile only). */
  readonly connectSurfaces: (producer: SurfaceHandle, consumer: SurfaceHandle) => void
  /** Removes dependency edge `producer -> consumer` from the surface DAG (`'full'` profile only). */
  readonly disconnectSurfaces: (producer: SurfaceHandle, consumer: SurfaceHandle) => void
  /** Configures ordered 3D world UI/SVG quad planes rendered in the HDR pass (`'full'` profile only). */
  readonly setWorldPlanes: (planes: ReadonlyArray<WorldPlaneConfig>) => void
  /** Raycasts a world ray against configured 3D UI/SVG planes (`'full'` profile only). */
  readonly raycastWorldPlanes: (origin: BindgenVec3, dir: BindgenVec3) => PlaneRaycastHit
  /** Binds a Mode 2 UI root hosting a 3D `CanvasNode` surface ID (`'full'` profile only). */
  readonly setMode2Root: (root: SurfaceHandle | undefined, canvasSurfaceId?: number) => void
  /** Uploads an indexed 12-float PBR custom mesh (`[pos.xyz, normal.xyz, uv.xy, tangent.xyzw]`). */
  readonly createCustomMesh: (
    vertices: Float32Array | ReadonlyArray<number>,
    indices: Uint32Array | ReadonlyArray<number>,
  ) => CustomMeshHandle
  /** Destroys a previously uploaded or extruded custom mesh and removes referencing sparse draws. */
  readonly destroyCustomMesh: (mesh: CustomMeshHandle) => void
  /** Replaces the frame's sparse custom-mesh and textured PBR draw list. */
  readonly setSparseDraws: (draws: ReadonlyArray<SparseMeshDraw>) => void
  /** Shapes, wraps, and extrudes UTF-8 text into a centered 3D PBR custom mesh (`'full'` profile only). */
  readonly extrudeShapedText: (
    text: string,
    options: ShapedTextExtrudeOptions,
  ) => ShapedTextMeshResult
  /** Lays out a live UI surface (including multi-script, vertical, drop-cap, float, and column runs) and extrudes all visible text into a centered 3D PBR custom mesh (`'full'` profile only). */
  readonly extrudeUiSurface: (
    surface: SurfaceHandle,
    options: UiSurfaceExtrudeInput,
  ) => ShapedTextMeshResult
  /** Parses and extrudes the affine vector subset of SVG markup into a 3D PBR mesh (`'full'` profile only). */
  readonly extrudeSvg: (
    markup: string | Uint8Array,
    options: SvgExtrudeOptions,
  ) => SvgExtrudeMeshResult
  /** Returns the reverse-paint-order hit mirror rectangles for a UI/HTML surface (`0xFFFFFFFF` = ambiguous). */
  readonly uiHitSnapshot: (
    surface: SurfaceHandle,
    timeSec?: number,
  ) => readonly UiHitMirrorEntry[]
  /** Authoritative reverse-paint-order UI/HTML surface hit test returning target `nodeId` or `0` (`0` = miss). */
  readonly uiHitTest: (
    surface: SurfaceHandle,
    x: number,
    y: number,
    timeSec?: number,
  ) => number
  readonly updateShaderGraph: (
    spec: PostFx.ShaderGraphSpec,
  ) => Promise<SceneFrame.ShaderUpdateOutcome>
  /** Resolves when every frame submitted so far has finished on the GPU. */
  readonly gpuIdle: () => Promise<void>
  /** Resolves with `DeviceLost` if the WebGPU device is lost. */
  readonly deviceLost: Promise<Err.DeviceLost>
  readonly stats: () => SceneFrame.EngineStats
  readonly dispose: () => void
  readonly [Symbol.dispose]: () => void
}

interface PendingCompile {
  readonly resolve: (outcome: SceneFrame.ShaderUpdateOutcome) => void
  readonly reject: (err: Err.GfxError) => void
}

interface EngineState {
  engineId: bigint
  disposed: boolean
  deviceLostError: Err.DeviceLost | undefined
  resolveDeviceLost: ((err: Err.DeviceLost) => void) | undefined
  onDeviceLostCallback: ((err: Err.DeviceLost) => void) | undefined
  activeCompileId: number | undefined
  readonly pendingShaderCompiles: Map<number, PendingCompile>
  width: number
  height: number
  frameCount: number
  readonly activeTextSlots: Set<number>
  initPollHook: (() => void) | undefined
  wasmRef: WasmHost.WasmHostHandle | undefined
}

let nextCanvasId = 1
const utf8Encoder = new TextEncoder()
const isLittleEndian = (() => {
  const buf = new ArrayBuffer(4)
  new Uint32Array(buf)[0] = 0x04030201
  return new Uint8Array(buf)[0] === 0x01
})()

const toLeFloat32Bytes = (vertices: Float32Array | ReadonlyArray<number>): Uint8Array => {
  if (vertices instanceof Float32Array && isLittleEndian) {
    return new Uint8Array(vertices.buffer, vertices.byteOffset, vertices.byteLength)
  }
  if (isLittleEndian) {
    const f32 = new Float32Array(vertices)
    return new Uint8Array(f32.buffer, f32.byteOffset, f32.byteLength)
  }
  const out = new Uint8Array(vertices.length * 4)
  const view = new DataView(out.buffer)
  for (let i = 0; i < vertices.length; i++) {
    view.setFloat32(i * 4, vertices[i]!, true)
  }
  return out
}

const toLeUint32Bytes = (indices: Uint32Array | ReadonlyArray<number>): Uint8Array => {
  if (!(indices instanceof Uint32Array)) {
    for (let i = 0; i < indices.length; i++) {
      const v = indices[i]!
      if (!Number.isInteger(v) || v < 0 || v > 0xffffffff) {
        throw Err.gfxError(
          new Err.InvalidScenePacket({
            detail: `custom mesh index[${i}] must be a non-negative 32-bit integer`,
          }),
        )
      }
    }
  }
  if (indices instanceof Uint32Array && isLittleEndian) {
    return new Uint8Array(indices.buffer, indices.byteOffset, indices.byteLength)
  }
  if (isLittleEndian) {
    const u32 = new Uint32Array(indices)
    return new Uint8Array(u32.buffer, u32.byteOffset, u32.byteLength)
  }
  const out = new Uint8Array(indices.length * 4)
  const view = new DataView(out.buffer)
  for (let i = 0; i < indices.length; i++) {
    view.setUint32(i * 4, indices[i]!, true)
  }
  return out
}

const defaultFetchWasmSource = async (url: string): Promise<WasmSource> => {
  let response: Response
  try {
    response = await fetch(url)
  } catch (cause) {
    throw Err.gfxError(new Err.AssetFetchFailed({ url, cause }))
  }
  if (!response.ok) {
    throw Err.gfxError(new Err.AssetFetchFailed({ url, status: response.status }))
  }
  const contentType = response.headers.get('content-type')?.toLowerCase() ?? ''
  if (
    typeof WebAssembly.instantiateStreaming === 'function' &&
    contentType.includes('application/wasm')
  ) {
    return response
  }
  try {
    return new Uint8Array(await response.arrayBuffer())
  } catch (cause) {
    throw Err.gfxError(new Err.AssetFetchFailed({ url, cause }))
  }
}

const triggerLost = (state: EngineState, reason: string, detail?: string): void => {
  if (state.disposed || state.deviceLostError !== undefined) return
  const err = new Err.DeviceLost({ reason, ...(detail === undefined ? {} : { detail }) })
  state.deviceLostError = err
  state.activeCompileId = undefined
  const wrapped = Err.gfxError(err)
  for (const waiter of state.pendingShaderCompiles.values()) {
    waiter.reject(wrapped)
  }
  state.pendingShaderCompiles.clear()
  state.resolveDeviceLost?.(err)
  state.resolveDeviceLost = undefined
  state.onDeviceLostCallback?.(err)
}

const checkLiveSync = (state: EngineState, operation: string): Err.GfxError | undefined => {
  if (state.disposed) return Err.gfxError(new Err.Disposed({ operation }))
  if (state.deviceLostError !== undefined) return Err.gfxError(state.deviceLostError)
  return undefined
}

const mapBindgenWithLost = (
  state: EngineState,
  operation: string,
  err: unknown,
  slot?: number,
  text?: string,
): Err.GfxError =>
  WasmHost.mapBindgenError(operation, err, {
    slot,
    text,
    onDeviceLost: (reason, detail) => {
      triggerLost(state, reason, detail)
    },
  })

const settleCompileResult = (state: EngineState, cid: number, sgRc: number): void => {
  state.activeCompileId = undefined
  const waiter = state.pendingShaderCompiles.get(cid)
  if (waiter === undefined) return
  state.pendingShaderCompiles.delete(cid)
  if (sgRc === 1) waiter.resolve('applied')
  else if (sgRc === 2) waiter.resolve('superseded')
  else waiter.reject(Err.mapReactorCode('updateShaderGraph', sgRc))
}

const pumpShadersAndState = (state: EngineState): void => {
  const wasm = state.wasmRef
  if (wasm === undefined || state.disposed || state.deviceLostError !== undefined) return
  try {
    wasm.scene.poll()
  } catch (err) {
    mapBindgenWithLost(state, 'poll', err)
    return
  }
  const cid = state.activeCompileId
  if (cid === undefined) return
  try {
    const sgRc = wasm.scene.pollShaderGraph(cid)
    if (sgRc !== 0) settleCompileResult(state, cid, sgRc)
  } catch (err) {
    state.activeCompileId = undefined
    const waiter = state.pendingShaderCompiles.get(cid)
    if (waiter !== undefined) {
      state.pendingShaderCompiles.delete(cid)
      waiter.reject(mapBindgenWithLost(state, 'updateShaderGraph', err))
    }
  }
}

const awaitReactorInit = (
  state: EngineState,
  wasm: WasmHost.WasmHostHandle,
  timeoutMs: number,
): Promise<void> =>
  new Promise((resolve, reject) => {
    let settled = false
    const timer = setTimeout(() => {
      if (settled) return
      settled = true
      state.initPollHook = undefined
      reject(Err.gfxError(new Err.InitTimedOut({ timeoutMs })))
    }, timeoutMs)

    const finish = (err?: Err.GfxError): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      state.initPollHook = undefined
      if (err !== undefined) reject(err)
      else resolve()
    }

    const tryPoll = (): void => {
      if (settled || state.disposed) return
      if (state.deviceLostError !== undefined) {
        finish(Err.gfxError(state.deviceLostError))
        return
      }
      try {
        if (wasm.scene.poll() === 1) finish()
      } catch (err) {
        finish(mapBindgenWithLost(state, 'create', err))
      }
    }

    state.initPollHook = tryPoll
    tryPoll()
  })

const disposeHost = (state: EngineState, wasm: WasmHost.WasmHostHandle): void => {
  if (state.disposed) return
  state.disposed = true
  wasm.markDisposed()
  state.initPollHook = undefined
  state.activeCompileId = undefined
  const disposedErr = Err.gfxError(new Err.Disposed({ operation: 'updateShaderGraph' }))
  for (const waiter of state.pendingShaderCompiles.values()) {
    waiter.reject(disposedErr)
  }
  state.pendingShaderCompiles.clear()
  wasm.gpuHost.onWake = undefined
  wasm.gpuHost.onDeviceLost = undefined
  wasm.gpuHost.onUncapturedError = undefined
  try {
    wasm.scene.dispose()
  } catch {
    // Ignore secondary dispose errors on unwind.
  }
  try {
    wasm.mod.dispose()
  } catch {
    // Ignore secondary module dispose errors on unwind.
  }
}

const executeDirectFrame = (
  state: EngineState,
  wasm: WasmHost.WasmHostHandle,
  cache: SlabWordCache,
  frame: SceneFrame.SceneFrame,
): Err.GfxError | undefined => {
  const dead = checkLiveSync(state, 'renderFrame')
  if (dead !== undefined) return dead
  if (frame.meshes.length > FramePacket.MAX_MESHES) {
    return Err.gfxError(
      new Err.InvalidScenePacket({
        detail: `meshCount ${frame.meshes.length} exceeds ${FramePacket.MAX_MESHES}`,
      }),
    )
  }
  if (frame.lights.length > FramePacket.MAX_LIGHTS) {
    return Err.gfxError(
      new Err.InvalidScenePacket({
        detail: `lightCount ${frame.lights.length} exceeds ${FramePacket.MAX_LIGHTS}`,
      }),
    )
  }
  const totalBytes =
    FramePacket.HEADER_BYTES +
    frame.meshes.length * FramePacket.MESH_STRIDE +
    frame.lights.length * FramePacket.LIGHT_STRIDE
  const slab = wasm.mod.slabView(totalBytes)
  let encErr: Err.GfxError | undefined
  if (FramePacket.IS_LITTLE_ENDIAN && (slab.byteOffset & 3) === 0) {
    syncSlabWords(cache, slab.buffer, slab.byteOffset)
    encErr = FramePacket.encodeIntoWords(frame, cache.f32, cache.u32, 0, totalBytes)
  } else {
    encErr = FramePacket.encodeInto(frame, slab)
  }
  if (encErr !== undefined) return encErr
  wasm.scene.renderPacket(slab)
  state.frameCount++
  return undefined
}

const buildEngineHandle = (state: EngineState, wasm: WasmHost.WasmHostHandle, deviceLost: Promise<Err.DeviceLost>): GfxEngine => {
  const slabCache: SlabWordCache = {
    buf: undefined,
    ptr: -1,
    u32: new Uint32Array(0),
    f32: new Float32Array(0),
  }

  const renderFrameSafe = (frame: SceneFrame.SceneFrame): Err.GfxError | undefined => {
    try {
      return executeDirectFrame(state, wasm, slabCache, frame)
    } catch (err) {
      return mapBindgenWithLost(state, 'renderFrame', err)
    }
  }

  const renderFrameTypedSafe = (frame: TypedSceneFrame): Err.GfxError | undefined => {
    const dead = checkLiveSync(state, 'renderFrame')
    if (dead !== undefined) return dead
    try {
      wasm.scene.renderFrame(frame)
      state.frameCount++
      return undefined
    } catch (err) {
      return mapBindgenWithLost(state, 'renderFrame', err)
    }
  }

  const instances = makeInstanceTable(
    {
      checkLive: (op) => checkLiveSync(state, op),
      mapError: (op, err) => mapBindgenWithLost(state, op, err),
      onFrameRendered: () => {
        state.frameCount++
      },
    },
    wasm,
  )

  const assertOwnedSurface = (surface: SurfaceHandle): void => {
    if (surface.engineId !== state.engineId) {
      throw Err.gfxError(
        new Err.InvalidSurfaceHandle({
          detail: 'SurfaceHandle belongs to a different GfxEngine instance',
        }),
      )
    }
  }

  const assertOwnedMesh = (mesh: CustomMeshHandle): void => {
    if (mesh.engineId !== state.engineId) {
      throw Err.gfxError(
        new Err.InvalidScenePacket({
          detail: 'CustomMeshHandle belongs to a different GfxEngine instance',
        }),
      )
    }
  }

  const runLiveSync = <T>(op: string, fn: () => T): T => {
    const dead = checkLiveSync(state, op)
    if (dead !== undefined) throw dead
    try {
      return fn()
    } catch (err) {
      throw mapBindgenWithLost(state, op, err)
    }
  }

  const dispose = (): void => {
    disposeHost(state, wasm)
  }

  return {
    engineId: state.engineId,
    instances,
    renderFrame: (frame) => {
      const err = renderFrameSafe(frame)
      if (err !== undefined) throw err
    },
    renderFrameSafe,
    renderFrameTyped: (frame) => {
      const err = renderFrameTypedSafe(frame)
      if (err !== undefined) throw err
    },
    renderFrameTypedSafe,
    resize: (newW, newH) => {
      const dead = checkLiveSync(state, 'resize')
      if (dead !== undefined) throw dead
      const w = Math.floor(newW)
      const h = Math.floor(newH)
      if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) {
        throw Err.gfxError(
          new Err.InvalidScenePacket({ detail: `Invalid resize dimensions ${newW}x${newH}` }),
        )
      }
      try {
        wasm.scene.resize(w >>> 0, h >>> 0)
      } catch (err) {
        throw mapBindgenWithLost(state, 'resize', err)
      }
      state.width = w
      state.height = h
    },
    loadFont: (bytes) => {
      const dead = checkLiveSync(state, 'loadFont')
      if (dead !== undefined) throw dead
      if (bytes.byteLength === 0) {
        throw Err.gfxError(new Err.FontInvalid({ detail: 'Font buffer is empty' }))
      }
      try {
        wasm.scene.loadFont(bytes)
      } catch (err) {
        throw mapBindgenWithLost(state, 'loadFont', err)
      }
    },
    setText: (slot, text, options) => {
      const dead = checkLiveSync(state, 'setText')
      if (dead !== undefined) throw dead
      if (!Number.isInteger(slot) || slot < 0 || slot >= FramePacket.MAX_TEXT_SLOTS) {
        throw Err.gfxError(
          new Err.InvalidScenePacket({ detail: `text slot ${slot} out of range 0..7` }),
        )
      }
      if (text.length === 0) {
        throw Err.gfxError(
          new Err.FontExtrudeFailed({ slot, text, detail: 'Empty text cannot extrude' }),
        )
      }
      try {
        const metrics = wasm.scene.setText(slot >>> 0, text, options)
        state.activeTextSlots.add(slot)
        return metrics
      } catch (err) {
        throw mapBindgenWithLost(state, 'setText', err, slot, text)
      }
    },
    clearText: (slot) => {
      const dead = checkLiveSync(state, 'clearText')
      if (dead !== undefined) throw dead
      if (!Number.isInteger(slot) || slot < 0 || slot >= FramePacket.MAX_TEXT_SLOTS) {
        throw Err.gfxError(
          new Err.InvalidScenePacket({ detail: `text slot ${slot} out of range 0..7` }),
        )
      }
      try {
        wasm.scene.clearText(slot >>> 0)
      } catch (err) {
        throw mapBindgenWithLost(state, 'clearText', err, slot)
      }
      state.activeTextSlots.delete(slot)
    },
    registerFont: (bytes) =>
      runLiveSync('registerFont', () => wasm.scene.registerFont(bytes)),
    createUiSurface: (width, height) =>
      runLiveSync('createUiSurface', () =>
        wasm.scene.createUiSurface(
          Number.isFinite(width) && width > 0 ? Math.floor(width) >>> 0 : 0,
          Number.isFinite(height) && height > 0 ? Math.floor(height) >>> 0 : 0,
        ),
      ),
    uiApplyMutations: (surface, wire) =>
      runLiveSync('uiApplyMutations', () => {
        assertOwnedSurface(surface)
        wasm.scene.uiApplyMutations(surface, wire)
      }),
    createSvgSurface: (markup, width, height) =>
      runLiveSync('createSvgSurface', () => {
        const bytes = typeof markup === 'string' ? utf8Encoder.encode(markup) : markup
        return wasm.scene.createSvgSurface(
          bytes,
          Number.isFinite(width) && width > 0 ? Math.floor(width) >>> 0 : 0,
          Number.isFinite(height) && height > 0 ? Math.floor(height) >>> 0 : 0,
        )
      }),
    createSvgSurfaceWithMode: (markup, mode, width, height) =>
      runLiveSync('createSvgSurfaceWithMode', () => {
        const bytes = typeof markup === 'string' ? utf8Encoder.encode(markup) : markup
        return wasm.scene.createSvgSurfaceWithMode(
          bytes,
          mode,
          Number.isFinite(width) && width > 0 ? Math.floor(width) >>> 0 : 0,
          Number.isFinite(height) && height > 0 ? Math.floor(height) >>> 0 : 0,
        )
      }),
    resizeSurface: (surface, width, height) =>
      runLiveSync('resizeSurface', () => {
        assertOwnedSurface(surface)
        wasm.scene.resizeSurface(
          surface,
          Number.isFinite(width) && width > 0 ? Math.floor(width) >>> 0 : 0,
          Number.isFinite(height) && height > 0 ? Math.floor(height) >>> 0 : 0,
        )
      }),
    setSurfaceScale: (surface, scale) =>
      runLiveSync('setSurfaceScale', () => {
        assertOwnedSurface(surface)
        wasm.scene.setSurfaceScale(surface, scale)
      }),
    uiFocusSurface: (surface) =>
      runLiveSync('uiFocusSurface', () => {
        assertOwnedSurface(surface)
        wasm.scene.uiFocusSurface(surface)
      }),
    registerSvgAsset: (url, bytes, mediaType) =>
      runLiveSync('registerSvgAsset', () => {
        const urlBytes = typeof url === 'string' ? utf8Encoder.encode(url) : url
        const bodyBytes = typeof bytes === 'string' ? utf8Encoder.encode(bytes) : bytes
        const mtBytes =
          mediaType === undefined
            ? new Uint8Array(0)
            : typeof mediaType === 'string'
              ? utf8Encoder.encode(mediaType)
              : mediaType
        wasm.scene.registerSvgAsset(urlBytes, bodyBytes, mtBytes)
      }),
    removeSvgAsset: (url) =>
      runLiveSync('removeSvgAsset', () => {
        const urlBytes = typeof url === 'string' ? utf8Encoder.encode(url) : url
        wasm.scene.removeSvgAsset(urlBytes)
      }),
    svgHitTest: (surface, x, y) =>
      runLiveSync('svgHitTest', () => {
        assertOwnedSurface(surface)
        return wasm.scene.svgHitTest(surface, x, y)
      }),
    destroySurface: (surface) =>
      runLiveSync('destroySurface', () => {
        assertOwnedSurface(surface)
        wasm.scene.destroySurface(surface)
      }),
    setOverlaySurfaces: (surfaces) =>
      runLiveSync('setOverlaySurfaces', () => {
        for (const surface of surfaces) {
          assertOwnedSurface(surface)
        }
        wasm.scene.setOverlaySurfaces(surfaces)
      }),
    connectSurfaces: (producer, consumer) =>
      runLiveSync('connectSurfaces', () => {
        assertOwnedSurface(producer)
        assertOwnedSurface(consumer)
        wasm.scene.connectSurfaces(producer, consumer)
      }),
    disconnectSurfaces: (producer, consumer) =>
      runLiveSync('disconnectSurfaces', () => {
        assertOwnedSurface(producer)
        assertOwnedSurface(consumer)
        wasm.scene.disconnectSurfaces(producer, consumer)
      }),
    setWorldPlanes: (planes) =>
      runLiveSync('setWorldPlanes', () => {
        for (const plane of planes) {
          assertOwnedSurface(plane.surface)
        }
        wasm.scene.setWorldPlanes(planes)
      }),
    raycastWorldPlanes: (origin, dir) =>
      runLiveSync('raycastWorldPlanes', () => wasm.scene.raycastWorldPlanes(origin, dir)),
    setMode2Root: (root, canvasSurfaceId = 0) =>
      runLiveSync('setMode2Root', () => {
        if (root !== undefined) {
          assertOwnedSurface(root)
        }
        wasm.scene.setMode2Root(root, canvasSurfaceId >>> 0)
      }),
    createCustomMesh: (vertices, indices) =>
      runLiveSync('createCustomMesh', () =>
        wasm.scene.createCustomMesh(toLeFloat32Bytes(vertices), toLeUint32Bytes(indices)),
      ),
    destroyCustomMesh: (mesh) =>
      runLiveSync('destroyCustomMesh', () => {
        assertOwnedMesh(mesh)
        wasm.scene.destroyCustomMesh(mesh)
      }),
    setSparseDraws: (draws) =>
      runLiveSync('setSparseDraws', () => {
        for (const draw of draws) {
          assertOwnedMesh(draw.mesh)
          if (draw.albedoSurface !== undefined) {
            assertOwnedSurface(draw.albedoSurface)
          }
        }
        wasm.scene.setSparseDraws(draws)
      }),
    extrudeShapedText: (text, options) =>
      runLiveSync('extrudeShapedText', () => wasm.scene.extrudeShapedText(text, options)),
    extrudeUiSurface: (surface, options) =>
      runLiveSync('extrudeUiSurface', () => {
        assertOwnedSurface(surface)
        return wasm.scene.extrudeUiSurface(surface, {
          ...options,
          timeSec: options.timeSec ?? 0,
        })
      }),
    extrudeSvg: (markup, options) =>
      runLiveSync('extrudeSvg', () => {
        const bytes = typeof markup === 'string' ? utf8Encoder.encode(markup) : markup
        return wasm.scene.extrudeSvg(bytes, options)
      }),
    uiHitSnapshot: (surface, timeSec = 0) =>
      runLiveSync('uiHitSnapshot', () => {
        assertOwnedSurface(surface)
        return wasm.scene.uiHitSnapshot(surface, timeSec)
      }),
    uiHitTest: (surface, x, y, timeSec = 0) =>
      runLiveSync('uiHitTest', () => {
        assertOwnedSurface(surface)
        return wasm.scene.uiHitTest(surface, x, y, timeSec)
      }),
    updateShaderGraph: (spec) => {
      const dead = checkLiveSync(state, 'updateShaderGraph')
      if (dead !== undefined) return Promise.reject(dead)
      const encoded = FramePacket.encodeShaderGraphSpec(spec)
      let compileId: number
      try {
        compileId = wasm.scene.startShaderGraph(encoded)
      } catch (err) {
        return Promise.reject(mapBindgenWithLost(state, 'updateShaderGraph', err))
      }
      for (const [prevId, prevWaiter] of state.pendingShaderCompiles.entries()) {
        if (prevId < compileId) {
          state.pendingShaderCompiles.delete(prevId)
          prevWaiter.resolve('superseded')
        }
      }
      state.activeCompileId = compileId
      return new Promise<SceneFrame.ShaderUpdateOutcome>((resolve, reject) => {
        state.pendingShaderCompiles.set(compileId, { resolve, reject })
      })
    },
    gpuIdle: () => wasm.gpuHost.idle(),
    deviceLost,
    stats: () => ({
      width: state.width,
      height: state.height,
      frameCount: state.frameCount,
      activeTextSlots: state.activeTextSlots.size,
      disposed: state.disposed,
      deviceLost: state.deviceLostError !== undefined,
    }),
    dispose,
    [Symbol.dispose]: dispose,
  }
}

/**
 * Creates and initializes a WebGPU 3D `GfxEngine` on the main thread (or inside a Web Worker).
 *
 * Prewarms the WebGPU adapter and device in parallel with fetching `gfx-scene.wasm`, instantiates
 * the Silk WASM module, and resolves once the renderer is ready to draw frames.
 */
export const createEngine = async (options: CreateEngineOptions): Promise<GfxEngine> => {
  const prewarm = WasmHost.prewarm()
  const profile = options.profile ?? 'core'
  const wasmUrl =
    options.wasmUrl === undefined
      ? defaultWasmUrl(profile)
      : options.wasmUrl instanceof URL
        ? options.wasmUrl.href
        : options.wasmUrl
  const wasmSource: WasmSource =
    options.wasm !== undefined
      ? options.wasm
      : options.wasmBytes !== undefined
        ? options.wasmBytes
        : options.fetchBytes !== undefined
          ? await options.fetchBytes(wasmUrl)
          : await defaultFetchWasmSource(wasmUrl)

  const canvasSelector = options.canvasSelector ?? `#silk-gfx-canvas-${nextCanvasId++}`
  let resolveDeviceLost: ((err: Err.DeviceLost) => void) | undefined
  const deviceLost = new Promise<Err.DeviceLost>((resolve) => {
    resolveDeviceLost = resolve
  })

  const state: EngineState = {
    engineId: 0n,
    disposed: false,
    deviceLostError: undefined,
    resolveDeviceLost,
    onDeviceLostCallback: options.onDeviceLost,
    activeCompileId: undefined,
    pendingShaderCompiles: new Map(),
    width: Math.max(1, Math.floor(options.width)),
    height: Math.max(1, Math.floor(options.height)),
    frameCount: 0,
    activeTextSlots: new Set(),
    initPollHook: undefined,
    wasmRef: undefined,
  }

  const wasm = await WasmHost.instantiate({
    wasm: wasmSource,
    canvas: options.canvas,
    canvasSelector,
    width: state.width,
    height: state.height,
    prewarm,
    onUncapturedError: options.onUncapturedError,
    onDeviceLost: (reason, message) => {
      triggerLost(state, reason, message)
    },
    onWake: () => {
      state.initPollHook?.()
      pumpShadersAndState(state)
    },
  })
  state.engineId = wasm.engineId
  state.wasmRef = wasm

  try {
    await awaitReactorInit(state, wasm, options.initTimeoutMs ?? 15000)
    if (options.initialFonts !== undefined) {
      try {
        for (const fontBytes of options.initialFonts) {
          wasm.scene.registerFont(fontBytes)
        }
      } catch (err) {
        throw mapBindgenWithLost(state, 'registerFont', err)
      }
    }
  } catch (err) {
    disposeHost(state, wasm)
    throw err
  }

  return buildEngineHandle(state, wasm, deviceLost)
}
