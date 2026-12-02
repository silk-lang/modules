import { Context, Deferred, Effect, Layer, type Scope, Stream } from 'effect'
import * as Err from '../core/Error.ts'
import type * as PostFx from '../core/PostFx.ts'
import type * as SceneFrame from '../core/SceneFrame.ts'
import {
  type BindgenVec3,
  createEngine,
  type CustomMeshHandle,
  type EngineProfile,
  type GfxEngine as PlainGfxEngine,
  type PlaneRaycastHit,
  type ShapedTextExtrudeOptions,
  type ShapedTextMeshResult,
  type SparseMeshDraw,
  type SurfaceHandle,
  type SvgExtrudeMeshResult,
  type SvgExtrudeOptions,
  type SvgHitResult,
  type SvgSecurityMode,
  type TypedSceneFrame,
  type UiHitMirrorEntry,
  type UiSurfaceExtrudeInput,
  type UiSurfaceExtrudeOptions,
  type WorldPlaneConfig,
} from '../engine/createEngine.ts'
import { defaultWasmUrl } from '../engine/defaultWasmUrl.ts'
import {
  type InstanceTable,
  TRANSFORM_FLOATS,
  TRANSFORM_MODE,
  TRANSFORM_MODE_COMPOSE,
  TRANSFORM_MODE_COMPOSE_ONCE,
  TRANSFORM_MODE_MATRIX,
} from '../engine/instanceTable.ts'
import * as AssetLoader from './AssetLoader.ts'
import { createTestEngineImpl } from './testEngine.ts'

export {
  TRANSFORM_FLOATS,
  TRANSFORM_MODE,
  TRANSFORM_MODE_COMPOSE,
  TRANSFORM_MODE_COMPOSE_ONCE,
  TRANSFORM_MODE_MATRIX,
  type InstanceTable,
}

export interface GfxEngineConfig {
  /** Profile selecting either the slim `'core'` (default) or `'full'` UI+SVG WASM bundle. */
  readonly profile?: EngineProfile | undefined
  /** Optional WASM binary URL; defaults to the binary bundled for `profile`. */
  readonly wasmUrl?: string | URL | undefined
  /** Fonts pre-registered immediately after init (`'full'` profile only). */
  readonly initialFonts?: ReadonlyArray<Uint8Array> | undefined
  readonly canvas: HTMLCanvasElement | OffscreenCanvas
  readonly canvasSelector?: string | undefined
  readonly width: number
  readonly height: number
  readonly initTimeoutMs?: number | undefined
  readonly onUncapturedError?: ((message: string) => void) | undefined
}

