import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { brotliCompressSync } from 'node:zlib'
import { assert, describe, it } from '@effect/vitest'
import { vi } from 'vitest'
import * as Err from '../src/core/Error.ts'
import * as WasmHost from '../src/engine/WasmHost.ts'
import {
  type CustomMeshHandle,
  type GfxScene,
  InvalidScenePacketError,
  type SurfaceHandle,
  UnsupportedProfileError,
  UnsupportedSvgExtrusionFeatureError,
  instantiate,
} from '../src/generated/index.ts'
import * as Gfx from '../src/index.ts'

const MIB = 1024 * 1024

const createStubWebGpuImports = (): Record<string, (...args: ReadonlyArray<unknown>) => unknown> =>
  new Proxy<Record<string, (...args: ReadonlyArray<unknown>) => unknown>>(
    {},
    {
      get: (_target, prop) => {
        const name = String(prop)
        if (name === 'wgpuInstanceRequestAdapter' || name === 'wgpuDeviceGetLostFuture') {
          return () => 0n
        }
        if (name === 'wgpuCreateInstance' || name === 'wgpuInstanceCreateSurface') {
          return () => 1
        }
        return () => 0
      },
    },
  )

const mathImportMap = {
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  hypot: Math.hypot,
  pow: Math.pow,
  exp: Math.exp,
  log: Math.log,
  atan2: Math.atan2,
  acos: Math.acos,
  asin: Math.asin,
}

const expectGfxReasonTag = (fn: () => unknown, expectedTag: Err.GfxErrorReason['_tag']): void => {
  let caught: unknown
  try {
    fn()
  } catch (err) {
    caught = err
  }
  assert.isDefined(caught)
  assert.isTrue(Err.isGfxError(caught))
  if (Err.isGfxError(caught)) {
    assert.strictEqual(caught.reason._tag, expectedTag)
  }
}

