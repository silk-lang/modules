import { Context, Deferred, Effect, Layer, Stream } from 'effect'
import * as Err from '../core/Error.ts'
import type * as PostFx from '../core/PostFx.ts'
import type * as SceneFrame from '../core/SceneFrame.ts'
import {
  createEngine,
  type GfxEngine as PlainGfxEngine,
  type TypedSceneFrame,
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
  /** Optional `gfx-scene.wasm` URL; defaults to the binary bundled in `@silkui/gfx`. */
  readonly wasmUrl?: string | URL | undefined
  readonly canvas: HTMLCanvasElement | OffscreenCanvas
  readonly canvasSelector?: string | undefined
  readonly width: number
  readonly height: number
  readonly initTimeoutMs?: number | undefined
  readonly onUncapturedError?: ((message: string) => void) | undefined
}

export interface GfxEngineService {
  readonly instances: InstanceTable
  /** Resolves when every frame submitted so far has finished on the GPU. */
  readonly gpuIdle?: (() => Promise<void>) | undefined
  readonly renderFrame: (frame: SceneFrame.SceneFrame) => Effect.Effect<void, Err.GfxError>
  readonly renderFrameSync?: (frame: SceneFrame.SceneFrame) => Err.GfxError | undefined
  readonly renderFrameTypedSync?: (frame: TypedSceneFrame) => Err.GfxError | undefined
  readonly resize: (width: number, height: number) => Effect.Effect<void, Err.GfxError>
  readonly loadFont: (bytes: Uint8Array) => Effect.Effect<void, Err.GfxError>
  readonly setText: (
    slot: number,
    text: string,
    options: SceneFrame.TextExtrudeOptions,
  ) => Effect.Effect<SceneFrame.TextMeshMetrics, Err.GfxError>
  readonly clearText: (slot: number) => Effect.Effect<void, Err.GfxError>
  readonly updateShaderGraph: (
    spec: PostFx.ShaderGraphSpec,
  ) => Effect.Effect<SceneFrame.ShaderUpdateOutcome, Err.GfxError>
  readonly awaitDeviceLost: Effect.Effect<Err.DeviceLost>
  readonly stats: Effect.Effect<SceneFrame.EngineStats>
}

export class GfxEngine extends Context.Service<GfxEngine, GfxEngineService>()(
  '@silkui/gfx/GfxEngine',
) {}

const toGfxError = (operation: string, cause: unknown): Err.GfxError =>
  Err.isGfxError(cause) ? cause : Err.gfxError(new Err.ReactorCallFailed({ operation, cause }))

const wrapPlainEngine = (
  plain: PlainGfxEngine,
  deviceLostDeferred: Deferred.Deferred<Err.DeviceLost>,
): GfxEngineService => ({
  instances: plain.instances,
  gpuIdle: plain.gpuIdle,
  renderFrameSync: plain.renderFrameSafe,
  renderFrameTypedSync: plain.renderFrameTypedSafe,
  renderFrame: (frame) =>
    Effect.suspend(() => {
      const err = plain.renderFrameSafe(frame)
      return err === undefined ? Effect.void : Effect.fail(err)
    }),
  resize: (width, height) =>
    Effect.try({
      try: () => plain.resize(width, height),
      catch: (cause) => toGfxError('resize', cause),
    }),
  loadFont: (bytes) =>
    Effect.try({
      try: () => plain.loadFont(bytes),
      catch: (cause) => toGfxError('loadFont', cause),
    }),
  setText: (slot, text, options) =>
    Effect.try({
      try: () => plain.setText(slot, text, options),
      catch: (cause) => toGfxError('setText', cause),
    }),
  clearText: (slot) =>
    Effect.try({
      try: () => plain.clearText(slot),
      catch: (cause) => toGfxError('clearText', cause),
    }),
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
  const wasmUrl =
    config.wasmUrl === undefined
      ? defaultWasmUrl()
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

export interface TestGfxEngine {
  readonly layer: Layer.Layer<GfxEngine>
  readonly frames: () => ReadonlyArray<SceneFrame.SceneFrame>
  readonly packets: () => ReadonlyArray<Uint8Array>
  readonly textSlots: () => ReadonlyMap<number, TestTextRecord>
  readonly loadedFonts: () => ReadonlyArray<Uint8Array>
  readonly shaderHistory: () => ReadonlyArray<TestShaderHistoryEntry>
  readonly activeShader: () => PostFx.ShaderGraphSpec | undefined
  readonly resizeHistory: () => ReadonlyArray<{ readonly width: number; readonly height: number }>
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
  createTestEngineImpl(GfxEngine, options)

export const layerTest = (
  options?: TestGfxEngineOptions,
): { readonly layer: Layer.Layer<GfxEngine>; readonly engine: TestGfxEngine } => {
  const engine = createTestEngine(options)
  return { layer: engine.layer, engine }
}
