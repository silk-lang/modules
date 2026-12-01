import { assert, describe, it } from '@effect/vitest'
import { UiSchema } from '@effect/ui'
import { Context, Effect, Exit, Layer, Schema, Scope } from 'effect'
import * as CaptionBinder from '../src/core/CaptionBinder.ts'
import * as Err from '../src/core/Error.ts'
import * as FlipAnimator from '../src/core/FlipAnimator.ts'
import * as Material from '../src/core/Material.ts'
import * as SceneFrame from '../src/core/SceneFrame.ts'
import * as VectorScene from '../src/core/VectorScene.ts'
import type { GfxEngine as PlainGfxEngine, UiHitMirrorEntry } from '../src/engine/createEngine.ts'
import type { InstanceTable } from '../src/engine/instanceTable.ts'
import { connectEndpoint } from '../src/engine/renderThreadClient.ts'
import {
  CTL_HIT_SNAPSHOT_REV,
  type FromWorker,
  type ToWorker,
} from '../src/engine/renderThreadProtocol.ts'
import { serveOnEndpoint } from '../src/engine/renderThreadServer.ts'
import * as AssetLoader from '../src/effect/AssetLoader.ts'
import * as GfxEngine from '../src/effect/GfxEngine.ts'
import * as Silk3d from '../src/effect-ui/Silk3d.ts'
import { mount } from '../src/effect-ui/testing/index.ts'

const makeValidFontBytes = (): Uint8Array => {
  const bytes = new Uint8Array(32)
  bytes[0] = 0x00
  bytes[1] = 0x01
  bytes[2] = 0x00
  bytes[3] = 0x00
  return bytes
}

const makeDummyView = (timeSec = 0): SceneFrame.SceneView => ({
  mood: 'cyber',
  timeSec,
  aspect: 16 / 9,
  camera: {
    eye: { x: 0, y: 1.5, z: 4 },
    target: { x: 0, y: 0, z: 0 },
    up: { x: 0, y: 1, z: 0 },
    fovYRad: Math.PI / 3,
    near: 0.1,
    far: 100,
  },
  sun: {
    directionToLight: { x: 0.4, y: 0.8, z: 0.4 },
    color: { x: 1, y: 0.98, z: 0.95 },
    intensity: 2,
    shadows: false,
  },
  postfx: {
    clustered: false,
    gtao: false,
    dof: false,
    bloom: false,
    smaa: false,
    agx: true,
    exposure: 1,
    bloomIntensity: 0.3,
    focusDist: 5,
    dofBlur: 0,
  },
  prismOrb: {
    enabled: false,
    modelMat4: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
  },
  lights: [],
})

const failTag = <A>(exit: Exit.Exit<A, Err.GfxError>): string | undefined => {
  if (Exit.isSuccess(exit)) return undefined
  const first = exit.cause.reasons[0]
  if (first?._tag === 'Fail' && Err.isGfxError(first.error)) return first.error.reason._tag
  return undefined
}

const flushMicrotasks = (): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, 15))