describe('Milestone 2: Planar Tessellation, Shaped Text, SVG Extrusion & Sparse PBR', () => {
  it('maps M2 bindgen errors and reactor code -16 to UnsupportedSvgExtrusionFeature', () => {
    const mapped = WasmHost.mapBindgenError(
      'extrudeSvg',
      new UnsupportedSvgExtrusionFeatureError({
        feature: 'filter',
        detail: 'SVG <filter> cannot extrude without fallbackPlane=true',
      }),
    )
    assert.strictEqual(mapped.reason._tag, 'UnsupportedSvgExtrusionFeature')
    if (mapped.reason._tag === 'UnsupportedSvgExtrusionFeature') {
      assert.strictEqual(mapped.reason.feature, 'filter')
      assert.strictEqual(
        mapped.reason.detail,
        'SVG <filter> cannot extrude without fallbackPlane=true',
      )
    }

    const fromCode = Err.mapReactorCode('extrudeSvg', -16)
    assert.strictEqual(fromCode.reason._tag, 'UnsupportedSvgExtrusionFeature')
  })

  it('keeps M2 WASM profiles within budgets and validates core profile/packet guards', async () => {
    const corePath = fileURLToPath(Gfx.defaultWasmUrl('core'))
    const fullPath = fileURLToPath(Gfx.defaultWasmUrl('full'))
    assert.isTrue(existsSync(corePath))
    assert.isTrue(existsSync(fullPath))

    const coreBytes = new Uint8Array(readFileSync(corePath))
    const fullBytes = new Uint8Array(readFileSync(fullPath))
    const fullBrotli = brotliCompressSync(fullBytes)

    assert.isAtMost(coreBytes.byteLength, 1 * MIB)
    assert.isAtMost(fullBytes.byteLength, 14 * MIB)
    assert.isAtMost(fullBrotli.byteLength, Math.floor(3.8 * MIB))

    for (const bytes of [coreBytes, fullBytes]) {
      const mod = new WebAssembly.Module(bytes)
      const imports = WebAssembly.Module.imports(mod)
      for (const imp of imports) {
        assert.isTrue(
          imp.module === 'webgpu' || imp.module === 'math',
          `disallowed import "${imp.module}#${imp.name}"`,
        )
      }
    }

    const mod = await instantiate(coreBytes, {
      extraImports: {
        webgpu: createStubWebGpuImports(),
        math: mathImportMap,
      },
    })
    let scene: GfxScene | undefined
    try {
      scene = mod.GfxScene.create(128, 128, '#m2-core', 23n)

      // Empty sparse draw list succeeds in core profile.
      scene.setSparseDraws([])

      const dummyMesh: CustomMeshHandle = {
        engineId: 23n,
        slot: 0,
        generation: 1,
        deviceGeneration: 1n,
      }
      const foreignMesh: CustomMeshHandle = {
        engineId: 999n,
        slot: 0,
        generation: 1,
        deviceGeneration: 1n,
      }
      const dummySurface: SurfaceHandle = {
        engineId: 23n,
        slot: 0,
        generation: 1,
        deviceGeneration: 1n,
      }
      const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]

      const profileGatedOps: ReadonlyArray<[string, () => unknown]> = [
        [
          'extrudeShapedText',
          () =>
            scene!.extrudeShapedText('Hi', {
              family: '',
              fontSizePx: 24,
              maxWidthPx: 0,
              rtl: false,
              weight: 400,
              depth: 0.15,
              bevelSize: 0.01,
              bevelSegments: 1,
              scale: 0.02,
              variations: [],
            }),
        ],
        [
          'extrudeUiSurface',
          () =>
            scene!.extrudeUiSurface(dummySurface, {
              depth: 0.15,
              bevelSize: 0.01,
              bevelSegments: 1,
              scale: 0.02,
              timeSec: 0,
            }),
        ],
        [
          'extrudeSvg',
          () =>
            scene!.extrudeSvg(new Uint8Array([60, 115, 118, 103, 47, 62]), {
              mode: 'SecureStatic',
              width: 64,
              height: 64,
              depth: 0.15,
              bevelSize: 0.01,
              bevelSegments: 1,
              scale: 0.02,
              fallbackPlane: false,
            }),
        ],
        [
          'setSparseDraws(albedoSurface)',
          () =>
            scene!.setSparseDraws([
              {
                mesh: dummyMesh,
                albedoSurface: dummySurface,
                premultipliedAlbedo: false,
                modelMat4: identity,
                material: Gfx.Material.defaultMaterial,
                doubleSided: false,
                castShadows: false,
                unlit: false,
                transparent: false,
              },
            ]),
        ],
      ]

      for (const [opName, invoke] of profileGatedOps) {
        let rawErr: unknown
        try {
          invoke()
        } catch (err) {
          rawErr = err
        }
        assert.isTrue(
          rawErr instanceof UnsupportedProfileError,
          `${opName} should throw UnsupportedProfileError on core WASM`,
        )
        const wrapped = WasmHost.mapBindgenError(opName, rawErr)
        assert.strictEqual(wrapped.reason._tag, 'UnsupportedProfile')
      }

      // Empty or misaligned vertex/index buffers reject cleanly with InvalidScenePacketError.
      const packetRejects: ReadonlyArray<[string, () => unknown]> = [
        ['empty vertex buffer', () => scene!.createCustomMesh(new Uint8Array(0), new Uint8Array(12))],
        ['misaligned vertex buffer', () => scene!.createCustomMesh(new Uint8Array(16), new Uint8Array(12))],
        ['misaligned index buffer', () => scene!.createCustomMesh(new Uint8Array(48 * 3), new Uint8Array(8))],
        ['foreign CustomMeshHandle destroy', () => scene!.destroyCustomMesh(foreignMesh)],
      ]
      for (const [label, invoke] of packetRejects) {
        let rawErr: unknown
        try {
          invoke()
        } catch (err) {
          rawErr = err
        }
        assert.isTrue(
          rawErr instanceof InvalidScenePacketError,
          `${label} should throw InvalidScenePacketError`,
        )
      }
    } finally {
      scene?.dispose()
      mod.dispose()
    }
  }, 60_000)

  it('encodes custom mesh buffers, UTF-8 SVG markup, and enforces foreign handle guards before WASM', async () => {
    const createSpy = vi.fn(
      (vBytes: Uint8Array, iBytes: Uint8Array): CustomMeshHandle => ({
        engineId: 77n,
        slot: Math.round(vBytes.byteLength / 48),
        generation: Math.round(iBytes.byteLength / 12),
        deviceGeneration: 1n,
      }),
    )
    const destroySpy = vi.fn()
    const sparseSpy = vi.fn()
    const uiCreateSpy = vi.fn(
      (_w: number, _h: number): SurfaceHandle => ({
        engineId: 77n,
        slot: 4,
        generation: 1,
        deviceGeneration: 1n,
      }),
    )
    const uiExtrudeSpy = vi.fn(
      (_surface: SurfaceHandle, _opts: Gfx.UiSurfaceExtrudeOptions): Gfx.ShapedTextMeshResult => ({
        mesh: { engineId: 77n, slot: 5, generation: 1, deviceGeneration: 1n },
        triangleCount: 120,
        minX: -1,
        minY: -1,
        minZ: -0.1,
        maxX: 1,
        maxY: 1,
        maxZ: 0.1,
        glyphCount: 12,
        lineCount: 2,
        nonOutlineGlyphCount: 0,
      }),
    )
    const svgSpy = vi.fn(
      (_markup: Uint8Array, _opts: Gfx.SvgExtrudeOptions): Gfx.SvgExtrudeMeshResult => ({
        mesh: { engineId: 77n, slot: 2, generation: 1, deviceGeneration: 1n },
        triangleCount: 2,
        minX: -1,
        minY: -1,
        minZ: -0.1,
        maxX: 1,
        maxY: 1,
        maxZ: 0.1,
        fellBackToPlane: false,
        unsupportedFeature: undefined,
      }),
    )

    const fakeHost: WasmHost.WasmHostHandle = {
      engineId: 77n,
      canvasSelector: '#m2-guard',
      gpuHost: { idle: async () => {} } as unknown as WasmHost.WasmHostHandle['gpuHost'],
      mod: { dispose: vi.fn() } as unknown as WasmHost.WasmHostHandle['mod'],
      scene: {
        poll: () => 1,
        dispose: vi.fn(),
        createCustomMesh: createSpy,
        destroyCustomMesh: destroySpy,
        setSparseDraws: sparseSpy,
        createUiSurface: uiCreateSpy,
        extrudeUiSurface: uiExtrudeSpy,
        extrudeSvg: svgSpy,
      } as unknown as GfxScene,
      markDisposed: vi.fn(),
      isDisposed: () => false,
    }

    const instSpy = vi.spyOn(WasmHost, 'instantiate').mockResolvedValue(fakeHost)
    try {
      const engine = await Gfx.createEngine({
        canvas: {} as HTMLCanvasElement,
        width: 128,
        height: 128,
        wasmBytes: new Uint8Array([0, 97, 115, 109]),
      })
      try {
        const verts = new Float32Array(36)
        verts[0] = -1
        verts[1] = -1
        verts[12] = 1
        verts[13] = -1
        verts[24] = 0
        verts[25] = 1
        const idxs = new Uint32Array([0, 1, 2])

        const hTyped = engine.createCustomMesh(verts, idxs)
        const hArray = engine.createCustomMesh(Array.from(verts), [0, 1, 2])
        assert.strictEqual(hTyped.slot, 3)
        assert.strictEqual(hTyped.generation, 1)
        assert.strictEqual(hArray.slot, 3)
        assert.strictEqual(createSpy.mock.calls.length, 2)
        const [v0, i0] = createSpy.mock.calls[0]!
        const [v1, i1] = createSpy.mock.calls[1]!
        assert.deepStrictEqual(v0, v1)
        assert.deepStrictEqual(i0, i1)

        // Negative or fractional indices fail cleanly before WASM.
        expectGfxReasonTag(() => engine.createCustomMesh(verts, [-1, 1, 2]), 'InvalidScenePacket')
        expectGfxReasonTag(() => engine.createCustomMesh(verts, [0.5, 1, 2]), 'InvalidScenePacket')
        assert.strictEqual(createSpy.mock.calls.length, 2)

        // String SVG markup UTF-8 encodes cleanly.
        const svgStr = '<svg xmlns="http://www.w3.org/2000/svg"><rect width="4" height="4"/></svg>'
        const svgRes = engine.extrudeSvg(svgStr, {
          mode: 'SecureStatic',
          width: 64,
          height: 64,
          depth: 0.2,
          bevelSize: 0.01,
          bevelSegments: 1,
          scale: 0.02,
          fallbackPlane: false,
        })
        assert.strictEqual(svgRes.triangleCount, 2)
        assert.strictEqual(svgSpy.mock.calls.length, 1)
        assert.deepStrictEqual(svgSpy.mock.calls[0]![0], new TextEncoder().encode(svgStr))

        // Foreign CustomMeshHandle and SurfaceHandle rejected before WASM.
        const foreignMesh: CustomMeshHandle = {
          engineId: 99n,
          slot: 1,
          generation: 1,
          deviceGeneration: 1n,
        }
        const foreignSurface: SurfaceHandle = {
          engineId: 99n,
          slot: 1,
          generation: 1,
          deviceGeneration: 1n,
        }
        const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]

        expectGfxReasonTag(() => engine.destroyCustomMesh(foreignMesh), 'InvalidScenePacket')
        expectGfxReasonTag(
          () =>
            engine.setSparseDraws([
              {
                mesh: foreignMesh,
                albedoSurface: undefined,
                premultipliedAlbedo: false,
                modelMat4: identity,
                material: Gfx.Material.defaultMaterial,
                doubleSided: false,
                castShadows: false,
                unlit: false,
                transparent: false,
              },
            ]),
          'InvalidScenePacket',
        )
        expectGfxReasonTag(
          () =>
            engine.setSparseDraws([
              {
                mesh: hTyped,
                albedoSurface: foreignSurface,
                premultipliedAlbedo: false,
                modelMat4: identity,
                material: Gfx.Material.defaultMaterial,
                doubleSided: false,
                castShadows: false,
                unlit: false,
                transparent: false,
              },
            ]),
          'InvalidSurfaceHandle',
        )
        expectGfxReasonTag(
          () =>
            engine.extrudeUiSurface(foreignSurface, {
              depth: 0.2,
              bevelSize: 0.01,
              bevelSegments: 2,
              scale: 0.02,
            }),
          'InvalidSurfaceHandle',
        )
        const localUi = engine.createUiSurface(400, 300)
        const uiRes = engine.extrudeUiSurface(localUi, {
          depth: 0.2,
          bevelSize: 0.01,
          bevelSegments: 2,
          scale: 0.02,
        })
        assert.strictEqual(uiRes.triangleCount, 120)
        assert.strictEqual(uiExtrudeSpy.mock.calls.length, 1)
        assert.strictEqual(uiExtrudeSpy.mock.calls[0]![1].timeSec, 0)
        assert.strictEqual(destroySpy.mock.calls.length, 0)
        assert.strictEqual(sparseSpy.mock.calls.length, 0)
      } finally {
        engine.dispose()
      }
    } finally {
      instSpy.mockRestore()
    }
  })
})
