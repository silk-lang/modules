import { assert, describe, it } from '@effect/vitest'
import { Command, UiSchema } from '@effect/ui'
import { Effect, Redacted, Schema } from 'effect'
import * as Silk3d from '../src/effect-ui/Silk3d.ts'
import * as Silk3dCommand from '../src/effect-ui/Silk3dCommand.ts'
import { mount } from '../src/effect-ui/testing/index.ts'

describe('Silk3d Text3d Slots, Reuse, Overflow, Font Invalidation & Picking', () => {
  it.effect(
    'Test 9: allocates slots 0..7, reuses freed slots, ignores overflow, re-extrudes on LoadFontBytes & picks text AABB',
    () =>
      Effect.gen(function* () {
        const Msg = UiSchema.TaggedEnum({
          SetLabels: { labels: Schema.Array(Schema.String) },
          TextClicked: { id: Schema.String },
          ReloadFont: {},
          FontLoaded: {},
        })
        const clickedTexts: Array<string> = []
        const fakeFont = new Uint8Array(32).fill(0x42)

        const TextScene = Silk3d.component({
          name: 'TextScene',
          model: Schema.Struct({ labels: Schema.Array(Schema.String), fontLoads: Schema.Finite }),
          message: Msg,
        }).make({
          init: () => ({ labels: ['ZERO', 'ONE', 'TWO'], fontLoads: 0 }),
          update: ($, msg) =>
            Msg.match(msg, {
              SetLabels: ({ labels }) => ({ ...$.model, labels }),
              TextClicked: ({ id }) => {
                clickedTexts.push(id)
                return $.model
              },
              ReloadFont: () =>
                $.run(
                  Silk3dCommand.LoadFontBytes.make({ bytes: Redacted.make(fakeFont) }).pipe(
                    Command.map(() => Msg.FontLoaded()),
                  ),
                ),
              FontLoaded: () => ({ ...$.model, fontLoads: $.model.fontLoads + 1 }),
            }),
          view: (h, model) =>
            h.scene().children(
              model.labels.map((label, i) =>
                h.text3d
                  .key(label)
                  .id(`text-${label}`)
                  .text(label)
                  .weight(700)
                  .depth(0.3)
                  .bevel(0.02)
                  .position(i === 0 ? 0 : i * 4, i === 0 ? 0.9 : 2.5, 0)
                  .onClick(Msg.TextClicked({ id: label })),
              ),
            ),
        })

        const t = yield* mount(TextScene, {}, { initialFontLoaded: true })
        assert.strictEqual(t.engine.textSlots().size, 3)

        // Pick first extruded text3d AABB through real NDC raycast
        t.clickNode('text-ZERO')
        yield* t.drainMicrotasks
        assert.deepStrictEqual(clickedTexts, ['ZERO'])

        // Drop 'ONE' -> slot 1 clears, then adding 'THREE' reuses slot 1
        t.root.send(Msg.SetLabels({ labels: ['ZERO', 'TWO'] }))
        yield* t.drainMicrotasks
        assert.strictEqual(t.engine.textSlots().size, 2)
        assert.isUndefined(t.engine.textSlots().get(1))

        t.root.send(Msg.SetLabels({ labels: ['ZERO', 'TWO', 'THREE'] }))
        yield* t.drainMicrotasks
        assert.strictEqual(t.engine.textSlots().get(1)?.text, 'THREE')

        // Overflow beyond 8 slots stays safe: slots 0..7 intact, no crash
        t.root.send(
          Msg.SetLabels({
            labels: ['L0', 'L1', 'L2', 'L3', 'L4', 'L5', 'L6', 'L7', 'OVERFLOW8', 'OVERFLOW9'],
          }),
        )
        yield* t.drainMicrotasks
        assert.strictEqual(t.engine.textSlots().size, 8)
        assert.strictEqual(t.lastFrame()?.meshes.length, 8)

        // Reload font via LoadFontBytes Command -> fontGeneration invalidates and re-extrudes
        t.root.send(Msg.ReloadFont())
        yield* Effect.yieldNow
        yield* t.drainMicrotasks
        assert.strictEqual(t.root.model()?.fontLoads, 1)
        assert.strictEqual(t.engine.loadedFonts().length, 1)
        assert.strictEqual(t.engine.textSlots().size, 8)
      }),
  )
})