const createWorkerHarness = () => {
  const workerListeners = new Set<(e: MessageEvent<ToWorker>) => void>()
  const clientListeners = new Set<(e: MessageEvent<FromWorker>) => void>()
  const events: string[] = []
  const errors: string[] = []

  let nextId = 1
  const surfaces = new Map<
    number,
    {
      kind: 'ui' | 'svg'
      width: number
      height: number
      mirror: readonly UiHitMirrorEntry[]
    }
  >()
  const meshes = new Set<number>()
  let overlayCount = 0

  const state = {
    holdIncomingRpcs: false,
    heldIncomingRpcs: [] as Array<MessageEvent<ToWorker>>,
    holdOutgoingHitSnapshots: false,
    heldHitSnapshots: [] as Array<MessageEvent<FromWorker>>,
    throwNextClientPost: false,
    failNextRenderMissingHandle: false,
    heldShaderResolve: undefined as ((v: 'applied') => void) | undefined,
    holdNextShader: false,
  }

  const dispatchWorker = (event: MessageEvent<ToWorker>): void => {
    queueMicrotask(() => {
      for (const l of Array.from(workerListeners)) l(event)
    })
  }

  const dispatchClient = (event: MessageEvent<FromWorker>): void => {
    queueMicrotask(() => {
      for (const l of Array.from(clientListeners)) l(event)
    })
  }

  const clientEndpoint = {
    postMessage: (msg: ToWorker, _transfer: Array<Transferable>) => {
      if (state.throwNextClientPost) {
        state.throwNextClientPost = false
        throw new Error('DataCloneError: mock postMessage failure')
      }
      const ev = { data: msg } as MessageEvent<ToWorker>
      if (state.holdIncomingRpcs && msg.type === 'rpc') {
        state.heldIncomingRpcs.push(ev)
        return
      }
      dispatchWorker(ev)
    },
    addEventListener: (_type: 'message', l: (e: MessageEvent<FromWorker>) => void) => {
      clientListeners.add(l)
    },
    removeEventListener: (_type: 'message', l: (e: MessageEvent<FromWorker>) => void) => {
      clientListeners.delete(l)
    },
  }

  const serverEndpoint = {
    postMessage: (msg: FromWorker, _transfer: Array<Transferable>) => {
      const ev = { data: msg } as MessageEvent<FromWorker>
      if (state.holdOutgoingHitSnapshots && msg.type === 'hitSnapshot') {
        state.heldHitSnapshots.push(ev)
        return
      }
      dispatchClient(ev)
    },
    addEventListener: (_type: 'message', l: (e: MessageEvent<ToWorker>) => void) => {
      workerListeners.add(l)
    },
    removeEventListener: (_type: 'message', l: (e: MessageEvent<ToWorker>) => void) => {
      workerListeners.delete(l)
    },
  }

  let transforms = new Float32Array(256 * 12)
  const fakeTable: InstanceTable = {
    reserve: (capacity) => {
      transforms = new Float32Array(capacity * 12)
      return undefined
    },
    transforms: () => transforms,
    models: () => new Float32Array(0),
    set: () => undefined,
    compose: () => undefined,
    render: () => undefined,
    renderEncoded: () => {
      if (state.failNextRenderMissingHandle) {
        state.failNextRenderMissingHandle = false
        events.push('render:missing-handle')
        return Err.gfxError(new Err.InvalidSurfaceHandle({ detail: 'missing handle during draw' }))
      }
      events.push(`render:overlay=${overlayCount}`)
      return undefined
    },
  }

  const mkSurfaceHandle = (slot: number) => ({
    engineId: 77n,
    slot,
    generation: 1,
    deviceGeneration: 1n,
  })

  const engine: PlainGfxEngine = {
    engineId: 77n,
    instances: fakeTable,
    renderFrame: () => {},
    renderFrameSafe: () => undefined,
    renderFrameTyped: () => {},
    renderFrameTypedSafe: () => undefined,
    resize: () => {},
    loadFont: () => {},
    setText: (slot) => {
      events.push(`setText:${slot}`)
      return {
        triangleCount: 12,
        minX: -1,
        minY: -1,
        minZ: -0.1,
        maxX: 1,
        maxY: 1,
        maxZ: 0.1,
      }
    },
    clearText: (slot) => {
      events.push(`clearText:${slot}`)
    },
    registerFont: () => 1,
    createUiSurface: (width, height) => {
      const slot = nextId++
      surfaces.set(slot, { kind: 'ui', width, height, mirror: [] })
      events.push(`createUi:${slot}`)
      return mkSurfaceHandle(slot)
    },
    uiApplyMutations: (surface, wire) => {
      const rec = surfaces.get(surface.slot)
      if (rec === undefined) {
        throw Err.gfxError(new Err.InvalidSurfaceHandle({ detail: 'missing ui surface' }))
      }
      const mode = wire[0] ?? 0
      if (mode === 99) {
        throw Err.gfxError(new Err.InvalidUiWire({ detail: 'bad wire opcode' }))
      }
      if (mode === 1) {
        // Button 20 on top of stationary button 10 at [20..120, 20..80]
        rec.mirror = [
          { nodeId: 20, minX: 20, minY: 20, maxX: 120, maxY: 80, ambiguous: false },
          { nodeId: 10, minX: 20, minY: 20, maxX: 120, maxY: 80, ambiguous: false },
        ]
      } else if (mode === 2) {
        // Swapped z-index: button 10 now on top of button 20 without changing geometry
        rec.mirror = [
          { nodeId: 10, minX: 20, minY: 20, maxX: 120, maxY: 80, ambiguous: false },
          { nodeId: 20, minX: 20, minY: 20, maxX: 120, maxY: 80, ambiguous: false },
        ]
      } else if (mode === 3) {
        rec.mirror = [{ nodeId: 20, minX: 20, minY: 20, maxX: 120, maxY: 80, ambiguous: true }]
      }
      events.push(`uiApply:${surface.slot}:${mode}`)
    },
    createSvgSurface: (markup, width, height) => {
      const str = typeof markup === 'string' ? markup : new TextDecoder().decode(markup)
      if (!str.includes('<svg')) {
        events.push('createSvg:fail')
        throw Err.gfxError(new Err.InvalidSvg({ detail: 'missing <svg>' }))
      }
      const slot = nextId++
      surfaces.set(slot, { kind: 'svg', width, height, mirror: [] })
      events.push(`createSvg:${slot}`)
      return mkSurfaceHandle(slot)
    },
    createSvgSurfaceWithMode: (markup, _mode, width, height) =>
      engine.createSvgSurface(markup, width, height),
    resizeSurface: (surface, width, height) => {
      const rec = surfaces.get(surface.slot)
      if (rec !== undefined) {
        rec.width = width
        rec.height = height
      }
      events.push(`resizeSurface:${surface.slot}`)
    },
    setSurfaceScale: (surface, scale) => {
      events.push(`setSurfaceScale:${surface.slot}:${scale}`)
    },
    uiFocusSurface: () => {},
    registerSvgAsset: () => {},
    removeSvgAsset: () => {},
    svgHitTest: (surface, x, y) => {
      events.push(`svgHitTest:${surface.slot}`)
      const rec = surfaces.get(surface.slot)
      const inside = rec !== undefined && x >= 0 && y >= 0 && x < rec.width && y < rec.height
      return {
        hit: inside,
        documentId: inside ? surface.slot : 0,
        nodeId: inside ? 77 : 0,
        hasHost: false,
        hostDocumentId: 0,
        hostNodeId: 0,
      }
    },
    destroySurface: (surface) => {
      surfaces.delete(surface.slot)
      events.push(`destroySurface:${surface.slot}`)
    },
    setOverlaySurfaces: (list) => {
      overlayCount = list.length
      events.push(`setOverlay:${list.length}`)
    },
    connectSurfaces: () => {},
    disconnectSurfaces: () => {},
    setWorldPlanes: () => {},
    raycastWorldPlanes: () => ({
      hit: false,
      surface: mkSurfaceHandle(0),
      u: 0,
      v: 0,
      distance: 0,
    }),
    setMode2Root: () => {},
    createCustomMesh: () => {
      const slot = nextId++
      meshes.add(slot)
      return { engineId: 77n, slot, generation: 1, deviceGeneration: 1n }
    },
    destroyCustomMesh: (mesh) => {
      meshes.delete(mesh.slot)
    },
    setSparseDraws: () => {},
    extrudeShapedText: () => {
      throw Err.gfxError(new Err.FontNotLoaded({ slot: 0 }))
    },
    extrudeUiSurface: (surface) => {
      events.push(`extrudeUiSurface:${surface.slot}`)
      return {
        mesh: { engineId: 77n, slot: nextId++, generation: 1, deviceGeneration: 1n },
        triangleCount: 84,
        minX: -1,
        minY: -1,
        minZ: -0.1,
        maxX: 1,
        maxY: 1,
        maxZ: 0.1,
        glyphCount: 9,
        lineCount: 2,
        nonOutlineGlyphCount: 0,
      }
    },
    extrudeSvg: () => {
      throw Err.gfxError(new Err.InvalidSvg({ detail: 'unused' }))
    },
    uiHitSnapshot: (surface) => surfaces.get(surface.slot)?.mirror ?? [],
    uiHitTest: (surface, x, y) => {
      events.push(`uiHitTest:${surface.slot}`)
      const rec = surfaces.get(surface.slot)
      if (rec === undefined) return 0
      for (const e of rec.mirror) {
        if (x >= e.minX && x < e.maxX && y >= e.minY && y < e.maxY) return e.nodeId
      }
      return 0
    },
    updateShaderGraph: () => {
      events.push('updateShader:start')
      if (!state.holdNextShader) {
        events.push('updateShader:done')
        return Promise.resolve('applied' as const)
      }
      state.holdNextShader = false
      return new Promise<'applied'>((resolve) => {
        state.heldShaderResolve = () => {
          events.push('updateShader:done')
          resolve('applied')
        }
      })
    },
    gpuIdle: () => Promise.resolve(),
    deviceLost: new Promise(() => {}),
    stats: () => ({
      width: 320,
      height: 240,
      frameCount: 0,
      activeTextSlots: 0,
      disposed: false,
      deviceLost: false,
    }),
    dispose: () => {
      events.push('engine:dispose')
    },
    [Symbol.dispose]: () => engine.dispose(),
  }

  let capturedControl: Int32Array | undefined
  const detachServer = serveOnEndpoint(serverEndpoint, {
    engineFactory: async (initMsg) => {
      capturedControl = new Int32Array(initMsg.control)
      return engine
    },
    closeOnStop: false,
  })

  return {
    state,
    events,
    errors,
    control: () => capturedControl!,
    releaseHeldRpcs: () => {
      const q = state.heldIncomingRpcs.splice(0)
      for (const ev of q) dispatchWorker(ev)
    },
    releaseHeldHitSnapshots: () => {
      const q = state.heldHitSnapshots.splice(0)
      for (const ev of q) dispatchClient(ev)
    },
    connect: () =>
      connectEndpoint({
        endpoint: clientEndpoint,
        width: 320,
        height: 240,
        onError: (msg) => errors.push(msg),
      }),
    cleanup: () => detachServer(),
  }
}

