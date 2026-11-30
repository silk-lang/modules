import { assert, describe, it } from '@effect/vitest'
import { Context, Effect, Exit, Fiber, Layer, Scope } from 'effect'
import * as Camera from '../src/core/Camera.ts'
import * as Err from '../src/core/Error.ts'
import * as GfxEngine from '../src/effect/GfxEngine.ts'
import * as Light from '../src/core/Light.ts'
import * as Mat4 from '../src/core/Mat4.ts'
import * as Material from '../src/core/Material.ts'
import * as PostFx from '../src/core/PostFx.ts'
import type * as SceneFrame from '../src/core/SceneFrame.ts'

const makeFrame = (
  timeSec: number,
  meshes: ReadonlyArray<SceneFrame.MeshDraw> = [],
): SceneFrame.SceneFrame => ({
  mood: 'cyber',
  timeSec,
  aspect: 16 / 9,
  camera: Camera.defaultCamera,
  sun: Light.defaultSunLight,
  postfx: PostFx.defaultPostFx,
  prismOrb: PostFx.defaultPrismOrb,
  meshes,
  lights: [],
})

const failReasonTag = (exit: Exit.Exit<unknown, Err.GfxError>): string | undefined => {
  if (Exit.isSuccess(exit)) return undefined
  const r = exit.cause.reasons[0]
  return r?._tag === 'Fail' ? r.error.reason._tag : r?._tag
}

