import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { brotliCompressSync } from 'node:zlib'
import { assert, describe, it } from '@effect/vitest'
import { vi } from 'vitest'
import * as Err from '../src/core/Error.ts'
import * as WasmHost from '../src/engine/WasmHost.ts'
import { WebGPUHost } from '../src/engine/webgpuHost.ts'
import {
  type GfxScene,
  SurfaceCycleError,
  type SurfaceHandle,
  UiMutationFailedError,
  UnsupportedProfileError,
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

describe('Milestone 1: Multi-root UI/SVG, Frame DAG, Mode 2/3 & TS Host Guards', () => {
  it('normalizes WGPUSamplerDescriptor maxAnisotropy in WebGPUHost', () => {
    const host = new WebGPUHost({ gpu: {} as unknown as GPU })
    const normalize = (
      host as unknown as {
        normalize: (
          typeName: string,
          value: Record<string, unknown>,
          rawObj: Record<string, unknown>,
        ) => Record<string, unknown>
      }
    ).normalize.bind(host)

    assert.strictEqual(normalize('WGPUSamplerDescriptor', {}, {}).maxAnisotropy, 1)
    assert.strictEqual(normalize('WGPUSamplerDescriptor', { maxAnisotropy: 0 }, {}).maxAnisotropy, 1)
    assert.strictEqual(normalize('WGPUSamplerDescriptor', { maxAnisotropy: -5 }, {}).maxAnisotropy, 1)
    assert.strictEqual(
      normalize('WGPUSamplerDescriptor', { maxAnisotropy: Number.NaN }, {}).maxAnisotropy,
      1,
    )
    assert.strictEqual(normalize('WGPUSamplerDescriptor', { maxAnisotropy: 4 }, {}).maxAnisotropy, 4)
    assert.strictEqual(normalize('WGPUSamplerDescriptor', { maxAnisotropy: 64 }, {}).maxAnisotropy, 16)

    const loadAttachment = normalize(
      'WGPURenderPassDepthStencilAttachment',
      { depthLoadOp: 'load', depthClearValue: Number.NaN },
      {},
    )
    assert.isFalse('depthClearValue' in loadAttachment)

    const clearAttachment = normalize(
      'WGPURenderPassDepthStencilAttachment',
      { depthLoadOp: 'clear', depthClearValue: Number.NaN },
      {},
    )
    assert.strictEqual(clearAttachment.depthClearValue, 1)
  })

  it('maps M1 bindgen errors and negative reactor codes to SurfaceCycle and UiMutationFailed', () => {
    const mappedCycle = WasmHost.mapBindgenError(
      'connectSurfaces',
      new SurfaceCycleError({ detail: 'edge 2 -> 1 creates cycle' }),
    )
    assert.strictEqual(mappedCycle.reason._tag, 'SurfaceCycle')
    if (mappedCycle.reason._tag === 'SurfaceCycle') {
      assert.strictEqual(mappedCycle.reason.detail, 'edge 2 -> 1 creates cycle')
    }

    const mappedMut = WasmHost.mapBindgenError(
      'uiApplyMutations',
      new UiMutationFailedError({ mutationIndex: 7, detail: 'unknown node ID' }),
    )
    assert.strictEqual(mappedMut.reason._tag, 'UiMutationFailed')
    if (mappedMut.reason._tag === 'UiMutationFailed') {
      assert.strictEqual(mappedMut.reason.mutationIndex, 7)
      assert.strictEqual(mappedMut.reason.detail, 'unknown node ID')
    }

    const rcCycle = Err.mapReactorCode('connectSurfaces', -14)
    assert.strictEqual(rcCycle.reason._tag, 'SurfaceCycle')
    const rcMut = Err.mapReactorCode('uiApplyMutations', -15)
    assert.strictEqual(rcMut.reason._tag, 'UiMutationFailed')
  })

  it('keeps M1 WASM profiles within budgets, zero WASI imports, and core rejects M1 ops cleanly', async () => {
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
      scene = mod.GfxScene.create(128, 128, '#m1-core', 19n)

      // Empty world planes & unset Mode 2 root are zero-cost no-ops even in core profile.
      scene.setWorldPlanes([])
      scene.setMode2Root(undefined, 0)

      const dummy: SurfaceHandle = {
        engineId: 19n,
        slot: 0,
        generation: 1,
        deviceGeneration: 1n,
      }
      const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
      const m1Ops: ReadonlyArray<[string, () => unknown]> = [
        [
          'createSvgSurfaceWithMode',
          () => scene!.createSvgSurfaceWithMode(new Uint8Array([60, 115]), 'HostAssetsAnimated', 64, 64),
        ],
        ['resizeSurface', () => scene!.resizeSurface(dummy, 256, 256)],
        ['setSurfaceScale', () => scene!.setSurfaceScale(dummy, 2)],
        ['uiFocusSurface', () => scene!.uiFocusSurface(dummy)],
        [
          'registerSvgAsset',
          () =>
            scene!.registerSvgAsset(
              new Uint8Array([104]),
              new Uint8Array([1]),
              new Uint8Array([105]),
            ),
        ],
        ['removeSvgAsset', () => scene!.removeSvgAsset(new Uint8Array([104]))],
        ['svgHitTest', () => scene!.svgHitTest(dummy, 10, 10)],
        ['connectSurfaces', () => scene!.connectSurfaces(dummy, dummy)],
        ['disconnectSurfaces', () => scene!.disconnectSurfaces(dummy, dummy)],
        [
          'setWorldPlanes',
          () =>
            scene!.setWorldPlanes([
              {
                surface: dummy,
                modelMat4: identity,
                halfWidth: 1,
                halfHeight: 1,
                opacity: 1,
                doubleSided: false,
              },
            ]),
        ],
        ['raycastWorldPlanes', () => scene!.raycastWorldPlanes({ x: 0, y: 0, z: 5 }, { x: 0, y: 0, z: -1 })],
        ['setMode2Root', () => scene!.setMode2Root(dummy, 7)],
      ]

      for (const [opName, invoke] of m1Ops) {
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
    } finally {
      scene?.dispose()
      mod.dispose()
    }
  }, 60_000)

  it('rejects foreign SurfaceHandle before WASM on all M1 surface methods', async () => {
    const resizeSpy = vi.fn()
    const scaleSpy = vi.fn()
    const focusSpy = vi.fn()
    const hitSpy = vi.fn()
    const connectSpy = vi.fn()
    const disconnectSpy = vi.fn()
    const planesSpy = vi.fn()
    const mode2Spy = vi.fn()

    const fakeHost: WasmHost.WasmHostHandle = {
      engineId: 55n,
      canvasSelector: '#m1-guard',
      gpuHost: { idle: async () => {} } as unknown as WasmHost.WasmHostHandle['gpuHost'],
      mod: { dispose: vi.fn() } as unknown as WasmHost.WasmHostHandle['mod'],
      scene: {
        poll: () => 1,
        dispose: vi.fn(),
        resizeSurface: resizeSpy,
        setSurfaceScale: scaleSpy,
        uiFocusSurface: focusSpy,
        svgHitTest: hitSpy,
        connectSurfaces: connectSpy,
        disconnectSurfaces: disconnectSpy,
        setWorldPlanes: planesSpy,
        setMode2Root: mode2Spy,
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
        const local: SurfaceHandle = {
          engineId: 55n,
          slot: 1,
          generation: 1,
          deviceGeneration: 1n,
        }
        const foreign: SurfaceHandle = {
          engineId: 88n,
          slot: 1,
          generation: 1,
          deviceGeneration: 1n,
        }
        const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]

        expectGfxReasonTag(() => engine.resizeSurface(foreign, 200, 200), 'InvalidSurfaceHandle')
        expectGfxReasonTag(() => engine.setSurfaceScale(foreign, 2), 'InvalidSurfaceHandle')
        expectGfxReasonTag(() => engine.uiFocusSurface(foreign), 'InvalidSurfaceHandle')
        expectGfxReasonTag(() => engine.svgHitTest(foreign, 10, 10), 'InvalidSurfaceHandle')
        expectGfxReasonTag(() => engine.connectSurfaces(foreign, local), 'InvalidSurfaceHandle')
        expectGfxReasonTag(() => engine.connectSurfaces(local, foreign), 'InvalidSurfaceHandle')
        expectGfxReasonTag(() => engine.disconnectSurfaces(foreign, local), 'InvalidSurfaceHandle')
        expectGfxReasonTag(() => engine.disconnectSurfaces(local, foreign), 'InvalidSurfaceHandle')
        expectGfxReasonTag(
          () =>
            engine.setWorldPlanes([
              {
                surface: foreign,
                modelMat4: identity,
                halfWidth: 1,
                halfHeight: 1,
                opacity: 1,
                doubleSided: false,
              },
            ]),
          'InvalidSurfaceHandle',
        )
        expectGfxReasonTag(() => engine.setMode2Root(foreign, 7), 'InvalidSurfaceHandle')

        assert.strictEqual(resizeSpy.mock.calls.length, 0)
        assert.strictEqual(scaleSpy.mock.calls.length, 0)
        assert.strictEqual(focusSpy.mock.calls.length, 0)
        assert.strictEqual(hitSpy.mock.calls.length, 0)
        assert.strictEqual(connectSpy.mock.calls.length, 0)
        assert.strictEqual(disconnectSpy.mock.calls.length, 0)
        assert.strictEqual(planesSpy.mock.calls.length, 0)
        assert.strictEqual(mode2Spy.mock.calls.length, 0)
      } finally {
        engine.dispose()
      }
    } finally {
      instSpy.mockRestore()
    }
  })
})