describe('Milestone 3: Worker Ordering Fence, Hit Mirror, Core Controllers, Effect & Effect-UI', () => {
  it('enforces create -> frame -> destroy order, frame-before-RPC arrival, failed-RPC liveness, seq commit, idle wake & CTL_HEAD cutoff', async () => {
    const h = createWorkerHarness()
    const thread = await h.connect()
    try {
      const view = makeDummyView(0)

      // 1. Create -> scale -> overlay -> frame -> destroy strictly ordered
      const surf = await thread.createUiSurface(320, 240)
      await thread.setSurfaceScale(surf, 2)
      await thread.setOverlaySurfaces([surf])
      assert.isTrue(thread.render(view, 0))
      await thread.flush()
      await thread.destroySurface(surf)
      await thread.setOverlaySurfaces([])

      const createIdx = h.events.indexOf('createUi:1')
      const scaleIdx = h.events.indexOf('setSurfaceScale:1:2')
      const renderIdx = h.events.indexOf('render:overlay=1')
      const destroyIdx = h.events.indexOf('destroySurface:1')
      assert.isAtLeast(createIdx, 0)
      assert.isAbove(scaleIdx, createIdx)
      assert.isAbove(renderIdx, scaleIdx)
      assert.isAbove(destroyIdx, renderIdx)

      // 2. Frame-before-RPC arrival interleaving: hold RPC message until AFTER frame is published
      h.events.length = 0
      h.state.holdIncomingRpcs = true
      const svgPromise = thread.createSvgSurface('<svg xmlns="http://www.w3.org/2000/svg"/>', 120, 80)
      assert.isTrue(thread.render(view, 0))
      await flushMicrotasks()
      // Worker must NOT have drawn frame ahead of prerequisite RPC
      assert.notInclude(h.events.join(','), 'render:')
      h.state.holdIncomingRpcs = false
      h.releaseHeldRpcs()
      await thread.flush()
      const svgHandle = await svgPromise
      assert.isAtLeast(svgHandle.slot, 1)
      const svgIdx = h.events.findIndex((e) => e.startsWith('createSvg:'))
      const r2Idx = h.events.findIndex((e) => e.startsWith('render:'))
      assert.isAtLeast(svgIdx, 0)
      assert.isAbove(r2Idx, svgIdx)

      // 3. Failed-RPC liveness + missing-handle draw skip
      const badExit = await thread
        .createSvgSurface('not-svg', 64, 64)
        .then(() => 'ok')
        .catch((err) => (err instanceof Error ? err.message : String(err)))
      assert.include(badExit, 'missing <svg>')
      h.state.failNextRenderMissingHandle = true
      assert.isTrue(thread.render(view, 0))
      await thread.flush()
      assert.isTrue(h.errors.some((m) => m.includes('missing handle during draw')))
      const recoverySurf = await thread.createUiSurface(100, 100)
      assert.isAtLeast(recoverySurf.slot, 1)

      // 4. Post-postMessage seq commit: synchronous throw must not advance seq or wedge subsequent frames
      h.state.throwNextClientPost = true
      const postErr = await thread
        .createSvgSurface('<svg xmlns="http://www.w3.org/2000/svg"/>', 50, 50)
        .then(() => 'ok')
        .catch((err) => (err instanceof Error ? err.message : String(err)))
      assert.include(postErr, 'DataCloneError')
      assert.isTrue(thread.render(view, 0))
      await thread.flush()

      // 5. Resource-only idle wake via CTL_EVENT (zero frames rendered between RPCs)
      h.events.length = 0
      const idleSurf = await thread.createSvgSurface('<svg xmlns="http://www.w3.org/2000/svg"/>', 40, 40)
      assert.isAbove(idleSurf.slot, 0)

      // 6. Idle CTL_HEAD re-check: async idle RPC in flight + frame + later RPC
      h.events.length = 0
      h.state.holdNextShader = true
      const shaderPromise = thread.updateShaderGraph({
        mood: 'cyber',
        fresnelPower: 2.2,
        pulseSpeed: 1.0,
      })
      await flushMicrotasks()
      // Publish frame and queue later RPC BEFORE the awaiting shader completes
      assert.isTrue(thread.render(view, 0))
      const postCutoffPromise = thread.createUiSurface(64, 64)
      await flushMicrotasks()
      assert.isDefined(h.state.heldShaderResolve)
      h.state.heldShaderResolve!('applied')
      assert.strictEqual(await shaderPromise, 'applied')
      await thread.flush()
      await postCutoffPromise

      const sDone = h.events.indexOf('updateShader:done')
      const midRender = h.events.findIndex((e, i) => i > sDone && e.startsWith('render:'))
      const afterUi = h.events.findIndex((e, i) => i > sDone && e.startsWith('createUi:'))
      assert.isAbove(midRender, sDone)
      assert.isAbove(afterUi, midRender)
    } finally {
      thread.dispose()
      h.cleanup()
    }
  })

  it('invalidates stale mirror on stationary z-index swap, resolves new top button on arrival, and preserves mirror across 3D frames', async () => {
    const h = createWorkerHarness()
    const thread = await h.connect()
    try {
      const uiSurf = await thread.createUiSurface(320, 240)
      await thread.setOverlaySurfaces([uiSurf])
      // Mode 1: button 20 on top of stationary button 10 at [20..120, 20..80]
      await thread.uiApplyMutations(uiSurf, new Uint8Array([1]))
      await flushMicrotasks()

      const initial = thread.hitTestSync(50, 50, uiSurf)
      assert.deepStrictEqual(initial, { kind: 'hit', surface: uiSurf, nodeId: 20 })

      const revsBeforeSwap = thread.hitSnapshotRev()
      assert.strictEqual(revsBeforeSwap.workerRev, revsBeforeSwap.mirrorRev)

      // Hold new hitSnapshot delivery while swapping z-index (stationary buttons)
      h.state.holdOutgoingHitSnapshots = true
      await thread.uiApplyMutations(uiSurf, new Uint8Array([2]))

      // Worker atomic CTL_HIT_SNAPSHOT_REV bumped ahead of main-thread mirrorRev
      const revsDuringDelay = thread.hitSnapshotRev()
      assert.isAbove(revsDuringDelay.workerRev, revsDuringDelay.mirrorRev)
      assert.strictEqual(
        Atomics.load(h.control(), CTL_HIT_SNAPSHOT_REV),
        revsDuringDelay.workerRev,
      )

      // Delayed old mirror MUST NOT return stale button 20 — must return ambiguous
      const staleSyncHit = thread.hitTestSync(50, 50, uiSurf)
      assert.strictEqual(staleSyncHit.kind, 'ambiguous')

      // Authoritative async hitTest resolves new top button 10 immediately
      const authWhileDelayed = await thread.hitTest(50, 50, uiSurf)
      assert.deepStrictEqual(authWhileDelayed, { kind: 'ui', surface: uiSurf, nodeId: 10 })

      // Deliver delayed mirror snapshot -> sync fast path returns new top button 10
      h.state.holdOutgoingHitSnapshots = false
      h.releaseHeldHitSnapshots()
      await flushMicrotasks()
      assert.deepStrictEqual(thread.hitTestSync(50, 50, uiSurf), {
        kind: 'hit',
        surface: uiSurf,
        nodeId: 10,
      })

      // Unrelated 3D frames MUST leave CTL_HIT_SNAPSHOT_REV unchanged and mirror fresh
      const revAfterSwap = thread.hitSnapshotRev().workerRev
      const view = makeDummyView(0.5)
      for (let i = 0; i < 5; i++) {
        assert.isTrue(thread.render(view, 0))
        await thread.flush()
      }
      assert.strictEqual(thread.hitSnapshotRev().workerRev, revAfterSwap)
      assert.deepStrictEqual(thread.hitTestSync(50, 50, uiSurf), {
        kind: 'hit',
        surface: uiSurf,
        nodeId: 10,
      })

      // Ambiguous rounded UI region and SVG surface route authoritatively to worker
      await thread.uiApplyMutations(uiSurf, new Uint8Array([3]))
      await flushMicrotasks()
      assert.strictEqual(thread.hitTestSync(50, 50, uiSurf).kind, 'ambiguous')
      assert.deepStrictEqual(await thread.hitTest(50, 50, uiSurf), {
        kind: 'ui',
        surface: uiSurf,
        nodeId: 20,
      })

      const svgSurf = await thread.createSvgSurface('<svg xmlns="http://www.w3.org/2000/svg"/>', 100, 100)
      const uiMesh = await thread.extrudeUiSurface(uiSurf, {
        depth: 0.2,
        bevelSize: 0.01,
        bevelSegments: 2,
        scale: 0.02,
      })
      assert.strictEqual(uiMesh.triangleCount, 84)
      assert.isAbove(h.events.indexOf(`extrudeUiSurface:${uiSurf.slot}`), -1)
      await flushMicrotasks()
      assert.strictEqual(thread.hitTestSync(25, 25, svgSurf).kind, 'ambiguous')
      const svgRes = await thread.hitTest(25, 25, svgSurf)
      assert.strictEqual(svgRes?.kind, 'svg')
      if (svgRes?.kind === 'svg') {
        assert.isTrue(svgRes.hit.hit)
        assert.strictEqual(svgRes.hit.nodeId, 77)
      }
    } finally {
      thread.dispose()
      h.cleanup()
    }
  })

  it('implements pure CaptionBinder, FlipAnimator, and VectorScene trimPath controllers', () => {
    const captions = CaptionBinder.createCaptionBinder([
      { id: 'c1', startSec: 1, endSec: 3, text: 'Hello Silk' },
      { id: 'c2', startSec: 4, endSec: 6, text: 'World' },
    ])
    assert.isFalse(captions.sample(0.5).visible)
    const mid = captions.sample(2)
    assert.isTrue(mid.visible)
    assert.strictEqual(mid.activeId, 'c1')
    assert.strictEqual(mid.text, 'Hello Silk')
    assert.closeTo(mid.progress, 0.5, 1e-6)
    assert.isUndefined(captions.cueAt(3.5))

    const flip = FlipAnimator.createFlipAnimator({ durationSec: 1 })
    flip.captureFirst({ card: { x: 10, y: 20, width: 100, height: 50 } })
    flip.playToLast({ card: { x: 110, y: 70, width: 200, height: 100 } }, 2)
    assert.isTrue(flip.isAnimating(2.5))
    const d0 = flip.sample(2).card!
    assert.closeTo(d0.dx, -100, 1e-6)
    assert.closeTo(d0.dy, -50, 1e-6)
    assert.closeTo(d0.scaleX, 0.5, 1e-6)
    const rHalf = flip.sampleRects(2.5).card!
    assert.isAbove(rHalf.x, 10)
    assert.isBelow(rHalf.x, 110)
    const dEnd = flip.sample(3).card!
    assert.closeTo(dEnd.dx, 0, 1e-6)
    assert.closeTo(dEnd.scaleX, 1, 1e-6)

    const vs = VectorScene.createVectorScene(200, 100)
    const cmds: ReadonlyArray<VectorScene.PathCommand> = [
      { kind: 'moveTo', x: 0, y: 50 },
      { kind: 'cubicTo', c1x: 40, c1y: 0, c2x: 160, c2y: 100, x: 200, y: 50 },
    ]
    const trimmed = VectorScene.trimPath(cmds, { start: 0, end: 0.4, offset: 0.8 })
    assert.isAbove(trimmed.filter((c) => c.kind === 'moveTo').length, 1) // wrapped across 1.0 -> 0.2
    vs.addLayer({ id: 'arc', commands: cmds, stroke: '#38bdf8', strokeWidth: 3, trim: { start: 0.1, end: 0.9 } })
    const svgOut = vs.toSvg()
    assert.include(svgOut, '<svg')
    assert.include(svgOut, 'id="arc"')
    assert.include(svgOut, '<path')
  })

  it.effect('validates AssetLoader SVG/Font loading and disposes Effect scoped resources on success & failure', () =>
    Effect.gen(function* () {
      const fontBytes = makeValidFontBytes()
      const svgBytes = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"/>')
      const badSvg = new TextEncoder().encode('<html>not an svg</html>')
      const mem = AssetLoader.layerMemory({
        '/good.svg': svgBytes,
        '/bad.svg': badSvg,
        '/font.ttf': fontBytes,
        '/bad-font.bin': new Uint8Array([1, 2, 3, 4]),
      })

      const loaderLayer = mem
      const loaderRes = yield* Effect.gen(function* () {
        const loader = yield* AssetLoader.AssetLoader
        const markup = yield* loader.loadSvg('/good.svg')
        const loadedFont = yield* loader.loadFont('/font.ttf')
        const badSvgExit = yield* Effect.exit(loader.loadSvg('/bad.svg'))
        const badFontExit = yield* Effect.exit(loader.loadFont('/bad-font.bin'))
        const missingExit = yield* Effect.exit(loader.loadSvg('/missing.svg'))
        return { markup, loadedFont, badSvgExit, badFontExit, missingExit }
      }).pipe(Effect.provide(loaderLayer))

      assert.include(loaderRes.markup, '<svg')
      assert.strictEqual(loaderRes.loadedFont.byteLength, 32)
      assert.strictEqual(failTag(loaderRes.badSvgExit), 'InvalidSvg')
      assert.strictEqual(failTag(loaderRes.badFontExit), 'FontInvalid')
      assert.strictEqual(failTag(loaderRes.missingExit), 'AssetFetchFailed')

      // Scoped resource cleanup on normal exit
      const eng = GfxEngine.layerTest({ initialFontLoaded: true })
      const scope = yield* Scope.make()
      const ctx = yield* Layer.buildWithScope(eng.layer, scope)
      const svc = Context.get(ctx, GfxEngine.GfxEngine)

      yield* Effect.scoped(
        Effect.gen(function* () {
          const ui = yield* GfxEngine.createUiSurfaceScoped(300, 200)
          const svg = yield* GfxEngine.createSvgSurfaceScoped('<svg xmlns="http://www.w3.org/2000/svg"/>', 64, 64)
          const txt = yield* GfxEngine.extrudeShapedTextScoped('SILK', {
            family: 'sans',
            fontSizePx: 24,
            maxWidthPx: 200,
            rtl: false,
            weight: 700,
            depth: 0.2,
            bevelSize: 0.02,
            bevelSegments: 2,
            scale: 0.02,
            variations: [],
          })
          const vec = yield* GfxEngine.extrudeSvgScoped('<svg xmlns="http://www.w3.org/2000/svg"/>', {
            mode: 'SecureStatic',
            width: 64,
            height: 64,
            depth: 0.15,
            bevelSize: 0.01,
            bevelSegments: 2,
            scale: 0.01,
            fallbackPlane: true,
          })
          const uiTxt = yield* GfxEngine.extrudeUiSurfaceScoped(ui, {
            depth: 0.18,
            bevelSize: 0.02,
            bevelSegments: 2,
            scale: 0.02,
          })
          assert.isAtLeast(ui.slot, 1)
          assert.isAtLeast(svg.slot, 2)
          assert.isAbove(txt.triangleCount, 0)
          assert.isAbove(uiTxt.triangleCount, 0)
          assert.isAbove(vec.triangleCount, 0)
          assert.strictEqual(eng.engine.surfaces().size, 2)
          assert.strictEqual(eng.engine.customMeshes().size, 3)
        }).pipe(Effect.provideService(GfxEngine.GfxEngine, svc)),
      )
      assert.strictEqual(eng.engine.surfaces().size, 0)
      assert.strictEqual(eng.engine.customMeshes().size, 0)

      // Scoped resource cleanup on failure
      const failExit = yield* Effect.exit(
        Effect.scoped(
          Effect.gen(function* () {
            yield* svc.createUiSurfaceScoped(120, 90)
            assert.strictEqual(eng.engine.surfaces().size, 1)
            return yield* Effect.fail(Err.gfxError(new Err.InvalidScenePacket({ detail: 'boom' })))
          }),
        ),
      )
      assert.strictEqual(failTag(failExit), 'InvalidScenePacket')
      assert.strictEqual(eng.engine.surfaces().size, 0)
      yield* Scope.close(scope, Exit.void)
    }),
  )

  it.effect('supports thin @effect/ui vocabulary, 3D raycast picking on svg3d & uiPlane, and cleans up resources on unmount', () =>
    Effect.gen(function* () {
      const Msg = UiSchema.TaggedEnum({
        Toggle: {},
        Svg3dClicked: {},
        UiPlaneClicked: {},
      })
      const hits: string[] = []
      const Model = Schema.Struct({ showExtras: Schema.Boolean })
      const sampleWire = new Uint8Array([1, 2, 3])
      const vectorCmds: ReadonlyArray<VectorScene.PathCommand> = [
        { kind: 'moveTo', x: 10, y: 10 },
        { kind: 'lineTo', x: 90, y: 10 },
        { kind: 'lineTo', x: 50, y: 90 },
        { kind: 'close' },
      ]

      const App = Silk3d.component({
        name: 'Milestone3ShowcaseTree',
        model: Model,
        message: Msg,
      }).make({
        init: () => ({ showExtras: true }),
        update: ($, msg) =>
          Msg.match(msg, {
            Toggle: () => ({ showExtras: !$.model.showExtras }),
            Svg3dClicked: () => {
              hits.push('svg3d')
              return $.model
            },
            UiPlaneClicked: () => {
              hits.push('uiPlane')
              return $.model
            },
          }),
        view: (h, model) =>
          h.scene().children(
            h.camera.eye({ x: 0, y: 0, z: 6 }).target({ x: 0, y: 0, z: 0 }),
            model.showExtras
              ? h.group.id('extras').children(
                  h.uiOverlay.width(400).height(300).wire(sampleWire).children(
                    h.viewport3d.canvasSurfaceId(7),
                  ),
                  h.uiPlane
                    .id('panel')
                    .width(256)
                    .height(256)
                    .widthWorld(2)
                    .heightWorld(1.5)
                    .position(-1.5, 0, 0)
                    .wire(sampleWire)
                    .onClick(Msg.UiPlaneClicked()),
                  h.svg3d
                    .id('badge3d')
                    .markup('<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128"><rect width="100" height="100"/></svg>')
                    .width(128)
                    .height(128)
                    .depth(0.2)
                    .material(Material.defaultMaterial)
                    .position(1.5, 0, 0)
                    .onClick(Msg.Svg3dClicked()),
                  h.svg
                    .markup('<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"/>')
                    .width(64)
                    .height(64)
                    .widthWorld(0.8)
                    .heightWorld(0.8)
                    .position(0, 1.4, 0),
                  h.text2d.text('HUD Title').width(256).height(64).position(0, -1.4, 0),
                  h.text3d
                    .text('SILK')
                    .fontFamily('Inter')
                    .fontSizePx(48)
                    .depth(0.3)
                    .position(0, 0.2, -1),
                  h.vectorPath
                    .commands(vectorCmds)
                    .stroke('#38bdf8')
                    .strokeWidth(4)
                    .trim({ start: 0, end: 0.75 })
                    .width(100)
                    .height(100)
                    .depth(0.1),
                  h.vectorPath
                    .commands(vectorCmds)
                    .width(100)
                    .height(100)
                    .overlay(true),
                )
              : h.mesh.sphere().id('fallback-sphere'),
          ),
      })

      const t = yield* mount(App, {}, { initialFontLoaded: true })
      assert.strictEqual(t.engine.overlay().length, 2) // uiOverlay + overlay vectorPath
      assert.strictEqual(t.engine.worldPlanes().length, 3) // uiPlane + svg + text2d
      assert.strictEqual(t.engine.sparseDraws().length, 3) // svg3d + shaped text3d + 3D vectorPath
      assert.isDefined(t.engine.mode2Binding().root)
      assert.strictEqual(t.engine.mode2Binding().canvasSurfaceId, 7)

      // 3D pointer picking on uiPlane & svg3d
      t.clickNode('panel')
      t.clickNode('badge3d')
      yield* t.drainMicrotasks
      assert.deepStrictEqual(hits, ['uiPlane', 'svg3d'])

      // Unmount extras -> surfaces and extruded custom meshes must be cleaned up!
      t.root.send(Msg.Toggle())
      yield* t.drainMicrotasks
      assert.strictEqual(t.engine.overlay().length, 0)
      assert.strictEqual(t.engine.worldPlanes().length, 0)
      assert.strictEqual(t.engine.sparseDraws().length, 0)
      assert.isUndefined(t.engine.mode2Binding().root)
      assert.strictEqual(t.engine.surfaces().size, 0)
      assert.strictEqual(t.engine.customMeshes().size, 0)
    }),
  )
})
