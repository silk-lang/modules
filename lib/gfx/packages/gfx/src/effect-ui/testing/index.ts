import { type Component, Renderer } from '@effect/ui'
import * as AssetLoader from '../../effect/AssetLoader.ts'
import type * as Err from '../../core/Error.ts'
import * as GfxEngine from '../../effect/GfxEngine.ts'
import type * as SceneFrame from '../../core/SceneFrame.ts'
import { Context, Effect, Layer, Scope } from 'effect'
import * as FrameSource from '../FrameSource.ts'
import type { PointerInputSample } from '../PointerGesture.ts'
import * as PointerSource from '../PointerSource.ts'
import * as SceneTree from '../SceneTree.ts'
import * as Silk3d from '../Silk3d.ts'
import * as Silk3dHost from '../Silk3dHost.ts'
import * as Silk3dSubscription from '../Silk3dSubscription.ts'
import { projectNodeCenterNdc } from '../internal/raycast.ts'

export interface MountTestOptions<Events> {
  readonly assets?: Readonly<Record<string, Uint8Array>> | undefined
  readonly width?: number | undefined
  readonly height?: number | undefined
  readonly holdShaders?: boolean | undefined
  readonly initialFontLoaded?: boolean | undefined
  readonly onEmit?: ((event: Events) => void) | undefined
}

export interface Silk3dHarness<Model, Msg, Props> {
  readonly root: Renderer.Root<Model, Msg, Props>
  readonly engine: GfxEngine.TestGfxEngine
  readonly frameDriver: FrameSource.ManualFrameDriver
  readonly pointerDriver: PointerSource.ManualPointerDriver
  readonly clickNode: (id: string) => void
  readonly hoverNode: (id: string) => void
  readonly clickNdc: (ndcX: number, ndcY: number) => void
  readonly hoverNdc: (ndcX: number, ndcY: number) => void
  readonly leavePointer: () => void
  readonly pointerDragNdc: (
    from: readonly [number, number],
    to: readonly [number, number],
    steps?: number,
  ) => void
  readonly tickWithoutDrain: (dtMs?: number) => void
  readonly drainMicrotasks: Effect.Effect<void>
  readonly tickFrame: (dtMs?: number) => Effect.Effect<void>
  readonly resize: (width: number, height: number) => void
  readonly loadFontBytes: (bytes: Uint8Array) => Effect.Effect<void, Err.GfxError>
  readonly emitDeviceLost: (reason: string, detail?: string) => void
  readonly completePendingShader: (compileId?: number) => void
  readonly failPendingShader: (error: Err.GfxError, compileId?: number) => void
  readonly paintSnapshot: (snapshotRoot: SceneTree.Silk3dNode, timeSec?: number) => void
  readonly resumeLive: () => void
  readonly frames: () => ReadonlyArray<SceneFrame.SceneFrame>
  readonly lastFrame: () => SceneFrame.SceneFrame | undefined
}

const makeSample = (
  ndcX: number,
  ndcY: number,
  width: number,
  height: number,
  buttons: number,
): PointerInputSample => ({
  ndcX,
  ndcY,
  clientX: (ndcX + 1) * 0.5 * width,
  clientY: (1 - ndcY) * 0.5 * height,
  button: 0,
  buttons,
  shiftKey: false,
  ctrlKey: false,
  altKey: false,
  metaKey: false,
})

const settleMicrotask = (): void => {}

const drainMicrotasks: Effect.Effect<void> = Effect.promise(() => {
  let p = Promise.resolve()
  for (let i = 0; i < 8; i++) p = p.then(settleMicrotask)
  return p
})

const computeNodeNdc = (
  debug: Silk3dHost.Silk3dHostInternal,
  id: string,
): { readonly ndcX: number; readonly ndcY: number } => {
  const state = debug.runtime.inspectionState()
  const node = SceneTree.findNodeById(state.root, id)
  if (node === undefined) throw new Error(`Silk3dTest: node with id "${id}" not found`)
  if (state.canonicalCamera === undefined) {
    throw new Error(`Silk3dTest: scene camera not initialized before picking "${id}"`)
  }
  const proj = projectNodeCenterNdc(
    state.root,
    node,
    state.canonicalCamera.viewProj,
    state.textNodeSlots,
    state.textMetricsBySlot,
    state.managedMeshes,
  )
  if (proj === undefined) throw new Error(`Silk3dTest: failed to project node "${id}" to NDC`)
  return proj
}

