import { Deferred, Effect } from 'effect'
import * as Err from '../core/Error.ts'
import * as FramePacket from '../core/FramePacket.ts'
import type * as Mat4 from '../core/Mat4.ts'
import * as PostFx from '../core/PostFx.ts'
import type * as SceneFrame from '../core/SceneFrame.ts'
import type { GfxEngineService, TestShaderHistoryEntry, TestTextRecord } from './GfxEngine.ts'
import { makeTestInstanceTable } from './testInstanceTable.ts'

const cloneMat4 = (m: Mat4.Mat4): Mat4.Mat4 => [
  m[0],
  m[1],
  m[2],
  m[3],
  m[4],
  m[5],
  m[6],
  m[7],
  m[8],
  m[9],
  m[10],
  m[11],
  m[12],
  m[13],
  m[14],
  m[15],
]

const cloneFrame = (frame: SceneFrame.SceneFrame): SceneFrame.SceneFrame => {
  const prismOrb = frame.prismOrb ?? PostFx.defaultPrismOrb
  return {
    ...frame,
    mood: frame.mood ?? 'cyber',
    camera: {
      eye: { ...frame.camera.eye },
      target: { ...frame.camera.target },
      up: { ...frame.camera.up },
      fovYRad: frame.camera.fovYRad,
      near: frame.camera.near,
      far: frame.camera.far,
    },
    sun: {
      ...frame.sun,
      directionToLight: { ...frame.sun.directionToLight },
      color: { ...frame.sun.color },
    },
    postfx: { ...frame.postfx },
    prismOrb: { ...prismOrb, modelMat4: cloneMat4(prismOrb.modelMat4) },
    meshes: frame.meshes.map((m) => ({
      ...m,
      modelMat4: cloneMat4(m.modelMat4),
      material: {
        ...m.material,
        baseColor: { ...m.material.baseColor },
        emissive: { ...m.material.emissive },
        sheenColor: { ...m.material.sheenColor },
        attenuationColor: { ...m.material.attenuationColor },
      },
    })),
    lights: frame.lights.map((l) => ({ ...l, position: { ...l.position }, color: { ...l.color } })),
  }
}

export interface TestState {
  width: number
  height: number
  disposed: boolean
  deviceLostError: Err.DeviceLost | undefined
  readonly deviceLostDeferred: Deferred.Deferred<Err.DeviceLost>
  fontLoaded: boolean
  holdShaderMode: boolean
  readonly frameSnapshots: Array<SceneFrame.SceneFrame>
  readonly packetSnapshots: Array<Uint8Array>
  readonly fontSnapshots: Array<Uint8Array>
  readonly textSlotMap: Map<number, TestTextRecord>
  readonly resizeLog: Array<{ readonly width: number; readonly height: number }>
  readonly shaderLog: Array<{
    readonly id: number
    readonly spec: PostFx.ShaderGraphSpec
    state: TestShaderHistoryEntry['state']
  }>
  activeShaderSpec: PostFx.ShaderGraphSpec | undefined
  nextCompileId: number
  readonly pendingWaiters: Map<
    number,
    {
      readonly spec: PostFx.ShaderGraphSpec
      readonly waiter: Deferred.Deferred<SceneFrame.ShaderUpdateOutcome, Err.GfxError>
    }
  >
  nextRenderFault: Err.GfxError | undefined
  nextShaderFault: { readonly error: Err.GfxError; readonly hold: boolean } | undefined
}

const ensureAlive = (state: TestState, op: string): Err.GfxError | undefined => {
  if (state.disposed) return Err.gfxError(new Err.Disposed({ operation: op }))
  if (state.deviceLostError !== undefined) return Err.gfxError(state.deviceLostError)
  return undefined
}

const requireAlive = (state: TestState, op: string): Effect.Effect<void, Err.GfxError> => {
  const dead = ensureAlive(state, op)
  return dead === undefined ? Effect.void : Effect.fail(dead)
}

