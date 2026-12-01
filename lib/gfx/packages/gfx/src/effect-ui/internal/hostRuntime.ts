import type { Renderer } from '@effect/ui'
import type * as Camera from '../../core/Camera.ts'
import type * as Err from '../../core/Error.ts'
import { Effect, Fiber } from 'effect'
import { PointerGestureTracker } from '../PointerGesture.ts'
import * as SceneTree from '../SceneTree.ts'
import {
  compileSceneTree,
  createManagedResourceState,
  createTextSlotState,
  disposeManagedResources,
} from './compile.ts'
import {
  canonicalizeCompiledCamera,
  drawCompiled,
  holdsInstances,
  toSceneView,
} from './compiledScene.ts'
import {
  handlePointerEvent,
  type HostRuntimeDeps,
  type HostRuntimeState,
  makeLookup,
  pickPointer,
  refreshCanonicalCamera,
} from './hostPointer.ts'
import { paintSnapshotFrame, resumeLiveFrames, syncShaderGraphIfChanged } from './hostSnapshot.ts'

export type { HostRuntimeDeps } from './hostPointer.ts'

const flushFrame = (state: HostRuntimeState, deps: HostRuntimeDeps, timeSec: number): void => {
  if (state.disposed) return
  if (state.pausedSceneOverride !== undefined) {
    state.lastTimeSec = timeSec
    return
  }
  const dirty = state.sceneDirty
  const vpChanged = state.viewportChanged
  state.sceneDirty = false
  state.viewportChanged = false
  state.lastTimeSec = timeSec

  let compiled = state.compiled
  if (dirty || compiled === undefined || !holdsInstances(deps.engine, compiled)) {
    compiled = compileSceneTree(
      state.activeRoot,
      state.textSlots,
      deps.engine,
      state.bindings,
      state.managedResources,
    )
    state.compiled = compiled
    refreshCanonicalCamera(state, compiled)
    syncShaderGraphIfChanged(state, deps, compiled)
  } else if (vpChanged) {
    refreshCanonicalCamera(state, compiled)
  }

  if (state.lastPointerSample !== undefined) {
    const sample = state.lastPointerSample
    const hit = pickPointer(state, deps, sample.ndcX, sample.ndcY)
    state.gesture.reconcileHover(hit?.ancestors ?? [], hit, sample, makeLookup(state))
  }

  drawCompiled(
    deps.engine,
    compiled,
    toSceneView(compiled, timeSec, state.width, state.height, state.canonicalCamera),
  )
}

const scheduleNonTickFlush = (state: HostRuntimeState, deps: HostRuntimeDeps): void => {
  if (state.disposed || state.nonTickFlushQueued || state.tickMicrotaskQueued) return
  state.nonTickFlushQueued = true
  queueMicrotask(() => {
    state.nonTickFlushQueued = false
    if (state.tickMicrotaskQueued || state.disposed) return
    flushFrame(state, deps, state.lastTimeSec)
  })
}

export interface HostRuntimeHandle {
  readonly rootContainer: SceneTree.Silk3dNode
  readonly rendererHost: Renderer.Host<SceneTree.Silk3dNode>
  readonly resizeViewport: (width: number, height: number) => Effect.Effect<void, Err.GfxError>
  readonly loadFontBytes: (bytes: Uint8Array) => Effect.Effect<void, Err.GfxError>
  readonly loadFontUrl: (url: string) => Effect.Effect<void, Err.GfxError>
  readonly requestRender: () => void
  readonly viewport: () => { readonly width: number; readonly height: number }
  readonly paintSnapshot: (snapshotRoot: SceneTree.Silk3dNode, timeSec?: number) => void
  readonly resumeLive: () => void
  readonly inspectionState: () => {
    readonly root: SceneTree.Silk3dNode
    readonly canonicalCamera: Camera.CanonicalCamera | undefined
    readonly textNodeSlots: ReadonlyMap<SceneTree.Silk3dNode, number>
    readonly textMetricsBySlot: ReadonlyMap<
      number,
      import('../../core/SceneFrame.ts').TextMeshMetrics
    >
    readonly managedMeshes: ReadonlyMap<
      SceneTree.Silk3dNode,
      import('./managedResources.ts').ManagedMeshEntry
    >
  }
  readonly disposeEffect: Effect.Effect<void>
}

const buildRendererHost = (
  state: HostRuntimeState,
  deps: HostRuntimeDeps,
): Renderer.Host<SceneTree.Silk3dNode> => ({
  elements: ['silk3d'],
  controlled: new Set(),
  runsMounts: true,
  createElement: (tag) => SceneTree.createNode(tag),
  createText: (text) => SceneTree.createTextNode(text),
  setText: (node, text) => {
    node.textContent = text
  },
  setAttr: (node, attrName, value) => {
    if (value === undefined) delete node.attrs[attrName]
    else node.attrs[attrName] = value
  },
  setProp: (node, propName, value) => {
    node.props[propName] = value
  },
  insertBefore: (parent, node, ref) => {
    if (SceneTree.isRootCandidate(parent)) {
      state.activeRoot = parent
      state.roots.add(parent)
    }
    SceneTree.insertBefore(parent, node, ref)
  },
  remove: (node) => {
    SceneTree.removeNode(node)
  },
  parentOf: (node) => node.parent,
  nextOf: (node) => SceneTree.nextSiblingOf(node),
  createContainer: () => SceneTree.createContainer(),
  setEvents: (node, handlers, dispatch, options) => {
    state.bindings.set(node, { handlers, dispatch, options })
    state.sceneDirty = true
  },
  commit: () => {
    state.sceneDirty = true
    if (!state.tickMicrotaskQueued) scheduleNonTickFlush(state, deps)
  },
})