describe('GfxEngine (TestGfxEngine)', () => {
  it('renders synchronously via Effect.runSyncExit and records SceneFrame snapshots', () => {
    const testEng = GfxEngine.layerTest({ width: 800, height: 600 })
    const scope = Scope.makeUnsafe()
    try {
      const ctx = Effect.runSync(Layer.buildWithScope(testEng.layer, scope))
      const engine = Context.get(ctx, GfxEngine.GfxEngine)
      const exit = Effect.runSyncExit(
        engine.renderFrame(
          makeFrame(2.5, [
            {
              geometry: 'sphere',
              modelMat4: Mat4.identity,
              material: Material.defaultMaterial,
            },
          ]),
        ),
      )
      assert.isTrue(Exit.isSuccess(exit))
      assert.strictEqual(testEng.engine.frames().length, 1)
      assert.strictEqual(testEng.engine.frames()[0]?.timeSec, 2.5)
      assert.strictEqual(testEng.engine.packets().length, 1)

      Effect.runSync(engine.resize(1024, 512))
      const st = Effect.runSync(engine.stats)
      assert.strictEqual(st.width, 1024)
      assert.strictEqual(st.height, 512)
      assert.deepStrictEqual(testEng.engine.resizeHistory(), [{ width: 1024, height: 512 }])
    } finally {
      Effect.runSync(Scope.close(scope, Exit.void))
    }
  })

  const fontEng = GfxEngine.layerTest()
  it.layer(fontEng.layer)('text extrusion', (sub) => {
    sub.effect('manages font loading, setText metrics, clearText, and FontNotLoaded errors', () =>
      Effect.gen(function* () {
        const engine = yield* GfxEngine.GfxEngine
        const noFontExit = yield* Effect.exit(
          engine.setText(0, 'QUACK', { weight: 700, depth: 0.25, bevel: 0.02 }),
        )
        assert.strictEqual(failReasonTag(noFontExit), 'FontNotLoaded')

        const badFontExit = yield* Effect.exit(engine.loadFont(new Uint8Array([1, 2, 3])))
        assert.strictEqual(failReasonTag(badFontExit), 'FontInvalid')

        yield* engine.loadFont(new Uint8Array(32).fill(1))
        const metrics = yield* engine.setText(1, 'QUACK', { weight: 700, depth: 0.3, bevel: 0.03 })
        assert.isAbove(metrics.triangleCount, 0)
        assert.strictEqual(fontEng.engine.textSlots().get(1)?.text, 'QUACK')

        yield* engine.clearText(1)
        assert.isUndefined(fontEng.engine.textSlots().get(1))
      }),
    )
  })

  const shaderEng = GfxEngine.layerTest({ holdShaders: true })
  it.layer(shaderEng.layer)('async shader compile', (sub) => {
    sub.effect('handles completion, error retention, supersession, and interrupt', () =>
      Effect.gen(function* () {
        const engine = yield* GfxEngine.GfxEngine
        const spec1: PostFx.ShaderGraphSpec = { mood: 'cyber', fresnelPower: 2.2, pulseSpeed: 1.0 }
        const spec2: PostFx.ShaderGraphSpec = { mood: 'solar', fresnelPower: 3.1, pulseSpeed: 2.0 }
        const spec3: PostFx.ShaderGraphSpec = { mood: 'aurora', fresnelPower: 4.0, pulseSpeed: 2.5 }

        const f1 = yield* engine.updateShaderGraph(spec1).pipe(Effect.forkChild)
        const f2 = yield* engine.updateShaderGraph(spec2).pipe(Effect.forkChild)
        yield* Effect.yieldNow

        const res1 = yield* Fiber.await(f1)
        assert.isTrue(Exit.isSuccess(res1))
        if (Exit.isSuccess(res1)) assert.strictEqual(res1.value, 'superseded')

        shaderEng.engine.completePendingShader()
        const res2 = yield* Fiber.await(f2)
        assert.isTrue(Exit.isSuccess(res2))
        if (Exit.isSuccess(res2)) assert.strictEqual(res2.value, 'applied')
        assert.strictEqual(shaderEng.engine.activeShader()?.mood, 'solar')

        const f3 = yield* engine.updateShaderGraph(spec3).pipe(Effect.forkChild)
        yield* Effect.yieldNow
        shaderEng.engine.failPendingShader(
          Err.gfxError(new Err.ShaderCompileFailed({ stage: 'pipeline', detail: 'bad wgsl' })),
        )
        const res3 = yield* Fiber.await(f3)
        assert.strictEqual(failReasonTag(res3), 'ShaderCompileFailed')
        assert.strictEqual(shaderEng.engine.activeShader()?.mood, 'solar')

        const f4 = yield* engine.updateShaderGraph(spec1).pipe(Effect.forkChild)
        yield* Effect.yieldNow
        yield* Fiber.interrupt(f4)
        const f5 = yield* engine.updateShaderGraph(spec3).pipe(Effect.forkChild)
        yield* Effect.yieldNow
        shaderEng.engine.completePendingShader()
        const res5 = yield* Fiber.await(f5)
        assert.isTrue(Exit.isSuccess(res5))
        assert.strictEqual(shaderEng.engine.activeShader()?.mood, 'aurora')
      }),
    )
  })

  const lostEng = GfxEngine.layerTest()
  it.layer(lostEng.layer)('device loss', (sub) => {
    sub.effect('propagates DeviceLost to callers and awaitDeviceLost', () =>
      Effect.gen(function* () {
        const engine = yield* GfxEngine.GfxEngine
        const lostFiber = yield* engine.awaitDeviceLost.pipe(Effect.forkChild)
        yield* Effect.yieldNow
        lostEng.engine.triggerDeviceLost('unknown', 'GPU hung')

        const lostErr = yield* Fiber.join(lostFiber)
        assert.strictEqual(lostErr.reason, 'unknown')
        assert.strictEqual(lostErr.detail, 'GPU hung')

        const postLostExit = yield* Effect.exit(engine.renderFrame(makeFrame(0)))
        assert.strictEqual(failReasonTag(postLostExit), 'DeviceLost')
      }),
    )
  })

  it.effect('interrupts pending shaders on scope close and fails post-dispose with Disposed', () =>
    Effect.gen(function* () {
      const testEng = GfxEngine.layerTest({ holdShaders: true })
      const scope = yield* Scope.make()
      const ctx = yield* Layer.buildWithScope(testEng.layer, scope)
      const engine = Context.get(ctx, GfxEngine.GfxEngine)

      const pendingFiber = yield* engine
        .updateShaderGraph({ mood: 'forge', fresnelPower: 2, pulseSpeed: 1 })
        .pipe(Effect.forkDetach)
      yield* Effect.yieldNow

      yield* Scope.close(scope, Exit.void)

      const waiterExit = yield* Fiber.await(pendingFiber)
      assert.isTrue(Exit.isFailure(waiterExit))

      const postDisposeExit = yield* Effect.exit(engine.renderFrame(makeFrame(1)))
      assert.strictEqual(failReasonTag(postDisposeExit), 'Disposed')
      assert.isTrue(testEng.engine.stats().disposed)
    }),
  )
})