export const settlePending = (
  state: TestState,
  outcome: { readonly ok: true } | { readonly ok: false; readonly error: Err.GfxError },
  compileId?: number,
): void => {
  const targetId = compileId ?? Array.from(state.pendingWaiters.keys()).at(-1)
  if (targetId === undefined) return
  const entry = state.pendingWaiters.get(targetId)
  if (entry === undefined) return
  state.pendingWaiters.delete(targetId)
  const logEntry = state.shaderLog.find((l) => l.id === targetId)
  if (outcome.ok) {
    state.activeShaderSpec = entry.spec
    if (logEntry !== undefined) logEntry.state = 'applied'
    Deferred.doneUnsafe(entry.waiter, Effect.succeed('applied'))
  } else {
    if (logEntry !== undefined) logEntry.state = 'failed'
    Deferred.doneUnsafe(entry.waiter, Effect.fail(outcome.error))
  }
}

const checkActiveTextSlots = (
  state: TestState,
  frame: SceneFrame.SceneFrame,
): Effect.Effect<void, Err.GfxError> => {
  for (const m of frame.meshes) {
    if (
      m.geometry === 'text3d' &&
      (m.textSlot === undefined || !state.textSlotMap.has(m.textSlot))
    ) {
      return Effect.fail(
        Err.gfxError(
          new Err.InvalidScenePacket({
            detail: `text3d slot ${m.textSlot ?? 'undefined'} is not active`,
          }),
        ),
      )
    }
  }
  return Effect.void
}

const takeRenderFault = (state: TestState): Effect.Effect<void, Err.GfxError> => {
  if (state.nextRenderFault === undefined) return Effect.void
  const fault = state.nextRenderFault
  state.nextRenderFault = undefined
  return Effect.fail(fault)
}

const makeRenderFrameOp = (state: TestState): GfxEngineService['renderFrame'] =>
  Effect.fnUntraced(function* (frame: SceneFrame.SceneFrame) {
    yield* requireAlive(state, 'renderFrame')
    yield* takeRenderFault(state)
    yield* checkActiveTextSlots(state, frame)
    const encoded = FramePacket.encode(frame)
    if (encoded instanceof Err.GfxError) return yield* Effect.fail(encoded)
    state.packetSnapshots.push(encoded)
    state.frameSnapshots.push(cloneFrame(frame))
  })

const makeResizeOp =
  (state: TestState): GfxEngineService['resize'] =>
  (newW, newH) =>
    Effect.suspend(() => {
      const dead = ensureAlive(state, 'resize')
      if (dead !== undefined) return Effect.fail(dead)
      const w = Math.floor(newW)
      const h = Math.floor(newH)
      if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) {
        return Effect.fail(
          Err.gfxError(new Err.InvalidScenePacket({ detail: `Invalid resize ${newW}x${newH}` })),
        )
      }
      state.width = w
      state.height = h
      state.resizeLog.push({ width: w, height: h })
      return Effect.void
    })

const makeLoadFontOp =
  (state: TestState): GfxEngineService['loadFont'] =>
  (bytes) =>
    Effect.suspend(() => {
      const dead = ensureAlive(state, 'loadFont')
      if (dead !== undefined) return Effect.fail(dead)
      if (bytes.byteLength < 12) {
        return Effect.fail(Err.gfxError(new Err.FontInvalid({ detail: 'Invalid TTF header' })))
      }
      state.fontLoaded = true
      const copy = new Uint8Array(bytes.byteLength)
      copy.set(bytes)
      state.fontSnapshots.push(copy)
      return Effect.void
    })

export const makeTestRenderOps = (state: TestState) => ({
  instances: makeTestInstanceTable(state),
  renderFrame: makeRenderFrameOp(state),
  resize: makeResizeOp(state),
  loadFont: makeLoadFontOp(state),
})