const buildPointerActions = (
  debug: Silk3dHost.Silk3dHostInternal,
  pointerDriver: PointerSource.ManualPointerDriver,
) => {
  const sampleAt = (ndcX: number, ndcY: number, buttons: number): PointerInputSample => {
    const vp = debug.runtime.viewport()
    return makeSample(ndcX, ndcY, vp.width, vp.height, buttons)
  }
  const clickNdc = (ndcX: number, ndcY: number): void => {
    pointerDriver.emitPointer({ kind: 'down', sample: sampleAt(ndcX, ndcY, 1) })
    pointerDriver.emitPointer({ kind: 'up', sample: sampleAt(ndcX, ndcY, 0) })
  }
  const hoverNdc = (ndcX: number, ndcY: number): void => {
    pointerDriver.emitPointer({ kind: 'move', sample: sampleAt(ndcX, ndcY, 0) })
  }
  return {
    clickNdc,
    hoverNdc,
    clickNode: (id: string) => {
      const p = computeNodeNdc(debug, id)
      clickNdc(p.ndcX, p.ndcY)
    },
    hoverNode: (id: string) => {
      const p = computeNodeNdc(debug, id)
      hoverNdc(p.ndcX, p.ndcY)
    },
    leavePointer: () => {
      pointerDriver.emitPointer({ kind: 'leave', sample: sampleAt(0, 0, 0) })
    },
    pointerDragNdc: (from: readonly [number, number], to: readonly [number, number], steps = 4) => {
      pointerDriver.emitPointer({ kind: 'down', sample: sampleAt(from[0], from[1], 1) })
      for (let i = 1; i <= steps; i++) {
        const t = i / steps
        const sample = sampleAt(from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t, 1)
        pointerDriver.emitPointer({ kind: 'move', sample })
      }
      pointerDriver.emitPointer({ kind: 'up', sample: sampleAt(to[0], to[1], 0) })
    },
  }
}

const syncResize =
  (host: Silk3d.Silk3dHostService) =>
  (width: number, height: number): void => {
    Effect.runSync(host.resizeViewport(width, height))
  }

const assembleHarness = <Model, Msg, Props>(
  root: Renderer.Root<Model, Msg, Props>,
  host: Silk3d.Silk3dHostService,
  debug: Silk3dHost.Silk3dHostInternal,
  engine: GfxEngine.TestGfxEngine,
  frameDriver: FrameSource.ManualFrameDriver,
  pointerDriver: PointerSource.ManualPointerDriver,
): Silk3dHarness<Model, Msg, Props> => ({
  root,
  engine,
  frameDriver,
  pointerDriver,
  ...buildPointerActions(debug, pointerDriver),
  tickWithoutDrain: (dtMs) => {
    frameDriver.emitTick(dtMs)
  },
  drainMicrotasks,
  tickFrame: (dtMs) =>
    Effect.gen(function* () {
      frameDriver.emitTick(dtMs)
      yield* drainMicrotasks
    }),
  resize: syncResize(host),
  loadFontBytes: host.loadFontBytes,
  emitDeviceLost: (reason, detail) => {
    engine.triggerDeviceLost(reason, detail)
  },
  completePendingShader: engine.completePendingShader,
  failPendingShader: engine.failPendingShader,
  paintSnapshot: debug.runtime.paintSnapshot,
  resumeLive: debug.runtime.resumeLive,
  frames: engine.frames,
  lastFrame: () => engine.frames().at(-1),
})

export const mount = <Name extends string, Props, Model, Msg, Events>(
  component: Component.Members<Name, Props, Model, Msg, Events, never, Silk3d.Elements, any>,
  props: Props,
  options: MountTestOptions<Events> = {},
): Effect.Effect<Silk3dHarness<Model, Msg, Props>, never, Scope.Scope> =>
  Effect.gen(function* () {
    const scope = yield* Scope.Scope
    const testEng = GfxEngine.layerTest({
      width: options.width,
      height: options.height,
      holdShaders: options.holdShaders,
      initialFontLoaded: options.initialFontLoaded,
    })
    const manualFrame = FrameSource.layerManual()
    const manualPtr = PointerSource.layerManual()
    const fullLayer = Silk3dHost.layerFromEngine.pipe(
      Layer.provideMerge(
        Layer.mergeAll(
          testEng.layer,
          AssetLoader.layerMemory(options.assets ?? {}),
          manualFrame.layer,
          manualPtr.layer,
        ),
      ),
    )

    const ctx = yield* Layer.buildWithScope(fullLayer, scope)
    const host = Context.get(ctx, Silk3d.Host)
    const debug = Context.get(ctx, Silk3dHost.Silk3dHostDebug)
    const renderer = Context.get(ctx, Renderer.Renderer)
    const globalEvents = Context.get(ctx, Silk3dSubscription.GlobalEvents)

    const root = yield* Renderer.mount(
      component,
      props,
      debug.rootContainer,
      options.onEmit === undefined ? undefined : { onEmit: options.onEmit },
    ).pipe(
      Effect.provideService(Silk3d.Host, host),
      Effect.provideService(Renderer.Renderer, renderer),
      Effect.provideService(Silk3dSubscription.GlobalEvents, globalEvents),
    )

    yield* drainMicrotasks

    return assembleHarness(root, host, debug, testEng.engine, manualFrame.driver, manualPtr.driver)
  })