export interface GfxEngineBaseOps {
  readonly instances: InstanceTable
  /** Resolves when every frame submitted so far has finished on the GPU. */
  readonly gpuIdle?: (() => Promise<void>) | undefined
  readonly renderFrame: (frame: SceneFrame.SceneFrame) => Effect.Effect<void, Err.GfxError>
  readonly renderFrameSync?: (frame: SceneFrame.SceneFrame) => Err.GfxError | undefined
  readonly renderFrameTypedSync?: (frame: TypedSceneFrame) => Err.GfxError | undefined
  readonly resize: (width: number, height: number) => Effect.Effect<void, Err.GfxError>
  readonly loadFont: (bytes: Uint8Array) => Effect.Effect<void, Err.GfxError>
  readonly registerFont: (bytes: Uint8Array) => Effect.Effect<number, Err.GfxError>
  readonly setText: (
    slot: number,
    text: string,
    options: SceneFrame.TextExtrudeOptions,
  ) => Effect.Effect<SceneFrame.TextMeshMetrics, Err.GfxError>
  readonly clearText: (slot: number) => Effect.Effect<void, Err.GfxError>
  readonly createUiSurface: (
    width: number,
    height: number,
  ) => Effect.Effect<SurfaceHandle, Err.GfxError>
  readonly uiApplyMutations: (
    surface: SurfaceHandle,
    wire: Uint8Array,
  ) => Effect.Effect<void, Err.GfxError>
  readonly uiFocusSurface: (surface: SurfaceHandle) => Effect.Effect<void, Err.GfxError>
  readonly createSvgSurface: (
    markup: string | Uint8Array,
    width: number,
    height: number,
  ) => Effect.Effect<SurfaceHandle, Err.GfxError>
  readonly createSvgSurfaceWithMode: (
    markup: string | Uint8Array,
    mode: SvgSecurityMode,
    width: number,
    height: number,
  ) => Effect.Effect<SurfaceHandle, Err.GfxError>
  readonly registerSvgAsset: (
    url: string | Uint8Array,
    bytes: string | Uint8Array,
    mediaType?: string | Uint8Array,
  ) => Effect.Effect<void, Err.GfxError>
  readonly removeSvgAsset: (url: string | Uint8Array) => Effect.Effect<void, Err.GfxError>
  readonly resizeSurface: (
    surface: SurfaceHandle,
    width: number,
    height: number,
  ) => Effect.Effect<void, Err.GfxError>
  readonly setSurfaceScale: (
    surface: SurfaceHandle,
    scale: number,
  ) => Effect.Effect<void, Err.GfxError>
  readonly destroySurface: (surface: SurfaceHandle) => Effect.Effect<void, Err.GfxError>
  readonly svgHitTest: (
    surface: SurfaceHandle,
    x: number,
    y: number,
  ) => Effect.Effect<SvgHitResult, Err.GfxError>
  readonly uiHitSnapshot: (
    surface: SurfaceHandle,
    timeSec?: number,
  ) => Effect.Effect<ReadonlyArray<UiHitMirrorEntry>, Err.GfxError>
  readonly uiHitTest: (
    surface: SurfaceHandle,
    x: number,
    y: number,
    timeSec?: number,
  ) => Effect.Effect<number, Err.GfxError>
  readonly setOverlaySurfaces: (
    surfaces: ReadonlyArray<SurfaceHandle>,
  ) => Effect.Effect<void, Err.GfxError>
  readonly connectSurfaces: (
    producer: SurfaceHandle,
    consumer: SurfaceHandle,
  ) => Effect.Effect<void, Err.GfxError>
  readonly disconnectSurfaces: (
    producer: SurfaceHandle,
    consumer: SurfaceHandle,
  ) => Effect.Effect<void, Err.GfxError>
  readonly setWorldPlanes: (
    planes: ReadonlyArray<WorldPlaneConfig>,
  ) => Effect.Effect<void, Err.GfxError>
  readonly raycastWorldPlanes: (
    origin: BindgenVec3,
    dir: BindgenVec3,
  ) => Effect.Effect<PlaneRaycastHit, Err.GfxError>
  readonly setMode2Root: (
    root: SurfaceHandle | undefined,
    canvasSurfaceId?: number,
  ) => Effect.Effect<void, Err.GfxError>
  readonly createCustomMesh: (
    vertices: Float32Array | ReadonlyArray<number>,
    indices: Uint32Array | ReadonlyArray<number>,
  ) => Effect.Effect<CustomMeshHandle, Err.GfxError>
  readonly destroyCustomMesh: (mesh: CustomMeshHandle) => Effect.Effect<void, Err.GfxError>
  readonly setSparseDraws: (
    draws: ReadonlyArray<SparseMeshDraw>,
  ) => Effect.Effect<void, Err.GfxError>
  readonly extrudeShapedText: (
    text: string,
    options: ShapedTextExtrudeOptions,
  ) => Effect.Effect<ShapedTextMeshResult, Err.GfxError>
  readonly extrudeUiSurface: (
    surface: SurfaceHandle,
    options: UiSurfaceExtrudeInput,
  ) => Effect.Effect<ShapedTextMeshResult, Err.GfxError>
  readonly extrudeSvg: (
    markup: string | Uint8Array,
    options: SvgExtrudeOptions,
  ) => Effect.Effect<SvgExtrudeMeshResult, Err.GfxError>
  readonly updateShaderGraph: (
    spec: PostFx.ShaderGraphSpec,
  ) => Effect.Effect<SceneFrame.ShaderUpdateOutcome, Err.GfxError>
  readonly awaitDeviceLost: Effect.Effect<Err.DeviceLost>
  readonly stats: Effect.Effect<SceneFrame.EngineStats>
}

