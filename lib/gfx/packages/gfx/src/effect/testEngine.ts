import { type Context, Deferred, Effect, Layer } from 'effect'
import * as Err from '../core/Error.ts'
import type * as SceneFrame from '../core/SceneFrame.ts'
import type {
  GfxEngine,
  GfxEngineBaseOps,
  GfxEngineService,
  TestGfxEngine,
  TestGfxEngineOptions,
} from './GfxEngine.ts'
import {
  makeTestRenderOps,
  makeTestShaderOp,
  makeTestSurfaceAndMeshOps,
  makeTestTextOps,
  settlePending,
  type TestState,
} from './testEngineOps.ts'

const createTestState = (options: TestGfxEngineOptions): TestState => ({
  width: options.width ?? 1280,
  height: options.height ?? 720,
  disposed: false,
  deviceLostError: undefined,
  deviceLostDeferred: Deferred.makeUnsafe<Err.DeviceLost>(),
  fontLoaded: options.initialFontLoaded ?? false,
  holdShaderMode: options.holdShaders ?? false,
  frameSnapshots: [],
  packetSnapshots: [],
  fontSnapshots: [],
  textSlotMap: new Map(),
  resizeLog: [],
  shaderLog: [],
  activeShaderSpec: undefined,
  nextCompileId: 1,
  nextSurfaceSlot: 1,
  nextMeshSlot: 1,
  surfaceMap: new Map(),
  customMeshMap: new Map(),
  surfaceEdges: new Map(),
  svgAssets: new Map(),
  overlayList: [],
  worldPlaneList: [],
  sparseDrawList: [],
  mode2RootSurface: undefined,
  mode2CanvasId: undefined,
  pendingWaiters: new Map(),
  nextRenderFault: undefined,
  nextShaderFault: undefined,
})

const triggerLost = (state: TestState, reason: string, detail?: string): void => {
  if (state.disposed || state.deviceLostError !== undefined) return
  const err = new Err.DeviceLost({ reason, ...(detail === undefined ? {} : { detail }) })
  state.deviceLostError = err
  const wrapped = Err.gfxError(err)
  for (const [id, entry] of state.pendingWaiters.entries()) {
    const logEntry = state.shaderLog.find((l) => l.id === id)
    if (logEntry !== undefined) logEntry.state = 'failed'
    Deferred.doneUnsafe(entry.waiter, Effect.fail(wrapped))
  }
  state.pendingWaiters.clear()
  Deferred.doneUnsafe(state.deviceLostDeferred, Effect.succeed(err))
}

const readStats = (state: TestState): SceneFrame.EngineStats => ({
  width: state.width,
  height: state.height,
  frameCount: state.frameSnapshots.length,
  activeTextSlots: state.textSlotMap.size,
  disposed: state.disposed,
  deviceLost: state.deviceLostError !== undefined,
})

const buildScopedTestLayer = (
  serviceKey: Context.Service<GfxEngine, GfxEngineService>,
  attachScoped: (base: GfxEngineBaseOps) => GfxEngineService,
  state: TestState,
): Layer.Layer<GfxEngine> => {
  const service: GfxEngineService = attachScoped({
    ...makeTestRenderOps(state),
    ...makeTestTextOps(state),
    ...makeTestSurfaceAndMeshOps(state),
    updateShaderGraph: makeTestShaderOp(state),
    awaitDeviceLost: Deferred.await(state.deviceLostDeferred),
    stats: Effect.sync(() => readStats(state)),
  })
  return Layer.effect(
    serviceKey,
    Effect.acquireRelease(Effect.succeed(service), () =>
      Effect.sync(() => {
        state.disposed = true
        for (const entry of state.pendingWaiters.values()) {
          Deferred.doneUnsafe(entry.waiter, Effect.interrupt)
        }
        state.pendingWaiters.clear()
      }),
    ),
  )
}

export const createTestEngineImpl = (
  serviceKey: Context.Service<GfxEngine, GfxEngineService>,
  attachScoped: (base: GfxEngineBaseOps) => GfxEngineService,
  options: TestGfxEngineOptions = {},
): TestGfxEngine => {
  const state = createTestState(options)
  return {
    layer: buildScopedTestLayer(serviceKey, attachScoped, state),
    frames: () => state.frameSnapshots,
    packets: () => state.packetSnapshots,
    textSlots: () => new Map(state.textSlotMap),
    loadedFonts: () => state.fontSnapshots,
    shaderHistory: () => state.shaderLog,
    activeShader: () => state.activeShaderSpec,
    resizeHistory: () => state.resizeLog,
    surfaces: () => new Map(state.surfaceMap),
    customMeshes: () => new Map(state.customMeshMap),
    overlay: () => state.overlayList.slice(),
    worldPlanes: () => state.worldPlaneList.slice(),
    sparseDraws: () => state.sparseDrawList.slice(),
    mode2Binding: () => ({
      root: state.mode2RootSurface,
      canvasSurfaceId: state.mode2CanvasId,
    }),
    setMockUiHitSnapshot: (surface, entries) => {
      const rec = state.surfaceMap.get(surface.slot)
      if (rec !== undefined && rec.handle.generation === surface.generation) {
        rec.hitSnapshot = entries.slice()
      }
    },
    failNextRender: (error) => {
      state.nextRenderFault = error
    },
    failNextShader: (error, holdPending = false) => {
      state.nextShaderFault = { error, hold: holdPending }
    },
    holdShaders: (hold) => {
      state.holdShaderMode = hold
    },
    completePendingShader: (compileId) => {
      settlePending(state, { ok: true }, compileId)
    },
    failPendingShader: (error, compileId) => {
      settlePending(state, { ok: false, error }, compileId)
    },
    triggerDeviceLost: (reason, detail) => {
      triggerLost(state, reason, detail)
    },
    stats: () => readStats(state),
  }
}
