import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { assert, describe, it } from '@effect/vitest'
import { Effect } from 'effect'
import * as Gfx from '../src/index.ts'

describe('Plain TS root (@silkui/gfx)', () => {
  it('supports data-first and data-last Vec3/Mat4 operations without Effect', () => {
    const a = Gfx.Vec3.make(1, 2, 3)
    const b = Gfx.Vec3.make(4, 5, 6)
    assert.deepStrictEqual(Gfx.Vec3.add(a, b), { x: 5, y: 7, z: 9 })
    assert.deepStrictEqual(Gfx.Vec3.add(b)(a), { x: 5, y: 7, z: 9 })
    assert.deepStrictEqual(Gfx.Vec3.scale(2)(a), { x: 2, y: 4, z: 6 })
    assert.deepStrictEqual(Gfx.Vec3.lerp(b, 0.5)(a), { x: 2.5, y: 3.5, z: 4.5 })

    const t = Gfx.Transform.fromTrs({ x: 3, y: 4, z: 5 }, Gfx.Vec3.zero, Gfx.Vec3.one)
    assert.deepStrictEqual(Gfx.Mat4.transformPoint(Gfx.Vec3.zero)(t), { x: 3, y: 4, z: 5 })
  })

  it.effect('plain Error subclasses carry _tag compatible with Effect.catchTag', () =>
    Effect.gen(function* () {
      const err = Gfx.Error.gfxError(new Gfx.Error.Disposed({ operation: 'renderFrame' }))
      assert.isTrue(err instanceof Error)
      assert.strictEqual(err._tag, 'GfxError')
      assert.strictEqual(err.reason._tag, 'Disposed')
      assert.strictEqual(err.cause, err.reason)

      const recovered = yield* Effect.fail(err).pipe(
        Effect.catchTag('GfxError', (e) => Effect.succeed(e.reason._tag)),
      )
      assert.strictEqual(recovered, 'Disposed')
    }),
  )

  it('resolves bundled gfx-scene.wasm via defaultWasmUrl()', () => {
    const wasmPath = fileURLToPath(Gfx.defaultWasmUrl())
    assert.isTrue(existsSync(wasmPath))
    const bytes = readFileSync(wasmPath)
    assert.strictEqual(bytes[0], 0x00)
    assert.strictEqual(bytes[1], 0x61)
    assert.strictEqual(bytes[2], 0x73)
    assert.strictEqual(bytes[3], 0x6d)
  })
})
