import type * as Err from '../../core/Error.ts'
import type * as PostFx from '../../core/PostFx.ts'
import { Cause, Effect } from 'effect'
import type * as SceneTree from '../SceneTree.ts'
import { type CompiledScene, compileSceneTree } from './compile.ts'
import {
  canonicalizeCompiledCamera,
  drawCompiled,
  isShaderSpecEqual,
  toSceneView,
} from './compiledScene.ts'
import type { HostRuntimeDeps, HostRuntimeState } from './hostPointer.ts'

const extractGfxError = (cause: Cause.Cause<Err.GfxError>): Err.GfxError | undefined => {
  const reason = cause.reasons[0]
  return reason?._tag === 'Fail' ? reason.error : undefined
}

const forkShaderUpdate = (
  state: HostRuntimeState,
  deps: HostRuntimeDeps,
  spec: PostFx.ShaderGraphSpec,
): void => {
  const fiber = Effect.runFork(
    deps.engine.updateShaderGraph(spec).pipe(
      Effect.matchCause({
        onSuccess: (outcome) => {
          if (!state.disposed) deps.globalEvents.emit('shaderStatus', { status: outcome })
        },
        onFailure: (cause) => {
          if (state.disposed || Cause.hasInterruptsOnly(cause)) return
          const error = extractGfxError(cause)
          deps.globalEvents.emit('shaderStatus', {
            status: 'failed',
            ...(error === undefined ? {} : { error }),
          })
        },
      }),
    ),
  )
  state.shaderFibers.add(fiber)
  fiber.addObserver(() => {
    state.shaderFibers.delete(fiber)
  })
}

export const syncShaderGraphIfChanged = (
  state: HostRuntimeState,
  deps: HostRuntimeDeps,
  compiled: CompiledScene,
): void => {
  if (compiled.shaderGraph === undefined) return
  if (isShaderSpecEqual(compiled.shaderGraph, state.lastSubmittedShader)) return
  state.lastSubmittedShader = compiled.shaderGraph
  forkShaderUpdate(state, deps, compiled.shaderGraph)
}

export const paintSnapshotFrame = (
  state: HostRuntimeState,
  deps: HostRuntimeDeps,
  snapshotRoot: SceneTree.Silk3dNode,
  timeSec?: number,
): void => {
  if (state.disposed) return
  state.pausedSceneOverride = snapshotRoot
  const compiled = compileSceneTree(
    snapshotRoot,
    state.textSlots,
    deps.engine,
    state.bindings,
    state.managedResources,
  )
  const canonicalCamera = canonicalizeCompiledCamera(compiled, state.width, state.height)
  syncShaderGraphIfChanged(state, deps, compiled)
  drawCompiled(
    deps.engine,
    compiled,
    toSceneView(compiled, timeSec ?? state.lastTimeSec, state.width, state.height, canonicalCamera),
  )
}

export const resumeLiveFrames = (
  state: HostRuntimeState,
  deps: HostRuntimeDeps,
  scheduleNonTickFlush: (s: HostRuntimeState, d: HostRuntimeDeps) => void,
): void => {
  if (state.disposed) return
  state.pausedSceneOverride = undefined
  state.sceneDirty = true
  scheduleNonTickFlush(state, deps)
}
