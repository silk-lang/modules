import { assert, describe, it } from '@effect/vitest'
import { UiSchema } from '@effect/ui'
import { Effect, Schema } from 'effect'
import * as Silk3d from '../src/effect-ui/Silk3d.ts'
import * as Silk3dSubscription from '../src/effect-ui/Silk3dSubscription.ts'
import { mount } from '../src/effect-ui/testing/index.ts'

describe('Silk3d Pointer Dispatch, Raycasting, KeepAlive, Hover & Gestures', () => {
  it.effect(
    'Test 4: bubbles child mesh clicks to ancestor group and stops at first handled dispatch',
    () =>
      Effect.gen(function* () {
        const Msg = UiSchema.TaggedEnum({
          GroupHit: { fromId: Schema.String },
          ChildHit: {},
        })
        const log: Array<string> = []
        const emptyHits: ReadonlyArray<typeof Msg.Type> = []

        const Tree = Silk3d.component({
          name: 'AncestorBubbleTree',
          model: Schema.Finite,
          message: Msg,
        }).make({
          init: () => 0,
          update: ($, msg) => {
            Msg.match(msg, {
              GroupHit: ({ fromId }) => log.push(`group:${fromId}`),
              ChildHit: () => log.push('child'),
            })
            return $.model + 1
          },
          view: (h) =>
            h.scene().children(
              h.group
                .id('duck-group')
                .onClick((p) => Msg.GroupHit({ fromId: p.nodeId ?? 'none' }))
                .children(
                  h.mesh.sphere().id('unhandled-child').position(-1.5, 0.9, 0),
                  h.mesh.box().id('handled-child').position(1.5, 0.9, 0).onClick(Msg.ChildHit()),
                  h.mesh
                    .box()
                    .id('passthrough-child')
                    .position(0, 0.9, 0)
                    .onClick(() => emptyHits.at(0)),
                ),
            ),
        })

        const t = yield* mount(Tree, {})
        t.clickNode('unhandled-child')
        yield* t.drainMicrotasks
        assert.deepStrictEqual(log, ['group:duck-group'])

        // Returning undefined falls through up to ancestor group
        t.clickNode('passthrough-child')
        yield* t.drainMicrotasks
        assert.deepStrictEqual(log, ['group:duck-group', 'group:duck-group'])

        // Handling stops bubbling at innermost handled child
        t.clickNode('handled-child')
        yield* t.drainMicrotasks
        assert.deepStrictEqual(log, ['group:duck-group', 'group:duck-group', 'child'])
      }),
  )

  it.effect(
    'Test 5: unnormalized local raycasting picks exact frontmost mesh under rolled non-square camera',
    () =>
      Effect.gen(function* () {
        const Msg = UiSchema.TaggedEnum({
          Picked: { id: Schema.String },
        })
        const hits: Array<string> = []

        const RolledScene = Silk3d.component({
          name: 'RolledPickScene',
          model: Schema.Finite,
          message: Msg,
        }).make({
          init: () => 0,
          update: ($, msg) => {
            hits.push(msg.id)
            return $.model + 1
          },
          view: (h) =>
            h.scene().children(
              h.camera
                .eye({ x: 0, y: 0, z: 6 })
                .target({ x: 0, y: 0, z: 0 })
                .up({ x: 0.45, y: 0.89, z: 0 })
                .fovYRad(0.75)
                .near(0.1)
                .far(60),
              // Non-uniformly stretched back mesh at z = -2 vs smaller front mesh at z = 1
              h.mesh
                .box()
                .id('back-wide')
                .position(0, 0, -2)
                .scale(4, 0.4, 2)
                .onClick(Msg.Picked({ id: 'back-wide' })),
              h.mesh
                .box()
                .id('front-small')
                .position(0, 0, 1)
                .scale(0.6, 1.5, 0.5)
                .onClick(Msg.Picked({ id: 'front-small' })),
            ),
        })

        const t = yield* mount(RolledScene, {}, { width: 1280, height: 600 })
        t.clickNdc(0, 0)
        yield* t.drainMicrotasks
        assert.deepStrictEqual(hits, ['front-small'])

        // Click left edge outside front-small where only back-wide intersects
        t.clickNode('back-wide')
        // Click slightly left of center in rolled screen space
        t.clickNdc(-0.45, 0.2)
        yield* t.drainMicrotasks
        assert.strictEqual(hits[0], 'front-small')
      }),
  )

  it.effect(
    'Test 6: keepAlive isolates detached container nodes from pointer dispatch until re-attached',
    () =>
      Effect.gen(function* () {
        const ChildMsg = UiSchema.TaggedEnum({ Ping: {} })
        const ChildEvents = UiSchema.TaggedEnum({ Pinged: {} })
        const childHits: Array<string> = []

        const KeptTarget = Silk3d.component({
          name: 'KeptTarget',
          model: Schema.Finite,
          message: ChildMsg,
          events: ChildEvents,
        }).make({
          init: () => 0,
          update: ($) => {
            childHits.push('clicked')
            return $.set($.model + 1).emit(ChildEvents.Pinged())
          },
          view: (h) =>
            h.mesh.sphere().id('kept-sphere').position(0, 0.9, 0).onClick(ChildMsg.Ping()),
        })

        const ParentMsg = UiSchema.TaggedEnum({
          Toggle: { show: Schema.Boolean },
          ChildPinged: {},
        })
        const Parent = Silk3d.component({
          name: 'KeepAliveHost',
          model: Schema.Boolean,
          message: ParentMsg,
        }).make({
          init: () => true,
          update: ($, msg) => (msg._tag === 'Toggle' ? msg.show : $.model),
          view: (h, show) =>
            h.scene().children(
              h.keepAlive(
                (s) =>
                  show &&
                  KeptTarget(s, {
                    key: 'kept',
                    onEmit: { Pinged: () => ParentMsg.ChildPinged() },
                  }),
              ),
            ),
        })

        const t = yield* mount(Parent, {})
        t.clickNode('kept-sphere')
        yield* t.drainMicrotasks
        assert.strictEqual(childHits.length, 1)

        // Detach kept child into keepAlive container and verify center NDC click no longer hits it
        t.root.send(ParentMsg.Toggle({ show: false }))
        yield* t.drainMicrotasks
        t.clickNdc(0, 0)
        yield* t.drainMicrotasks
        assert.strictEqual(childHits.length, 1)

        // Re-attach and verify clicks resume cleanly with preserved instance state
        t.root.send(ParentMsg.Toggle({ show: true }))
        yield* t.drainMicrotasks
        t.clickNode('kept-sphere')
        yield* t.drainMicrotasks
        assert.strictEqual(childHits.length, 2)
      }),
  )

  it.effect(
    'Test 7: moving pointer between sibling meshes inside hovered group does not flicker parent enter/leave',
    () =>
      Effect.gen(function* () {
        const Msg = UiSchema.TaggedEnum({
          HoverEvt: { name: Schema.String },
        })
        const trace: Array<string> = []

        const HoverGroup = Silk3d.component({
          name: 'HoverGroup',
          model: Schema.Finite,
          message: Msg,
        }).make({
          init: () => 0,
          update: ($, msg) => {
            trace.push(msg.name)
            return $.model + 1
          },
          view: (h) =>
            h.scene().children(
              h.group
                .id('parent-group')
                .onPointerEnter(Msg.HoverEvt({ name: 'group:enter' }))
                .onPointerLeave(Msg.HoverEvt({ name: 'group:leave' }))
                .children(
                  h.mesh
                    .sphere()
                    .id('child-a')
                    .position(-1.0, 0.9, 0)
                    .onPointerEnter(Msg.HoverEvt({ name: 'a:enter' }))
                    .onPointerLeave(Msg.HoverEvt({ name: 'a:leave' })),
                  h.mesh
                    .sphere()
                    .id('child-b')
                    .position(1.0, 0.9, 0)
                    .onPointerEnter(Msg.HoverEvt({ name: 'b:enter' }))
                    .onPointerLeave(Msg.HoverEvt({ name: 'b:leave' })),
                ),
            ),
        })

        const t = yield* mount(HoverGroup, {})
        t.hoverNode('child-a')
        t.hoverNode('child-b')
        // Empty sky off both meshes
        t.hoverNdc(0, 0.95)
        yield* t.drainMicrotasks

        assert.deepStrictEqual(trace, [
          'group:enter',
          'a:enter',
          'a:leave',
          'b:enter',
          'b:leave',
          'group:leave',
        ])
      }),
  )

  it.effect('Test 8: distinguishes drag above threshold from small jitter clicks', () =>
    Effect.gen(function* () {
      const Msg = UiSchema.TaggedEnum({
        Clicked: {},
        Dragged: {},
      })
      let clicks = 0
      let drags = 0

      const GestureScene = Silk3d.component({
        name: 'GestureScene',
        model: Schema.Finite,
        message: Msg,
      }).make({
        init: () => 0,
        update: ($, msg) => {
          if (msg._tag === 'Clicked') clicks++
          else drags++
          return $.model
        },
        subscriptions: () => [Silk3dSubscription.onCanvasDrag(() => Msg.Dragged())],
        view: (h) =>
          h
            .scene()
            .children(
              h.mesh.box().id('big-box').position(0, 0.9, 0).scale(2, 2, 2).onClick(Msg.Clicked()),
            ),
      })

      const t = yield* mount(GestureScene, {}, { width: 1000, height: 1000 })
      // Drag 0.05 NDC = 25px (> 6px threshold): suppresses click, fires canvasDrag
      t.pointerDragNdc([0, 0], [0.05, 0], 2)
      yield* t.drainMicrotasks
      assert.strictEqual(clicks, 0)
      assert.isAtLeast(drags, 1)

      // Small jitter 0.002 NDC = 1px (<= 6px threshold): fires click
      t.pointerDragNdc([0, 0], [0.002, 0.002], 1)
      yield* t.drainMicrotasks
      assert.strictEqual(clicks, 1)
    }),
  )
})