const initialHostState = (width: number, height: number): HostRuntimeState => {
  const defaultRoot = SceneTree.createRootContainer()
  return {
    activeRoot: defaultRoot,
    pausedSceneOverride: undefined,
    roots: new Set([defaultRoot]),
    bindings: new WeakMap(),
    textSlots: createTextSlotState(),
    managedResources: createManagedResourceState(),
    gesture: new PointerGestureTracker(),
    shaderFibers: new Set(),
    width: Math.max(1, width),
    height: Math.max(1, height),
    compiled: undefined,
    canonicalCamera: undefined,
    lastCamera: undefined,
    lastAspect: 0,
    sceneDirty: true,
    viewportChanged: false,
    tickMicrotaskQueued: false,
    nonTickFlushQueued: false,
    pendingTickTimeSec: 0,
    lastTimeSec: 0,
    disposed: false,
    lastPointerSample: undefined,
    lastSubmittedShader: undefined,
    dragAnchor: undefined,
  }
}

const subscribeRuntimeSources = (state: HostRuntimeState, deps: HostRuntimeDeps) => {
  const offFrame = deps.frameSource.subscribe((tick) => {
    if (state.disposed) return
    state.pendingTickTimeSec = tick.timeSec
    state.tickMicrotaskQueued = true
    deps.globalEvents.emit('frame', tick)
    queueMicrotask(() => {
      state.tickMicrotaskQueued = false
      flushFrame(state, deps, state.pendingTickTimeSec)
    })
  })
  const offPointer = deps.pointerSource.onPointer((ev) => {
    handlePointerEvent(state, deps, ev)
  })
  const offWheel = deps.pointerSource.onWheel((ev) => {
    if (!state.disposed) deps.globalEvents.emit('wheel', ev)
  })
  const lostFiber = Effect.runFork(
    deps.engine.awaitDeviceLost.pipe(
      Effect.tap((err) =>
        Effect.sync(() => {
          if (!state.disposed) deps.globalEvents.emit('deviceLost', err)
        }),
      ),
      Effect.ignore,
    ),
  )
  return { offFrame, offPointer, offWheel, lostFiber }
}

const makeDisposeEffect = (
  state: HostRuntimeState,
  subs: ReturnType<typeof subscribeRuntimeSources>,
  engine: HostRuntimeDeps['engine'],
): Effect.Effect<void> =>
  Effect.gen(function* () {
    state.disposed = true
    subs.offFrame()
    subs.offPointer()
    subs.offWheel()
    yield* Fiber.interrupt(subs.lostFiber)
    yield* Effect.forEach(Array.from(state.shaderFibers), Fiber.interrupt)
    state.shaderFibers.clear()
    disposeManagedResources(state.managedResources, engine)
  })

const makeFontOps = (state: HostRuntimeState, deps: HostRuntimeDeps) => ({
  loadFontBytes: Effect.fnUntraced(function* (bytes: Uint8Array) {
    yield* deps.engine.loadFont(bytes)
    state.textSlots.fontGeneration++
    state.sceneDirty = true
    scheduleNonTickFlush(state, deps)
  }),
  loadFontUrl: Effect.fnUntraced(function* (url: string) {
    const bytes = yield* deps.assetLoader.loadBytes(url)
    yield* deps.engine.loadFont(bytes)
    state.textSlots.fontGeneration++
    state.sceneDirty = true
    scheduleNonTickFlush(state, deps)
  }),
})

export const createHostRuntime = (deps: HostRuntimeDeps): HostRuntimeHandle => {
  const state = initialHostState(deps.initialWidth, deps.initialHeight)
  const subs = subscribeRuntimeSources(state, deps)
  return {
    rootContainer: state.activeRoot,
    rendererHost: buildRendererHost(state, deps),
    resizeViewport: Effect.fnUntraced(function* (w: number, h: number) {
      yield* deps.engine.resize(w, h)
      state.width = Math.max(1, Math.floor(w))
      state.height = Math.max(1, Math.floor(h))
      state.viewportChanged = true
      deps.globalEvents.emit('resize', { width: state.width, height: state.height })
      scheduleNonTickFlush(state, deps)
    }),
    ...makeFontOps(state, deps),
    requestRender: () => {
      deps.frameSource.requestNext()
      scheduleNonTickFlush(state, deps)
    },
    viewport: () => ({ width: state.width, height: state.height }),
    paintSnapshot: (snapshotRoot, timeSec) => {
      paintSnapshotFrame(state, deps, snapshotRoot, timeSec)
    },
    resumeLive: () => {
      resumeLiveFrames(state, deps, scheduleNonTickFlush)
    },
    inspectionState: () => ({
      root: state.activeRoot,
      canonicalCamera:
        state.canonicalCamera ??
        (state.compiled === undefined
          ? undefined
          : canonicalizeCompiledCamera(state.compiled, state.width, state.height)),
      textNodeSlots: state.textSlots.nodeToSlot,
      textMetricsBySlot: state.textSlots.metricsBySlot,
      managedMeshes: state.managedResources.meshes,
    }),
    disposeEffect: makeDisposeEffect(state, subs, deps.engine),
  }
}
