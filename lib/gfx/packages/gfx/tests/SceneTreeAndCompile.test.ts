import { assert, describe, it } from '@effect/vitest'
import * as GfxEngine from '../src/effect/GfxEngine.ts'
import type * as PostFx from '../src/core/PostFx.ts'
import { Effect } from 'effect'
import type { NodeEventBinding } from '../src/effect-ui/PointerGesture.ts'
import * as SceneTree from '../src/effect-ui/SceneTree.ts'
import * as Silk3d from '../src/effect-ui/Silk3d.ts'
import { compileSceneTree, createTextSlotState } from '../src/effect-ui/internal/compile.ts'
import { drawCompiled, isShaderSpecEqual, toSceneView } from '../src/effect-ui/internal/compiledScene.ts'

const checkSiblings = (
  parent: SceneTree.Silk3dNode,
  expected: ReadonlyArray<SceneTree.Silk3dNode>,
): void => {
  assert.deepStrictEqual(parent.children, expected)
  for (let i = 0; i < expected.length; i++) {
    const cur = expected[i]
    if (cur === undefined) continue
    assert.strictEqual(SceneTree.nextSiblingOf(cur), expected[i + 1])
    assert.strictEqual(cur.prevSibling, expected[i - 1])
    assert.strictEqual(cur.parent, parent)
  }
}

const dummyBinding: NodeEventBinding = {
  handlers: { click: () => 'hit' },
  dispatch: () => false,
  options: {},
}

