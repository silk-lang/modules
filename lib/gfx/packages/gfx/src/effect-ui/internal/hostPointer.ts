import type * as Camera from '../../core/Camera.ts'
import type * as Err from '../../core/Error.ts'
import type * as GfxEngine from '../../effect/GfxEngine.ts'
import type * as PostFx from '../../core/PostFx.ts'
import { type Fiber } from 'effect'
import type { FrameSourceService } from '../FrameSource.ts'
import {
  type GestureLookup,
  type NodeEventBinding,
  PointerGestureTracker,
  type PointerInputSample,
} from '../PointerGesture.ts'
import type { PointerEventData, PointerSourceService } from '../PointerSource.ts'
import * as SceneTree from '../SceneTree.ts'
import type { GlobalEventsService } from '../Silk3dSubscription.ts'
import type { CompiledScene, ManagedResourceState, TextSlotState } from './compile.ts'
import { compileSceneTree } from './compile.ts'
import { canonicalizeCompiledCamera } from './compiledScene.ts'
import { pickCandidatesAtNdc, type PickHit } from './raycast.ts'

export interface HostRuntimeDeps {
  readonly engine: GfxEngine.GfxEngineService
  readonly assetLoader: {
    readonly loadBytes: (url: string) => import('effect').Effect.Effect<Uint8Array, Err.GfxError>
  }
  readonly frameSource: FrameSourceService
  readonly pointerSource: PointerSourceService
  readonly globalEvents: GlobalEventsService
  readonly initialWidth: number
  readonly initialHeight: number
}

export interface DragAnchor {
  readonly ndcX: number
  readonly ndcY: number
  readonly clientX: number
  readonly clientY: number
}

export interface HostRuntimeState {
  activeRoot: SceneTree.Silk3dNode
  pausedSceneOverride: SceneTree.Silk3dNode | undefined
  readonly roots: Set<SceneTree.Silk3dNode>
  readonly bindings: WeakMap<SceneTree.Silk3dNode, NodeEventBinding>
  readonly textSlots: TextSlotState
  readonly managedResources: ManagedResourceState
  readonly gesture: PointerGestureTracker
  readonly shaderFibers: Set<Fiber.Fiber<void>>
  width: number
  height: number
  compiled: CompiledScene | undefined
  canonicalCamera: Camera.CanonicalCamera | undefined
  lastCamera: Camera.Camera | undefined
  lastAspect: number
  sceneDirty: boolean
  viewportChanged: boolean
  tickMicrotaskQueued: boolean
  nonTickFlushQueued: boolean
  pendingTickTimeSec: number
  lastTimeSec: number
  disposed: boolean
  lastPointerSample: PointerInputSample | undefined
  lastSubmittedShader: PostFx.ShaderGraphSpec | undefined
  dragAnchor: DragAnchor | undefined
}

export const isAttached = (state: HostRuntimeState, node: SceneTree.Silk3dNode): boolean => {
  let cur: SceneTree.Silk3dNode | undefined = node
  while (cur !== undefined) {
    if (cur.isContainerHost) return false
    if (state.roots.has(cur)) return true
    cur = cur.parent
  }
  return false
}

export const makeLookup = (state: HostRuntimeState): GestureLookup => ({
  getBinding: (n) => state.bindings.get(n),
  isAttached: (n) => isAttached(state, n),
  ancestorChain: (n) => SceneTree.ancestorChain(n, state.activeRoot),
})

const camerasEqual = (a: Camera.Camera | undefined, b: Camera.Camera): boolean =>
  a === b ||
  (a !== undefined &&
    a.fovYRad === b.fovYRad &&
    a.near === b.near &&
    a.far === b.far &&
    a.eye.x === b.eye.x &&
    a.eye.y === b.eye.y &&
    a.eye.z === b.eye.z &&
    a.target.x === b.target.x &&
    a.target.y === b.target.y &&
    a.target.z === b.target.z &&
    a.up.x === b.up.x &&
    a.up.y === b.up.y &&
    a.up.z === b.up.z)

export const refreshCanonicalCamera = (state: HostRuntimeState, compiled: CompiledScene): void => {
  const aspect = Math.max(0.001, state.width / Math.max(1, state.height))
  if (
    state.canonicalCamera !== undefined &&
    state.lastAspect === aspect &&
    camerasEqual(state.lastCamera, compiled.camera)
  ) {
    return
  }
  state.lastCamera = compiled.camera
  state.lastAspect = aspect
  state.canonicalCamera = canonicalizeCompiledCamera(compiled, state.width, state.height)
}

export const ensureCompiled = (state: HostRuntimeState, deps: HostRuntimeDeps): CompiledScene => {
  if (state.compiled === undefined || state.sceneDirty) {
    state.compiled = compileSceneTree(
      state.activeRoot,
      state.textSlots,
      deps.engine,
      state.bindings,
      state.managedResources,
    )
    refreshCanonicalCamera(state, state.compiled)
  } else if (state.viewportChanged || state.canonicalCamera === undefined) {
    refreshCanonicalCamera(state, state.compiled)
  }
  return state.compiled
}

export const pickPointer = (
  state: HostRuntimeState,
  deps: HostRuntimeDeps,
  ndcX: number,
  ndcY: number,
): PickHit | undefined => {
  const compiled = ensureCompiled(state, deps)
  if (compiled.pickables.length === 0 || state.canonicalCamera === undefined) return undefined
  return pickCandidatesAtNdc(compiled.pickables, state.canonicalCamera, ndcX, ndcY)
}

const updateDragAnchor = (
  state: HostRuntimeState,
  deps: HostRuntimeDeps,
  ev: PointerEventData,
): void => {
  if (ev.kind === 'down') {
    state.dragAnchor = {
      ndcX: ev.sample.ndcX,
      ndcY: ev.sample.ndcY,
      clientX: ev.sample.clientX,
      clientY: ev.sample.clientY,
    }
    return
  }
  if (ev.kind === 'up') {
    state.dragAnchor = undefined
    return
  }
  if (state.dragAnchor === undefined) return
  const prev = state.dragAnchor
  state.dragAnchor = {
    ndcX: ev.sample.ndcX,
    ndcY: ev.sample.ndcY,
    clientX: ev.sample.clientX,
    clientY: ev.sample.clientY,
  }
  deps.globalEvents.emit('canvasDrag', {
    deltaNdcX: ev.sample.ndcX - prev.ndcX,
    deltaNdcY: ev.sample.ndcY - prev.ndcY,
    deltaX: ev.sample.clientX - prev.clientX,
    deltaY: ev.sample.clientY - prev.clientY,
  })
}

export const handlePointerEvent = (
  state: HostRuntimeState,
  deps: HostRuntimeDeps,
  ev: PointerEventData,
): void => {
  if (state.disposed) return
  const lookup = makeLookup(state)
  if (ev.kind === 'leave') {
    state.lastPointerSample = undefined
    state.dragAnchor = undefined
    state.gesture.handleLeave(ev.sample, lookup)
    return
  }
  state.lastPointerSample = ev.sample
  updateDragAnchor(state, deps, ev)
  const hit = pickPointer(state, deps, ev.sample.ndcX, ev.sample.ndcY)
  if (ev.kind === 'down') state.gesture.handleDown(hit, ev.sample, lookup)
  else if (ev.kind === 'move') state.gesture.handleMove(hit, ev.sample, lookup)
  else state.gesture.handleUp(hit, ev.sample, lookup)
}
