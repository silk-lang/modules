/**
 * Runs the engine on a dedicated Web Worker so the page's main thread only writes frame slots.
 *
 * The main thread writes each instance's position, rotation and scale into a ring of frame slots
 * in shared memory and publishes the frame; the render thread drains ordered resource RPCs before
 * composing matrices with WASM SIMD, culling, and submitting to WebGPU.
 *
 * **Gotchas**
 *
 * Shared memory needs a cross-origin isolated page (`Cross-Origin-Opener-Policy: same-origin` and
 * `Cross-Origin-Embedder-Policy: require-corp`). `connect` rejects when the page is not isolated.
 */
import type * as PostFx from '../core/PostFx.ts'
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
import type { EngineProfile } from './defaultWasmUrl.ts'
import { connectImpl } from './renderThreadClient.ts'
import type { WorkerSurfaceHitSnapshot } from './renderThreadProtocol.ts'
import { serveImpl, type WorkerHitTestResult } from './renderThreadServer.ts'

export type { WorkerHitTestResult, WorkerSurfaceHitSnapshot }

export type SyncHitTestResult =
  | { readonly kind: 'hit'; readonly surface: SurfaceHandle; readonly nodeId: number }
  | { readonly kind: 'miss' }
  | { readonly kind: 'ambiguous'; readonly surface?: SurfaceHandle | undefined }

export interface RenderThreadOptions {
  /** A module worker whose script calls `serve()`. */
  readonly worker: Worker
  readonly canvas: HTMLCanvasElement
  /** Engine WASM profile (`'core'` or `'full'`). Defaults to `'core'`. */
  readonly profile?: EngineProfile | undefined
  /** Optional WASM binary URL; defaults to the bundled WASM binary for `profile`. */
  readonly wasmUrl?: string | URL | undefined
  /** Fonts pre-registered immediately after worker init (`'full'` profile only). */
  readonly initialFonts?: readonly Uint8Array[] | undefined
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
  readonly loadFont: (bytes: Uint8Array) => Promise<void>
  readonly registerFont: (bytes: Uint8Array) => Promise<number>
  readonly setText: (
    slot: number,
    text: string,
    options: SceneFrame.TextExtrudeOptions,
  ) => Promise<SceneFrame.TextMeshMetrics>
  readonly clearText: (slot: number) => Promise<void>
  readonly createUiSurface: (width: number, height: number) => Promise<SurfaceHandle>
  readonly uiApplyMutations: (surface: SurfaceHandle, wire: Uint8Array) => Promise<void>
  readonly uiFocusSurface: (surface: SurfaceHandle) => Promise<void>
  readonly createSvgSurface: (
    markup: string | Uint8Array,
    width: number,
    height: number,
  ) => Promise<SurfaceHandle>
  readonly createSvgSurfaceWithMode: (
    markup: string | Uint8Array,
    mode: SvgSecurityMode,
    width: number,
    height: number,
  ) => Promise<SurfaceHandle>
  readonly registerSvgAsset: (
    url: string | Uint8Array,
    bytes: string | Uint8Array,
    mediaType?: string | Uint8Array,
  ) => Promise<void>
  readonly removeSvgAsset: (url: string | Uint8Array) => Promise<void>
  readonly resizeSurface: (surface: SurfaceHandle, width: number, height: number) => Promise<void>
  readonly setSurfaceScale: (surface: SurfaceHandle, scale: number) => Promise<void>
  readonly destroySurface: (surface: SurfaceHandle) => Promise<void>
  readonly setOverlaySurfaces: (surfaces: readonly SurfaceHandle[]) => Promise<void>
  readonly connectSurfaces: (producer: SurfaceHandle, consumer: SurfaceHandle) => Promise<void>
  readonly disconnectSurfaces: (producer: SurfaceHandle, consumer: SurfaceHandle) => Promise<void>
  readonly setWorldPlanes: (planes: readonly WorldPlaneConfig[]) => Promise<void>
  readonly raycastWorldPlanes: (origin: BindgenVec3, dir: BindgenVec3) => Promise<PlaneRaycastHit>
  readonly setMode2Root: (root: SurfaceHandle | undefined, canvasSurfaceId?: number) => Promise<void>
  readonly createCustomMesh: (
    vertices: Float32Array | readonly number[],
    indices: Uint32Array | readonly number[],
  ) => Promise<CustomMeshHandle>
  readonly destroyCustomMesh: (mesh: CustomMeshHandle) => Promise<void>
  readonly setSparseDraws: (draws: readonly SparseMeshDraw[]) => Promise<void>
  readonly extrudeShapedText: (
    text: string,
    options: ShapedTextExtrudeOptions,
  ) => Promise<ShapedTextMeshResult>
  readonly extrudeUiSurface: (
    surface: SurfaceHandle,
    options: UiSurfaceExtrudeInput,
  ) => Promise<ShapedTextMeshResult>
  readonly extrudeSvg: (
    markup: string | Uint8Array,
    options: SvgExtrudeOptions,
  ) => Promise<SvgExtrudeMeshResult>
  readonly svgHitTest: (surface: SurfaceHandle, x: number, y: number) => Promise<SvgHitResult>
  readonly uiHitSnapshot: (
    surface: SurfaceHandle,
    timeSec?: number,
  ) => Promise<readonly UiHitMirrorEntry[]>
  readonly uiHitTest: (
    surface: SurfaceHandle,
    x: number,
    y: number,
    timeSec?: number,
  ) => Promise<number>
  readonly updateShaderGraph: (
    spec: PostFx.ShaderGraphSpec,
  ) => Promise<SceneFrame.ShaderUpdateOutcome>
  /** Zero-RTT synchronous hit-test against the ordered mirror; returns `'ambiguous'` when stale or complex. */
  readonly hitTestSync: (x: number, y: number, surface?: SurfaceHandle) => SyncHitTestResult
  /** Authoritative hit-test (uses the sync fast path when exact and falls back to a worker RPC otherwise). */
  readonly hitTest: (
    x: number,
    y: number,
    surface?: SurfaceHandle,
    timeSec?: number,
  ) => Promise<WorkerHitTestResult | undefined>
  /** Current worker atomic revision and main-thread mirror revision for hit snapshots. */
  readonly hitSnapshotRev: () => { readonly workerRev: number; readonly mirrorRev: number }
  readonly dispose: () => void
  readonly [Symbol.dispose]: () => void
}

/** Starts the engine on `options.worker` and returns the main-thread handle to it. */
export const connect: (options: RenderThreadOptions) => Promise<RenderThread> = connectImpl

/** Worker entry: call once from the module worker passed to `connect`. */
export const serve: () => void = serveImpl