describe('SceneTree sibling pointers, ShaderSpec comparison & compiled pickables', () => {
  it('maintains O(1) prev/next sibling links across insertBefore, reparent, missing ref & removeNode', () => {
    const root = SceneTree.createRootContainer()
    const altParent = SceneTree.createNode('group')
    const a = SceneTree.createNode('mesh')
    const b = SceneTree.createNode('mesh')
    const c = SceneTree.createNode('mesh')
    const d = SceneTree.createNode('mesh')
    const orphan = SceneTree.createNode('mesh')

    SceneTree.insertBefore(root, c)
    checkSiblings(root, [c])

    SceneTree.insertBefore(root, a, c)
    checkSiblings(root, [a, c])

    SceneTree.insertBefore(root, b, c)
    checkSiblings(root, [a, b, c])

    SceneTree.insertBefore(root, d, orphan)
    checkSiblings(root, [a, b, c, d])

    SceneTree.removeNode(b)
    assert.strictEqual(b.parent, undefined)
    assert.strictEqual(SceneTree.nextSiblingOf(b), undefined)
    assert.strictEqual(b.prevSibling, undefined)
    checkSiblings(root, [a, c, d])

    SceneTree.insertBefore(altParent, c)
    checkSiblings(root, [a, d])
    checkSiblings(altParent, [c])

    SceneTree.removeNode(a)
    checkSiblings(root, [d])
    SceneTree.removeNode(d)
    checkSiblings(root, [])
  })

  it('compares ShaderGraphSpec values field-by-field', () => {
    const baseSpec: PostFx.ShaderGraphSpec = {
      mood: 'cyber',
      fresnelPower: 2.2,
      pulseSpeed: 1.5,
      waveScale: 10,
      rimBoost: 3.4,
      coreFloor: 0.16,
      metallic: 0.88,
      roughness: 0.14,
      baseColor: { x: 0.1, y: 0.2, z: 0.3 },
      rimColor: { x: 0.4, y: 0.5, z: 0.6 },
      coreColor: { x: 0.7, y: 0.8, z: 0.9 },
      customWgsl: 'fn custom() {}',
    }
    const cloneSpec: PostFx.ShaderGraphSpec = {
      ...baseSpec,
      baseColor: { x: 0.1, y: 0.2, z: 0.3 },
      rimColor: { x: 0.4, y: 0.5, z: 0.6 },
      coreColor: { x: 0.7, y: 0.8, z: 0.9 },
    }
    const noSpecs: ReadonlyArray<PostFx.ShaderGraphSpec> = []
    const unsetSpec = noSpecs.at(0)
    assert.isTrue(isShaderSpecEqual(unsetSpec, unsetSpec))
    assert.isFalse(isShaderSpecEqual(baseSpec, unsetSpec))
    assert.isFalse(isShaderSpecEqual(unsetSpec, baseSpec))
    assert.isTrue(isShaderSpecEqual(baseSpec, baseSpec))
    assert.isTrue(isShaderSpecEqual(baseSpec, cloneSpec))
    assert.isFalse(isShaderSpecEqual(baseSpec, { ...cloneSpec, mood: 'solar' }))
    assert.isFalse(isShaderSpecEqual(baseSpec, { ...cloneSpec, pulseSpeed: 2.0 }))
    assert.isFalse(
      isShaderSpecEqual(baseSpec, { ...cloneSpec, customWgsl: noSpecs.at(0)?.customWgsl }),
    )
    assert.isFalse(
      isShaderSpecEqual(baseSpec, { ...cloneSpec, rimColor: { x: 0.4, y: 0.5, z: 0.61 } }),
    )
  })

  const pickEngine = GfxEngine.createTestEngine()
  it.layer(pickEngine.layer)('pickables', (sub) => {
    sub.effect('skips unbound subtrees and collects bound leaf candidates with ancestors', () =>
      Effect.gen(function* () {
        const engine = yield* GfxEngine.GfxEngine
        const textState = createTextSlotState()

        const root = SceneTree.createRootContainer()
        const scene = SceneTree.createNode('scene')
        const unboundMesh = SceneTree.createNode('mesh')
        unboundMesh.props.geometry = 'box'
        const boundGroup = SceneTree.createNode('group')
        const boundChildMesh = SceneTree.createNode('mesh')
        boundChildMesh.props.geometry = 'sphere'
        const suppressedChild = SceneTree.createNode('mesh')
        suppressedChild.props.geometry = 'cone'
        suppressedChild.props.pickable = false
        const boundOrb = SceneTree.createNode('prismOrb')

        SceneTree.insertBefore(root, scene)
        SceneTree.insertBefore(scene, unboundMesh)
        SceneTree.insertBefore(scene, boundGroup)
        SceneTree.insertBefore(boundGroup, boundChildMesh)
        SceneTree.insertBefore(boundGroup, suppressedChild)
        SceneTree.insertBefore(scene, boundOrb)

        const bindings = new WeakMap<SceneTree.Silk3dNode, NodeEventBinding>()
        const compiledUnbound = compileSceneTree(root, textState, engine, bindings)
        assert.strictEqual(compiledUnbound.pickables.length, 0)
        assert.strictEqual(compiledUnbound.instanceCount, 3)

        bindings.set(boundGroup, dummyBinding)
        bindings.set(boundOrb, dummyBinding)
        const compiledBound = compileSceneTree(root, textState, engine, bindings)
        assert.strictEqual(compiledBound.instanceCount, 3)
        assert.strictEqual(compiledBound.pickables.length, 2)
        assert.strictEqual(compiledBound.pickables[0]?.node, boundChildMesh)
        assert.deepStrictEqual(compiledBound.pickables[0]?.ancestors, [
          boundChildMesh,
          boundGroup,
          scene,
        ])
        assert.strictEqual(compiledBound.pickables[1]?.node, boundOrb)
        assert.strictEqual(compiledBound.pickables[1]?.shape, 'sphere')
      }),
    )
  })

  const trsEngine = GfxEngine.createTestEngine()
  it.layer(trsEngine.layer)('transforms', (sub) => {
    sub.effect(
      'compiles .trs(x, y, z, rx, ry, rz, scale) identically to .position().rotation().scale()',
      () =>
        Effect.gen(function* () {
          const engine = yield* GfxEngine.GfxEngine
          const h = Silk3d.makeStaticHelper()
          const root = SceneTree.materializeViewNode(
            h
              .scene()
              .children(
                h.mesh.box().position(1.5, -2, 3).rotation(0.4, -0.7, 0.25).scale(1.8),
                h.mesh.box().trs(1.5, -2, 3, 0.4, -0.7, 0.25, 1.8),
              ),
          )
          const textState = createTextSlotState()
          const compiled = compileSceneTree(root, textState, engine, new Map())
          assert.isUndefined(drawCompiled(engine, compiled, toSceneView(compiled, 0, 800, 600)))
          const meshes = trsEngine.frames().at(-1)?.meshes ?? []
          assert.strictEqual(meshes.length, 2)
          const expected = meshes[0]?.modelMat4
          const actual = meshes[1]?.modelMat4
          assert.isTrue(Math.abs((actual?.[12] ?? 0) - 1.5) <= 1e-6)
          assert.isDefined(expected)
          assert.isDefined(actual)
          for (let i = 0; i < 16; i++) {
            assert.isTrue(Math.abs((actual?.[i] ?? 0) - (expected?.[i] ?? 0)) <= 1e-6)
          }
        }),
    )
  })

  const batchEngine = GfxEngine.createTestEngine()
  it.layer(batchEngine.layer)('instances node', (sub) => {
    sub.effect('draws its instances and runs its writer only for a new one', () =>
      Effect.gen(function* () {
        const engine = yield* GfxEngine.GfxEngine
        const h = Silk3d.makeStaticHelper()
        const textState = createTextSlotState()
        let calls = 0
        const lineUp =
          (step: number): Silk3d.TransformWriter =>
          (out, count) => {
            calls++
            for (let i = 0; i < count; i++) out[i * Silk3d.TRANSFORM_FLOATS] = i * step
          }
        const draw = (root: SceneTree.Silk3dNode) => {
          const compiled = compileSceneTree(root, textState, engine)
          assert.isUndefined(drawCompiled(engine, compiled, toSceneView(compiled, 0, 800, 600)))
          return batchEngine.frames().at(-1)?.meshes ?? []
        }
        const xs = (meshes: ReturnType<typeof draw>) => meshes.map((m) => m.modelMat4[12])
        const batch = h.instances.count(3).geometry(['box', 'sphere'])
        const first = lineUp(2)
        const scene = (write: Silk3d.TransformWriter, shift: number) =>
          SceneTree.materializeViewNode(
            h
              .scene()
              .children(
                h.mesh.cone().position(9, 0, 0),
                h.group().position(shift, 0, 0).children(batch.transforms(write)),
              ),
          )

        const root = scene(first, 0)
        const drawn = draw(root)
        assert.deepStrictEqual(
          drawn.map((m) => m.geometry),
          ['cone', 'box', 'sphere', 'box'],
        )
        assert.deepStrictEqual(xs(drawn), [9, 0, 2, 4])
        assert.strictEqual(calls, 1)

        // The same tree, compiled again: nothing about it is new, so the engine is told nothing.
        const table = engine.instances
        const setSpec = table.set
        let sets = 0
        Object.assign(table, {
          set: (index: number, spec: Parameters<typeof setSpec>[1]) => {
            sets++
            return setSpec(index, spec)
          },
        })
        assert.deepStrictEqual(xs(draw(root)), [9, 0, 2, 4])
        assert.strictEqual(calls, 1)
        assert.strictEqual(sets, 0)

        const batchNode = root.children[0]?.children[1]?.children[0]
        assert.isDefined(batchNode)
        if (batchNode !== undefined) batchNode.props.transforms = lineUp(3)
        assert.deepStrictEqual(xs(draw(root)), [9, 0, 3, 6])
        assert.strictEqual(calls, 2)

        // A parent that moves shifts every instance.
        assert.deepStrictEqual(xs(draw(scene(first, 10))), [9, 10, 12, 14])
      }),
    )
  })
})