export interface GfxEngineScopedOps {
  readonly createUiSurfaceScoped: (
    width: number,
    height: number,
  ) => Effect.Effect<SurfaceHandle, Err.GfxError, Scope.Scope>
  readonly createSvgSurfaceScoped: (
    markup: string | Uint8Array,
    width: number,
    height: number,
    mode?: SvgSecurityMode,
  ) => Effect.Effect<SurfaceHandle, Err.GfxError, Scope.Scope>
  readonly createCustomMeshScoped: (
    vertices: Float32Array | ReadonlyArray<number>,
    indices: Uint32Array | ReadonlyArray<number>,
  ) => Effect.Effect<CustomMeshHandle, Err.GfxError, Scope.Scope>
  readonly extrudeShapedTextScoped: (
    text: string,
    options: ShapedTextExtrudeOptions,
  ) => Effect.Effect<ShapedTextMeshResult, Err.GfxError, Scope.Scope>
  readonly extrudeUiSurfaceScoped: (
    surface: SurfaceHandle,
    options: UiSurfaceExtrudeInput,
  ) => Effect.Effect<ShapedTextMeshResult, Err.GfxError, Scope.Scope>
  readonly extrudeSvgScoped: (
    markup: string | Uint8Array,
    options: SvgExtrudeOptions,
  ) => Effect.Effect<SvgExtrudeMeshResult, Err.GfxError, Scope.Scope>
}

export interface GfxEngineService extends GfxEngineBaseOps, GfxEngineScopedOps {}

export class GfxEngine extends Context.Service<GfxEngine, GfxEngineService>()(
  '@silkui/gfx/GfxEngine',
) {}

const toGfxError = (operation: string, cause: unknown): Err.GfxError =>
  Err.isGfxError(cause) ? cause : Err.gfxError(new Err.ReactorCallFailed({ operation, cause }))

const trySync = <A>(operation: string, fn: () => A): Effect.Effect<A, Err.GfxError> =>
  Effect.try({
    try: fn,
    catch: (cause) => toGfxError(operation, cause),
  })

/** Attaches `Effect.acquireRelease` scoped helpers to any base `GfxEngineBaseOps` implementation. */
export const attachScopedOps = (base: GfxEngineBaseOps): GfxEngineService => ({
  ...base,
  createUiSurfaceScoped: (width, height) =>
    Effect.acquireRelease(base.createUiSurface(width, height), (handle) =>
      base.destroySurface(handle).pipe(Effect.ignore),
    ),
  createSvgSurfaceScoped: (markup, width, height, mode) =>
    Effect.acquireRelease(
      mode === undefined
        ? base.createSvgSurface(markup, width, height)
        : base.createSvgSurfaceWithMode(markup, mode, width, height),
      (handle) => base.destroySurface(handle).pipe(Effect.ignore),
    ),
  createCustomMeshScoped: (vertices, indices) =>
    Effect.acquireRelease(base.createCustomMesh(vertices, indices), (mesh) =>
      base.destroyCustomMesh(mesh).pipe(Effect.ignore),
    ),
  extrudeShapedTextScoped: (text, options) =>
    Effect.acquireRelease(base.extrudeShapedText(text, options), (res) =>
      base.destroyCustomMesh(res.mesh).pipe(Effect.ignore),
    ),
  extrudeUiSurfaceScoped: (surface, options) =>
    Effect.acquireRelease(base.extrudeUiSurface(surface, options), (res) =>
      base.destroyCustomMesh(res.mesh).pipe(Effect.ignore),
    ),
  extrudeSvgScoped: (markup, options) =>
    Effect.acquireRelease(base.extrudeSvg(markup, options), (res) =>
      base.destroyCustomMesh(res.mesh).pipe(Effect.ignore),
    ),
})

const withEngineScoped = <A>(
  fn: (engine: GfxEngineService) => Effect.Effect<A, Err.GfxError, Scope.Scope>,
): Effect.Effect<A, Err.GfxError, GfxEngine | Scope.Scope> =>
  Effect.gen(function* () {
    const engine = yield* GfxEngine
    return yield* fn(engine)
  })

/** Scoped helper on `GfxEngine` context: creates a UI surface and destroys it on scope close. */
export const createUiSurfaceScoped = (
  width: number,
  height: number,
): Effect.Effect<SurfaceHandle, Err.GfxError, GfxEngine | Scope.Scope> =>
  withEngineScoped((engine) => engine.createUiSurfaceScoped(width, height))

/** Scoped helper on `GfxEngine` context: creates an SVG surface and destroys it on scope close. */
export const createSvgSurfaceScoped = (
  markup: string | Uint8Array,
  width: number,
  height: number,
  mode?: SvgSecurityMode,
): Effect.Effect<SurfaceHandle, Err.GfxError, GfxEngine | Scope.Scope> =>
  withEngineScoped((engine) => engine.createSvgSurfaceScoped(markup, width, height, mode))

