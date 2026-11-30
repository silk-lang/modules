import { assert, describe, it } from '@effect/vitest'
import { UiSchema } from '@effect/ui'
import * as Err from '../src/core/Error.ts'
import { Effect, Exit, Schema, Scope } from 'effect'
import * as Silk3d from '../src/effect-ui/Silk3d.ts'
import * as SceneTree from '../src/effect-ui/SceneTree.ts'
import * as Silk3dSubscription from '../src/effect-ui/Silk3dSubscription.ts'
import { mount } from '../src/effect-ui/testing/index.ts'

describe('Silk3dHost Scheduling, Coalescing, Async Shaders & DeviceLost', () => {
  it.effect('Test 1: onFrame zero-lag emits single renderFrame with post-update transform', () =>
    Effect.gen(function* () {
      const Msg = UiSchema.TaggedEnum({
        Ticked: { timeSec: Schema.Finite },
      })
      const Animated = Silk3d.component({
        name: 'AnimatedZeroLag',
        model: Schema.Finite,
        message: Msg,
      }).make({
        init: () => 0,
        update: (_, msg) => msg.timeSec * 10,
        subscriptions: () => [
          Silk3dSubscription.onFrame((tick) => Msg.Ticked({ timeSec: tick.timeSec })),
        ],
        view: (h, xPos) => h.scene().children(h.mesh.sphere().id('orb').position(xPos, 0, 0)),
      })

      const t = yield* mount(Animated, {}, { width: 800, height: 600 })
      const before = t.frames().length
      assert.strictEqual(before, 1)

      yield* t.tickFrame(100)
      const frames = t.frames()
      assert.strictEqual(frames.length, before + 1)
      const last = frames.at(-1)
      assert.isDefined(last)
      // At dt=100ms, timeSec=0.1 => xPos=1.0 in column-major m[12]
      assert.isTrue(Math.abs((last?.meshes[0]?.modelMat4[12] ?? 0) - 1.0) < 1e-5)
      assert.isTrue(Math.abs((last?.timeSec ?? 0) - 0.1) < 1e-5)
    }),
  )

  it.effect(
    'Test 2: resize + tickWithoutDrain coalesces to ONE frame with resized viewport AND new transform',
    () =>
      Effect.gen(function* () {
        const Msg = UiSchema.TaggedEnum({
          Ticked: {},
        })
        const ResizeCoalesce = Silk3d.component({
          name: 'ResizeCoalesce',
          model: Schema.Finite,
          message: Msg,
        }).make({
          init: () => 0,
          update: ($) => $.model + 5,
          subscriptions: () => [Silk3dSubscription.onFrame(() => Msg.Ticked())],
          view: (h, xPos) => h.scene().children(h.mesh.box().id('mover').position(xPos, 0, 0)),
        })

        const t = yield* mount(ResizeCoalesce, {}, { width: 1280, height: 720 })
        const initialCount = t.frames().length

        // Synchronous resize queues non-tick flush M0, then tick queues UI commit M1 + tick flush M2.
        t.resize(800, 600)
        t.tickWithoutDrain(20)
        yield* t.drainMicrotasks

        const frames = t.frames()
        assert.strictEqual(frames.length, initialCount + 1)
        const latest = frames.at(-1)
        assert.isDefined(latest)
        assert.isTrue(Math.abs((latest?.aspect ?? 0) - 800 / 600) < 1e-5)
        assert.isTrue(Math.abs((latest?.meshes[0]?.modelMat4[12] ?? 0) - 5) < 1e-5)
      }),
  )

  it.effect('Test 3: on-demand FrameSource goes idle cleanly and re-arms on onFrame attach', () =>
    Effect.gen(function* () {
      const Msg = UiSchema.TaggedEnum({
        ToggleAnim: { active: Schema.Boolean },
        Ticked: {},
      })
      const ToggleScene = Silk3d.component({
        name: 'ToggleScene',
        model: Schema.Struct({ animating: Schema.Boolean, count: Schema.Finite }),
        message: Msg,
      }).make({
        init: () => ({ animating: true, count: 0 }),
        update: ($, msg) =>
          Msg.match(msg, {
            ToggleAnim: ({ active }) => ({ ...$.model, animating: active }),
            Ticked: () => ({ ...$.model, count: $.model.count + 1 }),
          }),
        subscriptions: ({ model }) => [
          model.animating && Silk3dSubscription.onFrame(() => Msg.Ticked()),
        ],
        view: (h, model) => h.scene().children(h.mesh.sphere().position(model.count, 0, 0)),
      })

      const t = yield* mount(ToggleScene, {})
      assert.isTrue(t.frameDriver.isActive())

      t.root.send(Msg.ToggleAnim({ active: false }))
      yield* t.drainMicrotasks
      assert.isFalse(t.frameDriver.isActive())

      t.root.send(Msg.ToggleAnim({ active: true }))
      yield* t.drainMicrotasks
      assert.isTrue(t.frameDriver.isActive())

      const before = t.frames().length
      yield* t.tickFrame(16)
      assert.strictEqual(t.frames().length, before + 1)
      assert.strictEqual(t.root.model()?.count, 1)
    }),
  )

  it.effect(
    'Test 10: shaderGraph async compilation retains previous active graph on error and supersedes',
    () =>
      Effect.gen(function* () {
        const Msg = UiSchema.TaggedEnum({
          SetFresnel: { fresnel: Schema.Finite },
          ShaderEvt: { status: Schema.Literals(['applied', 'superseded', 'failed']) },
        })
        const ShaderScene = Silk3d.component({
          name: 'ShaderScene',
          model: Schema.Struct({
            fresnel: Schema.Finite,
            statuses: Schema.Array(Schema.String),
          }),
          message: Msg,
        }).make({
          init: () => ({ fresnel: 2.0, statuses: [] }),
          update: ($, msg) =>
            Msg.match(msg, {
              SetFresnel: ({ fresnel }) => ({ ...$.model, fresnel }),
              ShaderEvt: ({ status }) => ({
                ...$.model,
                statuses: [...$.model.statuses, status],
              }),
            }),
          subscriptions: () => [
            Silk3dSubscription.onShaderStatus((ev) => Msg.ShaderEvt({ status: ev.status })),
          ],
          view: (h, model) =>
            h
              .scene()
              .children(
                h.shaderGraph.mood('cyber').fresnelPower(model.fresnel).pulseSpeed(1.5),
                h.prismOrb.enabled(true),
              ),
        })

        const t = yield* mount(ShaderScene, {}, { holdShaders: true })
        // Initial mount compiled Frame 1 without blocking on pending shader
        assert.isAtLeast(t.frames().length, 1)
        t.completePendingShader()
        yield* t.drainMicrotasks
        assert.strictEqual(t.engine.activeShader()?.fresnelPower, 2.0)

        // Update while held, then fail: previous active shader 2.0 must be retained
        t.root.send(Msg.SetFresnel({ fresnel: 4.5 }))
        yield* t.drainMicrotasks
        t.failPendingShader(
          Err.gfxError(new Err.ShaderCompileFailed({ stage: 'pipeline', detail: 'err' })),
        )
        yield* t.drainMicrotasks
        assert.strictEqual(t.engine.activeShader()?.fresnelPower, 2.0)
        assert.isTrue(t.root.model()?.statuses.includes('failed'))

        // Rapid updates supersede the earlier compile without blocking frames
        t.root.send(Msg.SetFresnel({ fresnel: 3.1 }))
        yield* t.drainMicrotasks
        t.root.send(Msg.SetFresnel({ fresnel: 3.8 }))
        yield* t.drainMicrotasks
        t.completePendingShader()
        yield* t.drainMicrotasks
        assert.strictEqual(t.engine.activeShader()?.fresnelPower, 3.8)
      }),
  )

  it.effect('Test 11: emitDeviceLost notifies onDeviceLost while normal scope close does not', () =>
    Effect.gen(function* () {
      const Msg = UiSchema.TaggedEnum({
        Lost: { reason: Schema.String },
      })
      const lostReasons: Array<string> = []
      const Watcher = Silk3d.component({
        name: 'LostWatcher',
        model: Schema.Finite,
        message: Msg,
      }).make({
        init: () => 0,
        update: ($, msg) => {
          lostReasons.push(msg.reason)
          return $.model + 1
        },
        subscriptions: () => [
          Silk3dSubscription.onDeviceLost((err) => Msg.Lost({ reason: err.reason })),
        ],
        view: (h) => h.scene().children(h.mesh.sphere()),
      })

      const innerScope = Scope.makeUnsafe()
      const t1 = yield* mount(Watcher, {}).pipe(Effect.provideService(Scope.Scope, innerScope))
      yield* Scope.close(innerScope, Exit.void)
      assert.strictEqual(lostReasons.length, 0)
      assert.isTrue(t1.engine.stats().disposed)

      const t2 = yield* mount(Watcher, {})
      t2.emitDeviceLost('unknown', 'adapter reset')
      yield* t2.drainMicrotasks
      assert.deepStrictEqual(lostReasons, ['unknown'])
    }),
  )

  it.effect(
    'Test 12: dynamically spawning nested h.group preserves scene root and all existing meshes',
    () =>
      Effect.gen(function* () {
        const Msg = UiSchema.TaggedEnum({
          Spawn: {},
        })
        const DynamicScene = Silk3d.component({
          name: 'DynamicGroupScene',
          model: Schema.Finite,
          message: Msg,
        }).make({
          init: () => 0,
          update: ($) => $.model + 1,
          view: (h, count) =>
            h.scene().children(
              h.mesh.cylinder().id('stage').position(0, 0, 0),
              ...Array.from({ length: count }, (_, idx) =>
                h.group
                  .key(`group-${idx}`)
                  .id(`group-${idx}`)
                  .position(idx + 1, 0.5, 0)
                  .children(
                    h.mesh.sphere().id(`sphere-${idx}`),
                    h.mesh.box().id(`box-${idx}`).position(0, 0.8, 0),
                  ),
              ),
            ),
        })

        const t = yield* mount(DynamicScene, {})
        assert.strictEqual(t.lastFrame()?.meshes.length, 1)

        t.root.send(Msg.Spawn())
        yield* t.drainMicrotasks
        assert.strictEqual(t.lastFrame()?.meshes.length, 3)

        t.root.send(Msg.Spawn())
        yield* t.drainMicrotasks
        assert.strictEqual(t.lastFrame()?.meshes.length, 5)
      }),
  )

  it.effect(
    'Test 13: paintSnapshot freezes live ticks on historical scene and resumeLive restores live updates',
    () =>
      Effect.gen(function* () {
        const Msg = UiSchema.TaggedEnum({
          Ticked: { timeSec: Schema.Finite },
        })
        const renderView = (h: Silk3d.H<typeof Msg.Type>, xPos: number, extraCount: number) =>
          h.scene().children(
            h.mesh.sphere().id('live-orb').position(xPos, 0, 0),
            ...Array.from({ length: extraCount }, (_, idx) =>
              h.mesh
                .box()
                .key(`extra-${idx}`)
                .id(`extra-${idx}`)
                .position(idx + 2, 0, 0),
            ),
          )

        const Animated = Silk3d.component({
          name: 'TimeTravelAnimated',
          model: Schema.Finite,
          message: Msg,
        }).make({
          init: () => 0,
          update: (_, msg) => msg.timeSec * 10,
          subscriptions: () => [
            Silk3dSubscription.onFrame((tick) => Msg.Ticked({ timeSec: tick.timeSec })),
          ],
          view: (h, xPos) => renderView(h, xPos, 0),
        })

        const t = yield* mount(Animated, {}, { width: 800, height: 600 })
        yield* t.tickFrame(100)
        assert.isTrue(Math.abs((t.lastFrame()?.meshes[0]?.modelMat4[12] ?? 0) - 1.0) < 1e-5)

        const staticHelper = Silk3d.makeStaticHelper<typeof Msg.Type>()
        const snapshotRoot = SceneTree.materializeViewNode(renderView(staticHelper, -3.5, 2))
        t.paintSnapshot(snapshotRoot, 0.25)

        const countAtPause = t.frames().length
        assert.strictEqual(t.lastFrame()?.meshes.length, 3)
        assert.isTrue(Math.abs((t.lastFrame()?.meshes[0]?.modelMat4[12] ?? 0) - -3.5) < 1e-5)

        // Live ticks advance the model in the background without overwriting the painted snapshot
        yield* t.tickFrame(100)
        assert.strictEqual(t.frames().length, countAtPause)
        assert.isTrue(Math.abs((t.root.model() ?? 0) - 2.0) < 1e-5)

        t.resumeLive()
        yield* t.drainMicrotasks
        assert.strictEqual(t.frames().length, countAtPause + 1)
        assert.strictEqual(t.lastFrame()?.meshes.length, 1)
        assert.isTrue(Math.abs((t.lastFrame()?.meshes[0]?.modelMat4[12] ?? 0) - 2.0) < 1e-5)
      }),
  )
})
