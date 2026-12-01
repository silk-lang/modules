import { assert, describe, it } from 'vitest'
import * as Camera from '../src/core/Camera.ts'
import * as Err from '../src/core/Error.ts'
import * as FramePacket from '../src/core/FramePacket.ts'
import * as Light from '../src/core/Light.ts'
import * as Mat4 from '../src/core/Mat4.ts'
import * as Material from '../src/core/Material.ts'
import * as PostFx from '../src/core/PostFx.ts'
import type * as SceneFrame from '../src/core/SceneFrame.ts'
import * as Transform from '../src/core/Transform.ts'
import * as Vec3 from '../src/core/Vec3.ts'

const fixedBaseFrame = (overrides: Partial<SceneFrame.SceneFrame> = {}): SceneFrame.SceneFrame => ({
  mood: 'cyber',
  timeSec: 1.25,
  aspect: 16 / 9,
  camera: Camera.defaultCamera,
  sun: Light.defaultSunLight,
  postfx: PostFx.defaultPostFx,
  prismOrb: PostFx.defaultPrismOrb,
  meshes: [
    {
      geometry: 'sphere',
      unlit: false,
      modelMat4: Transform.fromTrs({ x: 1, y: 2, z: -3 }, { x: 0.2, y: 0.4, z: 0.1 }, Vec3.one),
      material: Material.glossy({ r: 0.9, g: 0.7, b: 0.1, a: 1 }),
    },
  ],
  lights: [
    Light.makePointLight(
      { x: -2, y: 3, z: 1 },
      { x: 1, y: 0.2, z: 0.8 },
      {
        intensity: 2.5,
        range: 5,
        showOrb: true,
        orbRadius: 0.08,
      },
    ),
  ],
  ...overrides,
})

const expectInvalidPacket = (result: unknown): void => {
  assert.isTrue(result instanceof Err.GfxError)
  if (result instanceof Err.GfxError) {
    assert.strictEqual(result.reason._tag, 'InvalidScenePacket')
  }
}

const expectOk = <T>(result: T | Err.GfxError): T => {
  if (result instanceof Err.GfxError) throw result
  return result
}

const meshWithAtten = (d: number): SceneFrame.SceneFrame =>
  fixedBaseFrame({
    meshes: [
      {
        geometry: 'sphere',
        modelMat4: Mat4.identity,
        material: { ...Material.defaultMaterial, attenuationDistance: d },
      },
    ],
  })