/** Scoped helper on `GfxEngine` context: uploads a custom mesh and destroys it on scope close. */
export const createCustomMeshScoped = (
  vertices: Float32Array | ReadonlyArray<number>,
  indices: Uint32Array | ReadonlyArray<number>,
): Effect.Effect<CustomMeshHandle, Err.GfxError, GfxEngine | Scope.Scope> =>
  withEngineScoped((engine) => engine.createCustomMeshScoped(vertices, indices))

/** Scoped helper on `GfxEngine` context: extrudes shaped text into a 3D mesh destroyed on scope close. */
export const extrudeShapedTextScoped = (
  text: string,
  options: ShapedTextExtrudeOptions,
): Effect.Effect<ShapedTextMeshResult, Err.GfxError, GfxEngine | Scope.Scope> =>
  withEngineScoped((engine) => engine.extrudeShapedTextScoped(text, options))

/** Scoped helper on `GfxEngine` context: extrudes visible text from a laid-out UI surface into a 3D mesh destroyed on scope close. */
export const extrudeUiSurfaceScoped = (
  surface: SurfaceHandle,
  options: UiSurfaceExtrudeInput,
): Effect.Effect<ShapedTextMeshResult, Err.GfxError, GfxEngine | Scope.Scope> =>
  withEngineScoped((engine) => engine.extrudeUiSurfaceScoped(surface, options))

/** Scoped helper on `GfxEngine` context: extrudes SVG paths into a 3D mesh destroyed on scope close. */
export const extrudeSvgScoped = (
  markup: string | Uint8Array,
  options: SvgExtrudeOptions,
): Effect.Effect<SvgExtrudeMeshResult, Err.GfxError, GfxEngine | Scope.Scope> =>
  withEngineScoped((engine) => engine.extrudeSvgScoped(markup, options))

const wrapPlainEngine = (
  plain: PlainGfxEngine,
  deviceLostDeferred: Deferred.Deferred<Err.DeviceLost>,
): GfxEngineService =>
  attachScopedOps({
    instances: plain.instances,
    gpuIdle: plain.gpuIdle,
    renderFrameSync: plain.renderFrameSafe,
    renderFrameTypedSync: plain.renderFrameTypedSafe,
    renderFrame: (frame) =>
      Effect.suspend(() => {
        const err = plain.renderFrameSafe(frame)
        return err === undefined ? Effect.void : Effect.fail(err)
      }),
    resize: (width, height) => trySync('resize', () => plain.resize(width, height)),
    loadFont: (bytes) => trySync('loadFont', () => plain.loadFont(bytes)),
    registerFont: (bytes) => trySync('registerFont', () => plain.registerFont(bytes)),
    setText: (slot, text, options) => trySync('setText', () => plain.setText(slot, text, options)),
    clearText: (slot) => trySync('clearText', () => plain.clearText(slot)),
    createUiSurface: (width, height) =>
      trySync('createUiSurface', () => plain.createUiSurface(width, height)),
    uiApplyMutations: (surface, wire) =>
      trySync('uiApplyMutations', () => plain.uiApplyMutations(surface, wire)),
    uiFocusSurface: (surface) => trySync('uiFocusSurface', () => plain.uiFocusSurface(surface)),
    createSvgSurface: (markup, width, height) =>
      trySync('createSvgSurface', () => plain.createSvgSurface(markup, width, height)),
    createSvgSurfaceWithMode: (markup, mode, width, height) =>
      trySync('createSvgSurfaceWithMode', () =>
        plain.createSvgSurfaceWithMode(markup, mode, width, height),
      ),
    registerSvgAsset: (url, bytes, mediaType) =>
      trySync('registerSvgAsset', () => plain.registerSvgAsset(url, bytes, mediaType)),
    removeSvgAsset: (url) => trySync('removeSvgAsset', () => plain.removeSvgAsset(url)),
    resizeSurface: (surface, width, height) =>
      trySync('resizeSurface', () => plain.resizeSurface(surface, width, height)),
    setSurfaceScale: (surface, scale) =>
      trySync('setSurfaceScale', () => plain.setSurfaceScale(surface, scale)),
    destroySurface: (surface) => trySync('destroySurface', () => plain.destroySurface(surface)),
    svgHitTest: (surface, x, y) => trySync('svgHitTest', () => plain.svgHitTest(surface, x, y)),
    uiHitSnapshot: (surface, timeSec) =>
      trySync('uiHitSnapshot', () => plain.uiHitSnapshot(surface, timeSec)),
    uiHitTest: (surface, x, y, timeSec) =>
      trySync('uiHitTest', () => plain.uiHitTest(surface, x, y, timeSec)),
    setOverlaySurfaces: (surfaces) =>
      trySync('setOverlaySurfaces', () => plain.setOverlaySurfaces(surfaces)),
    connectSurfaces: (producer, consumer) =>
      trySync('connectSurfaces', () => plain.connectSurfaces(producer, consumer)),
    disconnectSurfaces: (producer, consumer) =>
      trySync('disconnectSurfaces', () => plain.disconnectSurfaces(producer, consumer)),
    setWorldPlanes: (planes) => trySync('setWorldPlanes', () => plain.setWorldPlanes(planes)),
    raycastWorldPlanes: (origin, dir) =>
      trySync('raycastWorldPlanes', () => plain.raycastWorldPlanes(origin, dir)),
    setMode2Root: (root, canvasSurfaceId) =>
      trySync('setMode2Root', () => plain.setMode2Root(root, canvasSurfaceId)),
    createCustomMesh: (vertices, indices) =>
      trySync('createCustomMesh', () => plain.createCustomMesh(vertices, indices)),
    destroyCustomMesh: (mesh) => trySync('destroyCustomMesh', () => plain.destroyCustomMesh(mesh)),
    setSparseDraws: (draws) => trySync('setSparseDraws', () => plain.setSparseDraws(draws)),
    extrudeShapedText: (text, options) =>
      trySync('extrudeShapedText', () => plain.extrudeShapedText(text, options)),
    extrudeUiSurface: (surface, options) =>
      trySync('extrudeUiSurface', () => plain.extrudeUiSurface(surface, options)),
    extrudeSvg: (markup, options) =>
      trySync('extrudeSvg', () => plain.extrudeSvg(markup, options)),
    updateShaderGraph: (spec) =>
      Effect.tryPromise({
        try: () => plain.updateShaderGraph(spec),
        catch: (cause) => toGfxError('updateShaderGraph', cause),
      }),
    awaitDeviceLost: Deferred.await(deviceLostDeferred),
    stats: Effect.sync(() => plain.stats()),
  })