const makeSetTextOp = (state: TestState): GfxEngineService['setText'] =>
  Effect.fnUntraced(function* (slot: number, text: string, opts: SceneFrame.TextExtrudeOptions) {
    yield* requireAlive(state, 'setText')
    if (!state.fontLoaded) return yield* Effect.fail(Err.gfxError(new Err.FontNotLoaded({ slot })))
    if (!Number.isInteger(slot) || slot < 0 || slot >= FramePacket.MAX_TEXT_SLOTS) {
      return yield* Effect.fail(
        Err.gfxError(
          new Err.InvalidScenePacket({ detail: `text slot ${slot} out of range 0..7` }),
        ),
      )
    }
    if (text.length === 0 || opts.depth <= 0 || opts.bevel < 0) {
      return yield* Effect.fail(Err.gfxError(new Err.FontExtrudeFailed({ slot, text })))
    }
    const halfW = Math.max(0.25, text.length * 0.24)
    const halfD = opts.depth * 0.5 + opts.bevel
    const metrics: SceneFrame.TextMeshMetrics = {
      triangleCount: text.length * 64,
      minX: -halfW,
      minY: -0.48,
      minZ: -halfD,
      maxX: halfW,
      maxY: 0.48,
      maxZ: halfD,
    }
    state.textSlotMap.set(slot, { text, options: opts, metrics })
    return metrics
  })

const makeClearTextOp =
  (state: TestState): GfxEngineService['clearText'] =>
  (slot) =>
    Effect.suspend(() => {
      const dead = ensureAlive(state, 'clearText')
      if (dead !== undefined) return Effect.fail(dead)
      if (!Number.isInteger(slot) || slot < 0 || slot >= FramePacket.MAX_TEXT_SLOTS) {
        return Effect.fail(
          Err.gfxError(
            new Err.InvalidScenePacket({ detail: `text slot ${slot} out of range 0..7` }),
          ),
        )
      }
      state.textSlotMap.delete(slot)
      return Effect.void
    })

export const makeTestTextOps = (state: TestState) => ({
  setText: makeSetTextOp(state),
  clearText: makeClearTextOp(state),
})

const startTestShaderCompile = (
  state: TestState,
  spec: PostFx.ShaderGraphSpec,
): Effect.Effect<SceneFrame.ShaderUpdateOutcome, Err.GfxError> => {
  const immediateFault = state.nextShaderFault
  if (immediateFault !== undefined && !immediateFault.hold) {
    state.nextShaderFault = undefined
    return Effect.fail(immediateFault.error)
  }
  const cid = state.nextCompileId++
  for (const [prevId, prev] of state.pendingWaiters.entries()) {
    state.pendingWaiters.delete(prevId)
    const logEntry = state.shaderLog.find((l) => l.id === prevId)
    if (logEntry !== undefined) logEntry.state = 'superseded'
    Deferred.doneUnsafe(prev.waiter, Effect.succeed('superseded'))
  }
  const waiter = Deferred.makeUnsafe<SceneFrame.ShaderUpdateOutcome, Err.GfxError>()
  state.shaderLog.push({ id: cid, spec, state: 'pending' })
  state.pendingWaiters.set(cid, { spec, waiter })
  if (!state.holdShaderMode) {
    if (immediateFault !== undefined && immediateFault.hold) {
      state.nextShaderFault = undefined
      settlePending(state, { ok: false, error: immediateFault.error }, cid)
    } else settlePending(state, { ok: true }, cid)
  }
  return Deferred.await(waiter).pipe(
    Effect.onInterrupt(() =>
      Effect.sync(() => {
        if (state.pendingWaiters.get(cid)?.waiter === waiter) state.pendingWaiters.delete(cid)
      }),
    ),
  )
}

export const makeTestShaderOp = (state: TestState) => (spec: PostFx.ShaderGraphSpec) =>
  Effect.suspend(() => {
    const dead = ensureAlive(state, 'updateShaderGraph')
    if (dead !== undefined) return Effect.fail(dead)
    if (spec.fresnelPower <= 0 || spec.pulseSpeed < 0) {
      return Effect.fail(
        Err.gfxError(new Err.ShaderCompileFailed({ stage: 'wgsl', detail: 'invalid params' })),
      )
    }
    return startTestShaderCompile(state, spec)
  })
