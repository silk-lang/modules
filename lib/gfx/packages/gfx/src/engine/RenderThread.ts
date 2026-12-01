/**
 * Runs the engine on a dedicated Web Worker so the page's main thread only writes frame slots.
 *
 * The main thread writes each instance's position, rotation and scale into a ring of frame slots
 * in shared memory and publishes the frame; the render thread composes matrices with WASM SIMD,
 * culls, and talks to WebGPU.
 *
 * **Gotchas**
 *
 * Shared memory needs a cross-origin isolated page (`Cross-Origin-Opener-Policy: same-origin` and
 * `Cross-Origin-Embedder-Policy: require-corp`). `connect` rejects when the page is not isolated.
 *
 * Text, fonts and shader graphs are not forwarded yet; use `createEngine` on the main thread for
 * them.
 */
import type * as SceneFrame from '../core/SceneFrame.ts'
import { connectImpl } from './renderThreadClient.ts'
import { serveImpl } from './renderThreadServer.ts'

export interface RenderThreadOptions {
  /** A module worker whose script calls `serve()`. */
  readonly worker: Worker
  readonly canvas: HTMLCanvasElement
  /** Optional `gfx-scene.wasm` URL; defaults to the bundled WASM binary in `@silkui/gfx`. */
  readonly wasmUrl?: string | URL | undefined
  readonly width: number
  readonly height: number
  /** Instances to make room for at the start. `reserve` grows it later. */
  readonly capacity?: number | undefined
  /**
   * Frames the ring holds. Keep small for interactive use (newest state wins) and larger when
   * every published frame must be drawn.
   */
  readonly queueFrames?: number | undefined
  /** Called with engine errors raised on the render thread. */
  readonly onError?: ((message: string) => void) | undefined
}

export interface RenderThread {
  /** Makes room for `count` instances. Do not publish frames until it resolves. */
  readonly reserve: (count: number) => Promise<void>
  /**
   * Position, rotation and scale of the frame being built: `TRANSFORM_FLOATS` floats per instance.
   * The array belongs to one frame and starts as a copy of the previous frame's values; ask again
   * after each `render`.
   */
  readonly transforms: () => Float32Array
  /** Sets the geometry and material of instance `index`, from the next published frame on. */
  readonly set: (index: number, spec: SceneFrame.InstanceSpec) => void
  /** Publishes the frame. Returns `false` when the ring was full and the frame was dropped. */
  readonly render: (view: SceneFrame.SceneView, count: number) => boolean
  /** Resolves when every published frame has finished on the GPU. */
  readonly flush: () => Promise<void>
  /** Frames the render thread has drawn, and the time it spent drawing them, since `connect`. */
  readonly stats: () => { readonly frames: number; readonly busyMs: number }
  readonly resize: (width: number, height: number) => void
  readonly dispose: () => void
  readonly [Symbol.dispose]: () => void
}

/** Starts the engine on `options.worker` and returns the main-thread handle to it. */
export const connect: (options: RenderThreadOptions) => Promise<RenderThread> = connectImpl

/** Worker entry: call once from the module worker passed to `connect`. */
export const serve: () => void = serveImpl