/** Scoped Effect constructor for a live WebGPU `GfxEngineService`. */
export const makeWasmEngine = Effect.fnUntraced(function* (config: GfxEngineConfig) {
  const loader = yield* AssetLoader.AssetLoader
  const profile = config.profile ?? 'core'
  const wasmUrl =
    config.wasmUrl === undefined
      ? defaultWasmUrl(profile)
      : config.wasmUrl instanceof URL
        ? config.wasmUrl.href
        : config.wasmUrl
  const wasmBytes = yield* loader.loadBytes(wasmUrl)
  const deviceLostDeferred = Deferred.makeUnsafe<Err.DeviceLost>()

  const plain = yield* Effect.acquireRelease(
    Effect.tryPromise({
      try: () =>
        createEngine({
          canvas: config.canvas,
          width: config.width,
          height: config.height,
          profile,
          ...(config.initialFonts === undefined ? {} : { initialFonts: config.initialFonts }),
          wasmBytes,
          canvasSelector: config.canvasSelector,
          initTimeoutMs: config.initTimeoutMs,
          onUncapturedError: config.onUncapturedError,
          onDeviceLost: (err) => {
            Deferred.doneUnsafe(deviceLostDeferred, Effect.succeed(err))
          },
        }),
      catch: (cause) => toGfxError('create', cause),
    }),
    (engine) =>
      Effect.sync(() => {
        engine.dispose()
      }),
  )

  return wrapPlainEngine(plain, deviceLostDeferred)
})

export const layer = (
  config: GfxEngineConfig,
): Layer.Layer<GfxEngine, Err.GfxError, AssetLoader.AssetLoader> =>
  Layer.effect(GfxEngine, makeWasmEngine(config))

export const layerNoDeps = (config: GfxEngineConfig): Layer.Layer<GfxEngine, Err.GfxError> =>
  layer(config).pipe(Layer.provide(AssetLoader.layerNoDeps))