describe('FramePacket Binary ABI v1 & Camera Canonicalization', () => {
  it('enforces exact 16-byte-aligned constants and 46560B cap', () => {
    assert.strictEqual(FramePacket.MAGIC, 0x44334b53)
    assert.strictEqual(FramePacket.VERSION, 1)
    assert.strictEqual(FramePacket.HEADER_BYTES, 352)
    assert.strictEqual(FramePacket.MESH_STRIDE, 176)
    assert.strictEqual(FramePacket.LIGHT_STRIDE, 48)
    assert.strictEqual(FramePacket.TEXT_METRICS_BYTES, 32)
    assert.strictEqual(FramePacket.MAX_MESHES, 256)
    assert.strictEqual(FramePacket.MAX_LIGHTS, 24)
    assert.strictEqual(FramePacket.MAX_PACKET_BYTES, 46560)
  })

  it('encodes exact golden byte layout and round-trips through decode', () => {
    const frame = fixedBaseFrame({
      prismOrb: {
        enabled: true,
        modelMat4: Transform.fromTrs({ x: 0, y: 3, z: 0 }, Vec3.zero, Vec3.splat(0.6)),
      },
      meshes: [
        {
          geometry: 'box',
          unlit: false,
          modelMat4: Transform.fromTrs({ x: 0, y: 0.5, z: 0 }, Vec3.zero, { x: 2, y: 1, z: 1 }),
          material: Material.glass(
            { r: 0.2, g: 0.9, b: 0.7, a: 1 },
            { x: 0.1, y: 0.8, z: 0.5 },
            1.5,
          ),
        },
        {
          geometry: 'text3d',
          textSlot: 3,
          unlit: true,
          modelMat4: Mat4.identity,
          material: Material.defaultMaterial,
        },
      ],
    })

    const encoded = expectOk(FramePacket.encode(frame))
    assert.strictEqual(encoded.byteLength, 352 + 2 * 176 + 1 * 48)

    const view = new DataView(encoded.buffer, encoded.byteOffset, encoded.byteLength)
    assert.strictEqual(view.getUint32(0, true), 0x44334b53)
    assert.strictEqual(view.getUint32(4, true), 1)
    assert.strictEqual(view.getUint32(8, true), encoded.byteLength)
    assert.strictEqual(view.getUint32(12, true), 352)
    assert.strictEqual(view.getUint32(16, true), 2)
    assert.strictEqual(view.getUint32(20, true), 176)
    assert.strictEqual(view.getUint32(24, true), 1)
    assert.strictEqual(view.getUint32(28, true), 48)
    assert.strictEqual(view.getUint32(352 + 4, true), FramePacket.ABSENT_TEXT_SLOT)
    assert.strictEqual(view.getUint32(352 + 176 + 0, true), 6)
    assert.strictEqual(view.getUint32(352 + 176 + 4, true), 3)
    assert.strictEqual(view.getUint32(352 + 176 + 8, true), 1)
    assert.strictEqual(view.getFloat32(352 + 176 + 156, true), 0)

    const decoded = expectOk(FramePacket.decode(encoded))
    assert.strictEqual(decoded.meshes.length, 2)
    assert.strictEqual(decoded.lights.length, 1)
    assert.strictEqual(decoded.mood, 'cyber')
    assert.isTrue(decoded.prismOrb?.enabled)
    assert.isTrue(Math.abs((decoded.meshes[0]?.material.attenuationDistance ?? 0) - 1.5) < 1e-5)
    assert.strictEqual(decoded.meshes[1]?.material.attenuationDistance, Number.POSITIVE_INFINITY)
    assert.strictEqual(decoded.meshes[1]?.textSlot, 3)

    const sunLen = Vec3.length(decoded.sun.directionToLight)
    assert.isTrue(Math.abs(sunLen - 1) < 1e-5)
  })

  it('defaults optional mood and prismOrb cleanly', () => {
    const minimal: SceneFrame.SceneFrame = {
      timeSec: 0.5,
      aspect: 16 / 9,
      camera: Camera.defaultCamera,
      sun: Light.defaultSunLight,
      postfx: PostFx.defaultPostFx,
      meshes: [],
      lights: [],
    }
    const encoded = expectOk(FramePacket.encode(minimal))
    const decoded = expectOk(FramePacket.decode(encoded))
    assert.strictEqual(decoded.mood, 'cyber')
    assert.strictEqual(decoded.prismOrb?.enabled, false)
  })

  it('enforces f32 attenuationDistance sentinel guard against underflow and overflow', () => {
    for (const bad of [0, -1, Number.NaN, 1e-50, 1e40]) {
      expectInvalidPacket(FramePacket.encode(meshWithAtten(bad)))
    }

    const okBytes = expectOk(FramePacket.encode(meshWithAtten(0.25)))
    const decoded = expectOk(FramePacket.decode(okBytes))
    assert.strictEqual(decoded.meshes[0]?.material.attenuationDistance, 0.25)
  })

  it('validates canonical f32 camera bounds, collinearity, and f32 precision collapse', () => {
    const invalidCases: ReadonlyArray<{ readonly cam: Camera.Camera; readonly aspect: number }> = [
      { cam: { ...Camera.defaultCamera, near: 0 }, aspect: 1.5 },
      { cam: { ...Camera.defaultCamera, near: 5, far: 5 }, aspect: 1.5 },
      { cam: { ...Camera.defaultCamera, fovYRad: 0.01 }, aspect: 1.5 },
      { cam: { ...Camera.defaultCamera, fovYRad: Math.PI }, aspect: 1.5 },
      { cam: Camera.defaultCamera, aspect: 0.0005 },
      {
        cam: {
          ...Camera.defaultCamera,
          eye: { x: 0, y: 0, z: 0 },
          target: { x: 0, y: 1e-40, z: 0 },
        },
        aspect: 1.5,
      },
      {
        cam: {
          ...Camera.defaultCamera,
          eye: { x: 0, y: 5, z: 0 },
          target: { x: 0, y: 0, z: 0 },
          up: { x: 0, y: 1, z: 0 },
        },
        aspect: 1.5,
      },
      {
        cam: { ...Camera.defaultCamera, eye: { x: Number.NaN, y: 1, z: 2 } },
        aspect: 1.5,
      },
    ]

    for (const item of invalidCases) {
      expectInvalidPacket(Camera.canonicalize(item.cam, item.aspect))
    }

    const canonical = expectOk(
      Camera.canonicalize(
        {
          eye: { x: 2, y: 3, z: 6 },
          target: { x: 0, y: 0.5, z: 0 },
          up: { x: 0.35, y: 0.92, z: -0.1 },
          fovYRad: 0.85,
          near: 0.1,
          far: 100,
        },
        1280 / 600,
      ),
    )
    const prod = Mat4.multiply(canonical.viewProj, canonical.invViewProj)
    for (let c = 0; c < 4; c++) {
      for (let r = 0; r < 4; r++) {
        const expected = c === r ? 1 : 0
        assert.isTrue(Math.abs((prod[c * 4 + r] ?? 0) - expected) < 1e-3)
      }
    }
  })

  it('enforces meshCount/lightCount limits and textSlot invariants', () => {
    const tooManyMeshes = fixedBaseFrame({
      meshes: Array.from({ length: FramePacket.MAX_MESHES + 1 }, () => ({
        geometry: 'sphere' as const,
        modelMat4: Mat4.identity,
        material: Material.defaultMaterial,
      })),
    })
    expectInvalidPacket(FramePacket.encode(tooManyMeshes))

    const tooManyLights = fixedBaseFrame({
      lights: Array.from({ length: FramePacket.MAX_LIGHTS + 1 }, (_, i) =>
        Light.makePointLight({ x: i, y: 1, z: 0 }, Vec3.one),
      ),
    })
    expectInvalidPacket(FramePacket.encode(tooManyLights))

    const badSlot = fixedBaseFrame({
      meshes: [
        {
          geometry: 'sphere',
          textSlot: 0,
          modelMat4: Mat4.identity,
          material: Material.defaultMaterial,
        },
      ],
    })
    expectInvalidPacket(FramePacket.encode(badSlot))
  })

  it('decodes 32-byte TextMeshMetrics and encodes 80B+ ShaderGraphSpec', () => {
    const buf = new Uint8Array(32)
    const view = new DataView(buf.buffer)
    view.setUint32(0, 1280, true)
    view.setFloat32(8, -1.5, true)
    view.setFloat32(12, -0.5, true)
    view.setFloat32(16, -0.25, true)
    view.setFloat32(20, 1.5, true)
    view.setFloat32(24, 0.5, true)
    view.setFloat32(28, 0.25, true)

    const metrics = expectOk(FramePacket.decodeTextMetrics(buf, 0))
    assert.strictEqual(metrics.triangleCount, 1280)
    assert.strictEqual(metrics.minX, -1.5)
    assert.strictEqual(metrics.maxZ, 0.25)

    const sgBytes = FramePacket.encodeShaderGraphSpec({
      mood: 'aurora',
      fresnelPower: 2.5,
      pulseSpeed: 1.8,
      customWgsl: 'fn custom() {}',
    })
    const sgView = new DataView(sgBytes.buffer)
    assert.strictEqual(sgView.getUint32(0, true), FramePacket.SHADER_GRAPH_MAGIC)
    assert.strictEqual(sgView.getUint32(12, true), 2)
    assert.strictEqual(sgView.getUint32(76, true), 'fn custom() {}'.length)
    assert.strictEqual(sgBytes.byteLength, FramePacket.SHADER_GRAPH_HEADER_BYTES + 14)
  })

  it('encodeSync zeroes all padding bytes in dirty aligned and unaligned buffers matching encode', () => {
    const frame = fixedBaseFrame({
      meshes: [
        {
          geometry: 'sphere',
          unlit: false,
          modelMat4: Transform.fromTrs({ x: 1, y: 2, z: 3 }, Vec3.zero, { x: 2, y: 2, z: 2 }),
          material: Material.glass({ r: 0.9, g: 0.95, b: 1, a: 1 }),
        },
        {
          geometry: 'box',
          unlit: true,
          modelMat4: Mat4.identity,
          material: Material.glossy({ r: 0.2, g: 0.4, b: 0.8, a: 1 }),
        },
      ],
    })
    const expected = expectOk(FramePacket.encode(frame))
    const total = expected.byteLength

    const alignedDirty = new Uint8Array(total + 16)
    alignedDirty.fill(0xaa)
    const alignedOut = expectOk(FramePacket.encodeSync(frame, alignedDirty))
    assert.deepStrictEqual(Array.from(alignedOut), Array.from(expected))

    const alignedView = new DataView(alignedOut.buffer, alignedOut.byteOffset, total)
    assert.strictEqual(alignedView.getUint32(268, true), 0)
    for (let p = 336; p < 352; p += 4) assert.strictEqual(alignedView.getUint32(p, true), 0)
    for (let mi = 0; mi < frame.meshes.length; mi++) {
      const mOff = FramePacket.HEADER_BYTES + mi * FramePacket.MESH_STRIDE
      assert.strictEqual(alignedView.getUint32(mOff + 12, true), 0)
      assert.strictEqual(alignedView.getUint32(mOff + 172, true), 0)
    }
    const lOff0 = FramePacket.HEADER_BYTES + frame.meshes.length * FramePacket.MESH_STRIDE
    assert.strictEqual(alignedView.getUint32(lOff0 + 40, true), 0)
    assert.strictEqual(alignedView.getUint32(lOff0 + 44, true), 0)

    const rawBacking = new Uint8Array(total + 8)
    rawBacking.fill(0xaa)
    const unalignedDirty = rawBacking.subarray(1)
    const unalignedOut = expectOk(FramePacket.encodeSync(frame, unalignedDirty))
    assert.deepStrictEqual(Array.from(unalignedOut), Array.from(expected))
  })

  it('Mat4.multiplyDirect, multiplyF32, and Transform.fromTrs zero-rot fast paths match full math', () => {
    const a: Mat4.Mat4 = [1, 2, 0.5, 0, -1, 3, 1.25, 0, 0.25, -2, 4, 0, 5, -3, 2, 1]
    const b: Mat4.Mat4 = [2, -0.5, 1, 0, 0.75, 1.5, -2, 0, -1, 0.25, 3, 0, -4, 6, 1, 1]
    const gotDirect = Mat4.multiplyDirect(a, b)
    const gotF32 = Mat4.multiplyF32(a, b)
    const f = Math.fround
    for (let c = 0; c < 4; c++) {
      for (let r = 0; r < 4; r++) {
        const directRef =
          (a[r] ?? 0) * (b[c * 4] ?? 0) +
          (a[4 + r] ?? 0) * (b[c * 4 + 1] ?? 0) +
          (a[8 + r] ?? 0) * (b[c * 4 + 2] ?? 0) +
          (a[12 + r] ?? 0) * (b[c * 4 + 3] ?? 0)
        assert.isTrue(Math.abs((gotDirect[c * 4 + r] ?? 0) - directRef) < 1e-12)
        const p0 = f((a[r] ?? 0) * (b[c * 4] ?? 0))
        const p1 = f((a[4 + r] ?? 0) * (b[c * 4 + 1] ?? 0))
        const p2 = f((a[8 + r] ?? 0) * (b[c * 4 + 2] ?? 0))
        const p3 = f((a[12 + r] ?? 0) * (b[c * 4 + 3] ?? 0))
        const refVal = f(f(f(p0 + p1) + p2) + p3)
        assert.strictEqual(gotF32[c * 4 + r], refVal)
      }
    }

    assert.strictEqual(Transform.fromTrs(Vec3.zero, Vec3.zero, Vec3.one), Mat4.identity)
    const zeroRotScaled = Transform.fromTrs({ x: 3, y: -2, z: 7 }, Vec3.zero, {
      x: 2,
      y: 0.5,
      z: 4,
    })
    const nearZeroRotScaled = Transform.fromTrs(
      { x: 3, y: -2, z: 7 },
      { x: 1e-12, y: 0, z: 0 },
      { x: 2, y: 0.5, z: 4 },
    )
    for (let i = 0; i < 16; i++) {
      assert.isTrue(Math.abs((zeroRotScaled[i] ?? 0) - (nearZeroRotScaled[i] ?? 0)) < 1e-9)
    }
  })

  it('writeTrsInto and encodeIntoWordsSync match reference output and reject non-finite values', () => {
    const f32Out = new Float32Array(16)
    const arrOut = Array.from({ length: 16 }, () => 0)
    const cases = [
      { p: { x: 1, y: -2, z: 3 }, r: Vec3.zero, s: { x: 2, y: 0.5, z: 4 } },
      {
        p: { x: -1.5, y: 2.25, z: 0.75 },
        r: { x: 0.35, y: -0.7, z: 1.15 },
        s: { x: 1.2, y: 0.8, z: 1.5 },
      },
    ]
    for (const tc of cases) {
      const expectedMat = Transform.fromTrs(tc.p, tc.r, tc.s)
      Transform.writeTrsInto(f32Out, tc.p, tc.r, tc.s)
      Transform.writeTrsInto(arrOut, tc.p, tc.r, tc.s)
      for (let i = 0; i < 16; i++) {
        assert.strictEqual(arrOut[i], expectedMat[i])
        assert.strictEqual(f32Out[i], Math.fround(expectedMat[i] ?? 0))
      }
    }

    const validFrame = fixedBaseFrame({
      meshes: [
        {
          geometry: 'box',
          unlit: false,
          modelMat4: Transform.fromTrs(
            { x: 1, y: 2, z: 3 },
            { x: 0.2, y: 0.4, z: -0.3 },
            Vec3.one,
          ),
          material: Material.glossy({ r: 0.2, g: 0.5, b: 0.9, a: 1 }),
        },
      ],
      lights: [
        Light.makePointLight(
          { x: 1, y: 3, z: -2 },
          { x: 1, y: 0.8, z: 0.5 },
          { intensity: 2.5, range: 10 },
        ),
      ],
    })
    const refBytes = expectOk(FramePacket.encode(validFrame))
    const totalBytes = refBytes.byteLength
    const wordOff = 7
    const wordsLen = wordOff + (totalBytes >>> 2)
    const u32 = new Uint32Array(wordsLen)
    const f32 = new Float32Array(u32.buffer)
    u32.fill(0x55555555)
    const err = FramePacket.encodeIntoWordsSync(validFrame, f32, u32, wordOff, totalBytes)
    assert.strictEqual(err, undefined)
    const gotSlice = new Uint8Array(u32.buffer, wordOff * 4, totalBytes)
    assert.deepStrictEqual(Array.from(gotSlice), Array.from(refBytes))

    const baseMesh = validFrame.meshes[0]
    if (baseMesh === undefined) throw new Error('expected baseMesh')
    const baseLight = validFrame.lights[0]
    if (baseLight === undefined) throw new Error('expected baseLight')

    for (const badVal of [
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      1e39,
    ]) {
      const badMatFrame = fixedBaseFrame({
        meshes: [
          { ...baseMesh, modelMat4: [badVal, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] },
        ],
      })
      assert.isTrue(
        FramePacket.encodeIntoWordsSync(
          badMatFrame,
          f32,
          u32,
          0,
          FramePacket.HEADER_BYTES + FramePacket.MESH_STRIDE,
        ) !== undefined,
      )

      const badMaterialFrame = fixedBaseFrame({
        meshes: [{ ...baseMesh, material: { ...baseMesh.material, metallic: badVal } }],
      })
      assert.isTrue(
        FramePacket.encodeIntoWordsSync(
          badMaterialFrame,
          f32,
          u32,
          0,
          FramePacket.HEADER_BYTES + FramePacket.MESH_STRIDE,
        ) !== undefined,
      )

      const badLightFrame = fixedBaseFrame({
        lights: [{ ...baseLight, position: { x: badVal, y: 1, z: 0 } }],
      })
      assert.isTrue(
        FramePacket.encodeIntoWordsSync(
          badLightFrame,
          f32,
          u32,
          0,
          FramePacket.HEADER_BYTES + FramePacket.LIGHT_STRIDE,
        ) !== undefined,
      )
    }
  })

  it('encodes a view as the packet of the same frame with no meshes', () => {
    const frame = fixedBaseFrame({ meshes: [] })
    const packet = expectOk(FramePacket.encodeSync(frame))
    const bytes = FramePacket.viewByteLength(frame)
    assert.strictEqual(bytes, packet.byteLength)
    const words = new Uint32Array(bytes >>> 2)
    const encodeError = FramePacket.encodeViewIntoWords(
      frame,
      new Float32Array(words.buffer),
      words,
      0,
    )
    assert.isUndefined(encodeError)
    assert.deepStrictEqual(new Uint8Array(words.buffer), new Uint8Array(packet))
  })

  it('writes the same matrix at an offset as into a matrix of its own', () => {
    const alone = new Float32Array(16)
    Transform.writeTrsScalarsInto(alone, 1, 2, -3, 0.2, 0.4, 0.1, 0.5, 0.75, 1.25)
    const table = new Float32Array(48)
    Transform.writeTrsScalarsAt(table, 16, 1, 2, -3, 0.2, 0.4, 0.1, 0.5, 0.75, 1.25)
    assert.deepStrictEqual(table.subarray(16, 32), alone)
    assert.deepStrictEqual(table.subarray(0, 16), new Float32Array(16))
  })
})
