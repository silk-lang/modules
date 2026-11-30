import { type Component, Renderer } from '@effect/ui'
import { Context, Effect, Layer, Scope } from 'effect'
import type * as Err from '../core/Error.ts'
import * as AssetLoader from '../effect/AssetLoader.ts'
import * as GfxEngine from '../effect/GfxEngine.ts'
import * as FrameSource from './FrameSource.ts'
import * as PointerSource from './PointerSource.ts'
import * as SceneTree from './SceneTree.ts'
import * as Silk3d from './Silk3d.ts'
import * as Silk3dSubscription from './Silk3dSubscription.ts'
import { createHostRuntime, type HostRuntimeHandle } from './internal/hostRuntime.ts'

export interface Silk3dHostInternal {
  readonly runtime: HostRuntimeHandle
  readonly rootContainer: SceneTree.Silk3dNode
}

export class Silk3dHostDebug extends Context.Service<Silk3dHostDebug, Silk3dHostInternal>()(
  '@silkui/gfx/effect-ui/Silk3dHostDebug',
) {}

export interface Silk3dHostOptions {
  /** Optional `gfx-scene.wasm` URL; defaults to the bundled WASM binary in `@silkui/gfx`. */
  readonly wasmUrl?: string | URL | undefined
  readonly canvas: HTMLCanvasElement
  readonly width: number
  readonly height: number
  readonly canvasSelector?: string | undefined
  readonly initTimeoutMs?: number | undefined
  readonly onUncapturedError?: ((message: string) => void) | undefined
}

export type GfxHostOptions = Silk3dHostOptions

export interface MountOptions<Events> extends Silk3dHostOptions {
  readonly onEmit?: ((event: Events) => void) | undefined
}

const buildHostServices = Effect.fnUntraced(function* () {
  const engine = yield* GfxEngine.GfxEngine
  const assetLoader = yield* AssetLoader.AssetLoader
  const frameSource = yield* FrameSource.FrameSource
  const pointerSource = yield* PointerSource.PointerSource
  const stats = yield* engine.stats

  const globalEvents = Silk3dSubscription.makeGlobalEvents((frameCount) => {
    frameSource.setActive(frameCount > 0)
  })

  const runtime = yield* Effect.acquireRelease(
    Effect.sync(() =>
      createHostRuntime({
        engine,
        assetLoader,
        frameSource,
        pointerSource,
        globalEvents,
        initialWidth: stats.width,
        initialHeight: stats.height,
      }),
    ),
    (h) => h.disposeEffect,
  )

  const hostService: Silk3d.Silk3dHostService = {
    loadFontBytes: runtime.loadFontBytes,
    loadFontUrl: runtime.loadFontUrl,
    resizeViewport: runtime.resizeViewport,
    requestRender: runtime.requestRender,
    viewport: runtime.viewport,
  }

  return { runtime, hostService, globalEvents }
})

export const layerFromEngine: Layer.Layer<
  Silk3d.Host | Renderer.Renderer | Silk3dHostDebug,
  never,
  | GfxEngine.GfxEngine
  | AssetLoader.AssetLoader
  | FrameSource.FrameSource
  | PointerSource.PointerSource
> = Layer.unwrap(
  Effect.map(buildHostServices(), ({ runtime, hostService, globalEvents }) =>
    Layer.mergeAll(
      Layer.succeed(Silk3d.Host, hostService),
      Layer.succeed(Silk3dSubscription.GlobalEvents, globalEvents),
      Layer.succeed(Silk3dHostDebug, { runtime, rootContainer: runtime.rootContainer }),
      Renderer.layer(runtime.rendererHost),
    ),
  ),
)

export const layer = (
  options: Silk3dHostOptions,
): Layer.Layer<Silk3d.Host | Renderer.Renderer | Silk3dHostDebug, Err.GfxError> =>
  layerFromEngine.pipe(
    Layer.provide(
      Layer.mergeAll(
        GfxEngine.layerNoDeps({
          wasmUrl: options.wasmUrl,
          canvas: options.canvas,
          width: options.width,
          height: options.height,
          canvasSelector: options.canvasSelector,
          initTimeoutMs: options.initTimeoutMs,
          onUncapturedError: options.onUncapturedError,
        }),
        AssetLoader.layerNoDeps,
        FrameSource.layerBrowser,
        PointerSource.layerCanvas(options.canvas),
      ),
    ),
  )

/**
 * Mounts an `@effect/ui` 3D component onto a browser `<canvas>` within the current `Scope`.
 *
 * Automatically builds the WebGPU `GfxEngine`, `FrameSource`, `PointerSource`, and `Renderer`
 * layers and disposes them cleanly when the `Scope` closes.
 */
export const mount = <Name extends string, Props, Model, Msg, Events>(
  component: Component.Members<Name, Props, Model, Msg, Events, never, Silk3d.Elements, any>,
  props: Props,
  options: MountOptions<Events>,
): Effect.Effect<Renderer.Root<Model, Msg, Props>, Err.GfxError, Scope.Scope> =>
  Effect.gen(function* () {
    const scope = yield* Scope.Scope
    const ctx = yield* Layer.buildWithScope(layer(options), scope)
    const host = Context.get(ctx, Silk3d.Host)
    const debug = Context.get(ctx, Silk3dHostDebug)
    const renderer = Context.get(ctx, Renderer.Renderer)
    const globalEvents = Context.get(ctx, Silk3dSubscription.GlobalEvents)

    return yield* Renderer.mount(
      component,
      props,
      debug.rootContainer,
      options.onEmit === undefined ? undefined : { onEmit: options.onEmit },
    ).pipe(
      Effect.provideService(Silk3d.Host, host),
      Effect.provideService(Renderer.Renderer, renderer),
      Effect.provideService(Silk3dSubscription.GlobalEvents, globalEvents),
    )
  })

export { SceneTree }