/** Suspends until the next `requestAnimationFrame` callback and returns its timestamp in ms. */
export const nextFrame: Effect.Effect<number> = Effect.callback<number>((resume) => {
  const id = requestAnimationFrame((nowMs) => {
    resume(Effect.succeed(nowMs))
  })
  return Effect.sync(() => {
    cancelAnimationFrame(id)
  })
})

/** Infinite stream of `{ timeSec, dtSec }` browser animation frame ticks. */
export const frameStream: Stream.Stream<{
  readonly timeSec: number
  readonly dtSec: number
}> = Stream.suspend(() => {
  let prevMs: number | undefined
  return Stream.fromEffectRepeat(
    Effect.map(nextFrame, (nowMs) => {
      const dtSec = prevMs === undefined ? 0 : Math.max(0, (nowMs - prevMs) / 1000)
      prevMs = nowMs
      return { timeSec: nowMs / 1000, dtSec }
    }),
  )
})

export interface TestTextRecord {
  readonly text: string
  readonly options: SceneFrame.TextExtrudeOptions
  readonly metrics: SceneFrame.TextMeshMetrics
}

export interface TestShaderHistoryEntry {
  readonly id: number
  readonly spec: PostFx.ShaderGraphSpec
  readonly state: 'pending' | 'applied' | 'superseded' | 'failed'
}

export interface TestSurfaceRecord {
  readonly handle: SurfaceHandle
  readonly kind: 'ui' | 'svg'
  width: number
  height: number
  readonly mode?: SvgSecurityMode | undefined
  markup?: string | undefined
  wireCount: number
  focused: boolean
  hitSnapshot: ReadonlyArray<UiHitMirrorEntry>
}

export interface TestCustomMeshRecord {
  readonly handle: CustomMeshHandle
  readonly triangleCount: number
  readonly kind: 'custom' | 'shapedText' | 'svg'
  readonly label?: string | undefined
}

export interface TestGfxEngine {
  readonly layer: Layer.Layer<GfxEngine>
  readonly frames: () => ReadonlyArray<SceneFrame.SceneFrame>
  readonly packets: () => ReadonlyArray<Uint8Array>
  readonly textSlots: () => ReadonlyMap<number, TestTextRecord>
  readonly loadedFonts: () => ReadonlyArray<Uint8Array>
  readonly shaderHistory: () => ReadonlyArray<TestShaderHistoryEntry>
  readonly activeShader: () => PostFx.ShaderGraphSpec | undefined
  readonly resizeHistory: () => ReadonlyArray<{ readonly width: number; readonly height: number }>
  readonly surfaces: () => ReadonlyMap<number, TestSurfaceRecord>
  readonly customMeshes: () => ReadonlyMap<number, TestCustomMeshRecord>
  readonly overlay: () => ReadonlyArray<SurfaceHandle>
  readonly worldPlanes: () => ReadonlyArray<WorldPlaneConfig>
  readonly sparseDraws: () => ReadonlyArray<SparseMeshDraw>
  readonly mode2Binding: () => {
    readonly root: SurfaceHandle | undefined
    readonly canvasSurfaceId: number | undefined
  }
  readonly setMockUiHitSnapshot: (
    surface: SurfaceHandle,
    entries: ReadonlyArray<UiHitMirrorEntry>,
  ) => void
  readonly failNextRender: (error: Err.GfxError) => void
  readonly failNextShader: (error: Err.GfxError, holdPending?: boolean) => void
  readonly holdShaders: (hold: boolean) => void
  readonly completePendingShader: (compileId?: number) => void
  readonly failPendingShader: (error: Err.GfxError, compileId?: number) => void
  readonly triggerDeviceLost: (reason: string, detail?: string) => void
  readonly stats: () => SceneFrame.EngineStats
}

export interface TestGfxEngineOptions {
  readonly width?: number | undefined
  readonly height?: number | undefined
  readonly holdShaders?: boolean | undefined
  readonly initialFontLoaded?: boolean | undefined
}

/** Deterministic in-memory `GfxEngine` for fast `@effect/vitest` unit and integration tests. */
export const createTestEngine = (options: TestGfxEngineOptions = {}): TestGfxEngine =>
  createTestEngineImpl(GfxEngine, attachScopedOps, options)

export const layerTest = (
  options?: TestGfxEngineOptions,
): { readonly layer: Layer.Layer<GfxEngine>; readonly engine: TestGfxEngine } => {
  const engine = createTestEngine(options)
  return { layer: engine.layer, engine }
}
