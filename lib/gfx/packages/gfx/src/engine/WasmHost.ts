import * as Err from '../core/Error.ts'
import {
  type BindgenApiModule,
  DeviceLostError,
  DisposedHandleError,
  FontExtrudeFailedError,
  FontInvalidError,
  FontNotLoadedError,
  type GfxScene,
  InvalidScenePacketError,
  OutOfMemoryErrorError,
  ShaderCompileFailedError,
  SilkDisposedInstanceError,
  instantiate as instantiateBindgen,
} from '../generated/index.ts'
import { type GpuPrewarm, prewarmGpu, WebGPUHost } from './webgpuHost.ts'

export type { GpuPrewarm }

export interface WasmHostHandle {
  readonly gpuHost: WebGPUHost
  readonly mod: BindgenApiModule
  readonly scene: GfxScene
  readonly canvasSelector: string
  readonly markDisposed: () => void
  readonly isDisposed: () => boolean
}

export interface InstantiateWasmHostOptions {
  readonly wasmBytes: Uint8Array
  readonly canvas: HTMLCanvasElement | OffscreenCanvas
  readonly canvasSelector: string
  readonly width: number
  readonly height: number
  readonly gpu?: GPU | undefined
  /** An adapter and device requested earlier with `prewarm`, to skip waiting for them here. */
  readonly prewarm?: GpuPrewarm | undefined
  readonly onWake?: (() => void) | undefined
  readonly onUncapturedError?: ((message: string) => void) | undefined
  readonly onDeviceLost?: ((reason: string, detail: string) => void) | undefined
}

export interface BindgenErrorOptions {
  readonly slot?: number | undefined
  readonly text?: string | undefined
  readonly onDeviceLost?: ((reason: string, detail: string) => void) | undefined
}

const mathImports = {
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

const mapFontError = (
  err: FontNotLoadedError | FontInvalidError | FontExtrudeFailedError,
  options?: BindgenErrorOptions,
): Err.GfxErrorReason => {
  if (err instanceof FontNotLoadedError) {
    const slot = err.data.slot ?? options?.slot
    return new Err.FontNotLoaded(slot === undefined ? {} : { slot })
  }
  if (err instanceof FontInvalidError) {
    return new Err.FontInvalid(err.data.detail === undefined ? {} : { detail: err.data.detail })
  }
  const text = err.data.text ?? options?.text
  const detail = err.data.detail
  return new Err.FontExtrudeFailed({
    slot: err.data.slot,
    ...(text === undefined ? {} : { text }),
    ...(detail === undefined ? {} : { detail }),
  })
}

/** Maps a generated Silk WASM bindgen error or defect into a domain `GfxError`. */
export const mapBindgenError = (
  operation: string,
  err: unknown,
  options?: BindgenErrorOptions,
): Err.GfxError => {
  if (Err.isGfxError(err)) return err
  if (err instanceof DeviceLostError) {
    options?.onDeviceLost?.(err.data.reason, err.data.detail ?? '')
    return Err.gfxError(
      new Err.DeviceLost({
        reason: err.data.reason,
        ...(err.data.detail === undefined ? {} : { detail: err.data.detail }),
      }),
    )
  }
  if (err instanceof InvalidScenePacketError) {
    return Err.gfxError(new Err.InvalidScenePacket({ detail: err.data.detail }))
  }
  if (err instanceof OutOfMemoryErrorError) {
    return Err.gfxError(new Err.OutOfMemory({ operation }))
  }
  if (
    err instanceof FontNotLoadedError ||
    err instanceof FontInvalidError ||
    err instanceof FontExtrudeFailedError
  ) {
    return Err.gfxError(mapFontError(err, options))
  }
  if (err instanceof ShaderCompileFailedError) {
    const stage: 'wgsl' | 'pipeline' = err.data.stage === 'wgsl' ? 'wgsl' : 'pipeline'
    return Err.gfxError(
      new Err.ShaderCompileFailed({
        stage,
        ...(err.data.detail === undefined ? {} : { detail: err.data.detail }),
      }),
    )
  }
  if (err instanceof DisposedHandleError || err instanceof SilkDisposedInstanceError) {
    return Err.gfxError(new Err.Disposed({ operation }))
  }
  return Err.gfxError(new Err.ReactorCallFailed({ operation, cause: err }))
}

const checkWebGpuAndCanvas = (options: InstantiateWasmHostOptions): GPU => {
  const gpu = options.gpu ?? globalThis.navigator?.gpu
  if (gpu === undefined) {
    throw Err.gfxError(new Err.WebGpuUnsupported({ detail: 'navigator.gpu is unavailable' }))
  }
  let ctx: unknown
  try {
    ctx = options.canvas.getContext('webgpu')
  } catch {
    throw Err.gfxError(new Err.CanvasContextUnavailable({ selector: options.canvasSelector }))
  }
  if (ctx === null || ctx === undefined) {
    throw Err.gfxError(new Err.CanvasContextUnavailable({ selector: options.canvasSelector }))
  }
  return gpu
}

/**
 * Requests the default WebGPU adapter and device ahead of time, or returns `undefined` where
 * WebGPU is unavailable. Pass the result to `instantiate` so the requests overlap downloading
 * and compiling the WebAssembly module.
 */
export const prewarm = (gpu: GPU | undefined = globalThis.navigator?.gpu): GpuPrewarm | undefined =>
  gpu === undefined ? undefined : prewarmGpu(gpu)

/** Instantiates generated bindgen WASM alongside `WebGPUHost` and creates the scene handle. */
export const instantiate = async (
  options: InstantiateWasmHostOptions,
): Promise<WasmHostHandle> => {
  const gpu = checkWebGpuAndCanvas(options)
  const gpuHost = new WebGPUHost({
    gpu,
    onWake: options.onWake,
    onUncapturedError: options.onUncapturedError,
    onDeviceLost: options.onDeviceLost,
  })
  if (options.prewarm !== undefined) gpuHost.adoptPrewarm(options.prewarm)
  gpuHost.registerCanvas(options.canvasSelector, options.canvas)

  const wasmBuffer = new Uint8Array(options.wasmBytes.byteLength)
  wasmBuffer.set(options.wasmBytes)

  let mod: BindgenApiModule
  try {
    mod = await instantiateBindgen(wasmBuffer, {
      extraImports: {
        webgpu: gpuHost.imports,
        math: mathImports,
      },
      onInstantiate: (instance) => {
        gpuHost.attach(instance)
      },
    })
  } catch (cause) {
    throw Err.gfxError(new Err.WasmInstantiateFailed({ cause }))
  }

  let scene: GfxScene
  try {
    scene = mod.GfxScene.create(
      Math.max(1, Math.floor(options.width)) >>> 0,
      Math.max(1, Math.floor(options.height)) >>> 0,
      options.canvasSelector,
    )
  } catch (cause) {
    try {
      mod.dispose()
    } catch {
      // Ignore secondary cleanup failure during scene creation unwind.
    }
    throw mapBindgenError('create', cause, { onDeviceLost: options.onDeviceLost })
  }

  let disposed = false
  return {
    gpuHost,
    mod,
    scene,
    canvasSelector: options.canvasSelector,
    markDisposed: () => {
      disposed = true
    },
    isDisposed: () => disposed,
  }
}
