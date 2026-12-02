import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { brotliCompressSync } from 'node:zlib'
import { assert, describe, it } from '@effect/vitest'
import { vi } from 'vitest'
import * as Err from '../src/core/Error.ts'
import * as WasmHost from '../src/engine/WasmHost.ts'
import {
  ABI_HASH,
  type GfxScene,
  InvalidSurfaceHandleError,
  InvalidSvgError,
  InvalidUiWireError,
  type SurfaceHandle,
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

describe('Milestone 0: Dual WASM profiles, error mapping & cross-engine surface isolation', () => {
  it('verifies core & full WASMs compile, meet size budgets, and import zero OS/WASI symbols', () => {
    const coreUrl = Gfx.defaultWasmUrl()
    assert.strictEqual(coreUrl, Gfx.defaultWasmUrl('core'))
    const fullUrl = Gfx.defaultWasmUrl('full')

    const corePath = fileURLToPath(coreUrl)
    const fullPath = fileURLToPath(fullUrl)
    assert.isTrue(existsSync(corePath), `missing core wasm at ${corePath}`)
    assert.isTrue(existsSync(fullPath), `missing full wasm at ${fullPath}`)

    const coreBytes = readFileSync(corePath)
    const fullBytes = readFileSync(fullPath)
    const fullBrotli = brotliCompressSync(fullBytes)

    assert.strictEqual(typeof ABI_HASH, 'bigint')
    assert.isTrue(ABI_HASH > 0n)
    assert.isAtMost(coreBytes.byteLength, 1 * MIB)
    assert.isAtMost(fullBytes.byteLength, 14 * MIB)
    assert.isAtMost(fullBrotli.byteLength, Math.floor(3.8 * MIB))

    for (const [label, bytes] of [
      ['core', coreBytes],
      ['full', fullBytes],
    ] as const) {
      const mod = new WebAssembly.Module(bytes)
      const imports = WebAssembly.Module.imports(mod)
      assert.isAbove(imports.length, 0, `${label} must declare webgpu/math imports`)
      for (const imp of imports) {
        assert.isTrue(
          imp.module === 'webgpu' || imp.module === 'math',
          `${label} imported disallowed module "${imp.module}#${imp.name}"`,
        )
        if (imp.module === 'math') {
          const fn = (Math as unknown as Record<string, unknown>)[imp.name]
          assert.strictEqual(typeof fn, 'function', `missing Math.${imp.name} required by ${label}`)
        }
      }
    }
  }, 60_000)

  it('maps generated M0 bindgen errors and negative reactor codes to domain GfxError', () => {
    const mappedProfile = WasmHost.mapBindgenError(
      'createUiSurface',
      new UnsupportedProfileError({ feature: 'createUiSurface', requiredProfile: 'full' }),
    )
    assert.strictEqual(mappedProfile.reason._tag, 'UnsupportedProfile')
    if (mappedProfile.reason._tag === 'UnsupportedProfile') {
      assert.strictEqual(mappedProfile.reason.feature, 'createUiSurface')
      assert.strictEqual(mappedProfile.reason.requiredProfile, 'full')
    }

    const mappedWire = WasmHost.mapBindgenError(
      'uiApplyMutations',
      new InvalidUiWireError({ detail: 'truncated batch' }),
    )
    assert.strictEqual(mappedWire.reason._tag, 'InvalidUiWire')

    const mappedSvg = WasmHost.mapBindgenError(
      'createSvgSurface',
      new InvalidSvgError({ detail: 'bad svg' }),
    )
    assert.strictEqual(mappedSvg.reason._tag, 'InvalidSvg')

    const mappedHandle = WasmHost.mapBindgenError(
      'destroySurface',
      new InvalidSurfaceHandleError({ detail: 'foreign surface' }),
    )
    assert.strictEqual(mappedHandle.reason._tag, 'InvalidSurfaceHandle')

    assert.strictEqual(Err.mapReactorCode('op', -10).reason._tag, 'UnsupportedProfile')
    assert.strictEqual(Err.mapReactorCode('op', -11).reason._tag, 'InvalidUiWire')
    assert.strictEqual(Err.mapReactorCode('op', -12).reason._tag, 'InvalidSvg')
    assert.strictEqual(Err.mapReactorCode('op', -13).reason._tag, 'InvalidSurfaceHandle')
  })

  it('rejects M0 surface operations on real core WASM with UnsupportedProfile', async () => {
    const coreBytes = new Uint8Array(readFileSync(fileURLToPath(Gfx.defaultWasmUrl('core'))))
    const mod = await instantiate(coreBytes, {
      extraImports: {
        webgpu: createStubWebGpuImports(),
        math: mathImportMap,
      },
    })
    let scene: GfxScene | undefined
    try {
      scene = mod.GfxScene.create(128, 128, '#m0-core', 11n)
      assert.strictEqual(scene.engineId(), 11n)

      // Empty overlay list is an intentional zero-cost no-op even on core profile.
      scene.setOverlaySurfaces([])

      const dummySurface: SurfaceHandle = {
        engineId: 11n,
        slot: 0,
        generation: 1,
        deviceGeneration: 1n,
      }
      const ops: ReadonlyArray<[string, () => unknown]> = [
        ['registerFont', () => scene!.registerFont(new Uint8Array([1, 2, 3]))],
        ['createUiSurface', () => scene!.createUiSurface(128, 128)],
        ['uiApplyMutations', () => scene!.uiApplyMutations(dummySurface, new Uint8Array([1]))],
        ['createSvgSurface', () => scene!.createSvgSurface(new Uint8Array([60, 115]), 64, 64)],
        ['destroySurface', () => scene!.destroySurface(dummySurface)],
        ['setOverlaySurfaces', () => scene!.setOverlaySurfaces([dummySurface])],
      ]

      for (const [opName, invoke] of ops) {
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
        if (rawErr instanceof UnsupportedProfileError) {
          assert.strictEqual(rawErr.data.requiredProfile, 'full')
        }
        const wrapped = WasmHost.mapBindgenError(opName, rawErr)
        assert.strictEqual(wrapped.reason._tag, 'UnsupportedProfile')
      }
    } finally {
      scene?.dispose()
      mod.dispose()
    }
  })

  it('rejects foreign SurfaceHandle on uiApplyMutations, destroySurface, and setOverlaySurfaces in JS', async () => {
    const uiApplySpy = vi.fn()
    const destroySpy = vi.fn()
    const overlaySpy = vi.fn()
    const fakeHost: WasmHost.WasmHostHandle = {
      engineId: 42n,
      canvasSelector: '#m0-guard',
      gpuHost: { idle: async () => {} } as unknown as WasmHost.WasmHostHandle['gpuHost'],
      mod: { dispose: vi.fn() } as unknown as WasmHost.WasmHostHandle['mod'],
      scene: {
        poll: () => 1,
        dispose: vi.fn(),
        uiApplyMutations: uiApplySpy,
        destroySurface: destroySpy,
        setOverlaySurfaces: overlaySpy,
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
        assert.strictEqual(engine.engineId, 42n)
        const foreign: SurfaceHandle = {
          engineId: 99n,
          slot: 0,
          generation: 1,
          deviceGeneration: 1n,
        }
        expectGfxReasonTag(
          () => engine.uiApplyMutations(foreign, new Uint8Array([1])),
          'InvalidSurfaceHandle',
        )
        expectGfxReasonTag(() => engine.destroySurface(foreign), 'InvalidSurfaceHandle')
        expectGfxReasonTag(() => engine.setOverlaySurfaces([foreign]), 'InvalidSurfaceHandle')

        assert.strictEqual(uiApplySpy.mock.calls.length, 0)
        assert.strictEqual(destroySpy.mock.calls.length, 0)
        assert.strictEqual(overlaySpy.mock.calls.length, 0)
      } finally {
        engine.dispose()
      }
    } finally {
      instSpy.mockRestore()
    }
  })
})
