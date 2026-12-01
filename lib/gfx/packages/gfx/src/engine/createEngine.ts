import * as Err from '../core/Error.ts'
import * as FramePacket from '../core/FramePacket.ts'
import type * as PostFx from '../core/PostFx.ts'
import type * as SceneFrame from '../core/SceneFrame.ts'
import { BinaryWriter, encode_TypedSceneFrame } from '../generated/_core.ts'
import type {
  CanonicalCamera as BindgenCanonicalCamera,
  GeometryKind as BindgenGeometryKind,
  MeshDraw as BindgenMeshDraw,
  Mood as BindgenMood,
  PhysicalMaterial as BindgenPhysicalMaterial,
  PointLight as BindgenPointLight,
  PostFxConfig as BindgenPostFxConfig,
  PrismOrbConfig as BindgenPrismOrbConfig,
  SunLight as BindgenSunLight,
  TypedSceneFrame,
} from '../generated/index.ts'
import { defaultWasmUrl } from './defaultWasmUrl.ts'
import {
  type InstanceTable,
  makeInstanceTable,
  type SlabWordCache,
  syncSlabWords,
} from './instanceTable.ts'
import * as WasmHost from './WasmHost.ts'

export type {
  BindgenCanonicalCamera,
  BindgenGeometryKind,
  BindgenMeshDraw,
  BindgenMood,
  BindgenPhysicalMaterial,
  BindgenPointLight,
  BindgenPostFxConfig,
  BindgenPrismOrbConfig,
  BindgenSunLight,
  TypedSceneFrame,
}

const typedBenchWriter = new BinaryWriter()

/** Measures positional LE binary encoding latency (ms/frame) for `TypedSceneFrame`. */
export const measureTypedFrameEncodeMs = (frame: TypedSceneFrame): number => {
  for (let i = 0; i < 10; i++) {
    typedBenchWriter.reset()
    encode_TypedSceneFrame(typedBenchWriter, frame)
    typedBenchWriter.finish()
  }
  const t0 = performance.now()
  for (let i = 0; i < 40; i++) {
    typedBenchWriter.reset()
    encode_TypedSceneFrame(typedBenchWriter, frame)
    typedBenchWriter.finish()
  }
  return (performance.now() - t0) / 40
}

export interface CreateEngineOptions {
  readonly canvas: HTMLCanvasElement | OffscreenCanvas
  readonly width: number
  readonly height: number
  /** URL of `gfx-scene.wasm`. Defaults to the binary bundled inside `@silkui/gfx`. */
  readonly wasmUrl?: string | URL | undefined
  /** Pre-loaded `gfx-scene.wasm` bytes; skips fetching `wasmUrl` when supplied. */
  readonly wasmBytes?: Uint8Array | undefined
  /** Optional custom byte fetcher (used when loading `wasmUrl`). */
  readonly fetchBytes?: ((url: string) => Promise<Uint8Array>) | undefined
  readonly canvasSelector?: string | undefined
  readonly initTimeoutMs?: number | undefined
  readonly onUncapturedError?: ((message: string) => void) | undefined
  readonly onDeviceLost?: ((error: Err.DeviceLost) => void) | undefined
}

/** Plain TypeScript WebGPU 3D engine backed by Silk WASM (zero `effect` dependency). */
export interface GfxEngine {
  readonly instances: InstanceTable
  /** Encodes and submits a full `SceneFrame`. Throws `GfxError` on validation or GPU failure. */
  readonly renderFrame: (frame: SceneFrame.SceneFrame) => void
  /** Non-throwing variant of `renderFrame` for tight animation loops. */
  readonly renderFrameSafe: (frame: SceneFrame.SceneFrame) => Err.GfxError | undefined
  /** Submits a bindgen-typed `TypedSceneFrame`. Throws `GfxError` on failure. */
  readonly renderFrameTyped: (frame: TypedSceneFrame) => void
  /** Non-throwing variant of `renderFrameTyped`. */
  readonly renderFrameTypedSafe: (frame: TypedSceneFrame) => Err.GfxError | undefined
  readonly resize: (width: number, height: number) => void
  readonly loadFont: (bytes: Uint8Array) => void
  readonly setText: (
    slot: number,
    text: string,
    options: SceneFrame.TextExtrudeOptions,
  ) => SceneFrame.TextMeshMetrics
  readonly clearText: (slot: number) => void
  readonly updateShaderGraph: (
    spec: PostFx.ShaderGraphSpec,
  ) => Promise<SceneFrame.ShaderUpdateOutcome>
  /** Resolves when every frame submitted so far has finished on the GPU. */
  readonly gpuIdle: () => Promise<void>
  /** Resolves with `DeviceLost` if the WebGPU device is lost. */
  readonly deviceLost: Promise<Err.DeviceLost>
  readonly stats: () => SceneFrame.EngineStats
  readonly dispose: () => void
  readonly [Symbol.dispose]: () => void
}

interface PendingCompile {
  readonly resolve: (outcome: SceneFrame.ShaderUpdateOutcome) => void
  readonly reject: (err: Err.GfxError) => void
}

interface EngineState {
  disposed: boolean
  deviceLostError: Err.DeviceLost | undefined
  resolveDeviceLost: ((err: Err.DeviceLost) => void) | undefined
  onDeviceLostCallback: ((err: Err.DeviceLost) => void) | undefined
  activeCompileId: number | undefined
  readonly pendingShaderCompiles: Map<number, PendingCompile>
  width: number
  height: number
  frameCount: number
  readonly activeTextSlots: Set<number>
  initPollHook: (() => void) | undefined
  wasmRef: WasmHost.WasmHostHandle | undefined
}

let nextCanvasId = 1

const defaultFetchBytes = async (url: string): Promise<Uint8Array> => {
  let response: Response
  try {
    response = await fetch(url)
  } catch (cause) {
    throw Err.gfxError(new Err.AssetFetchFailed({ url, cause }))
  }
  if (!response.ok) {
    throw Err.gfxError(new Err.AssetFetchFailed({ url, status: response.status }))
  }
  try {
    return new Uint8Array(await response.arrayBuffer())
  } catch (cause) {
    throw Err.gfxError(new Err.AssetFetchFailed({ url, cause }))
  }
}

const triggerLost = (state: EngineState, reason: string, detail?: string): void => {
  if (state.disposed || state.deviceLostError !== undefined) return
  const err = new Err.DeviceLost({ reason, ...(detail === undefined ? {} : { detail }) })
  state.deviceLostError = err
  state.activeCompileId = undefined
  const wrapped = Err.gfxError(err)
  for (const waiter of state.pendingShaderCompiles.values()) {
    waiter.reject(wrapped)
  }
  state.pendingShaderCompiles.clear()
  state.resolveDeviceLost?.(err)
  state.resolveDeviceLost = undefined
  state.onDeviceLostCallback?.(err)
}

const checkLiveSync = (state: EngineState, operation: string): Err.GfxError | undefined => {
  if (state.disposed) return Err.gfxError(new Err.Disposed({ operation }))
  if (state.deviceLostError !== undefined) return Err.gfxError(state.deviceLostError)
  return undefined
}

const mapBindgenWithLost = (
  state: EngineState,
  operation: string,
  err: unknown,
  slot?: number,
  text?: string,
): Err.GfxError =>
  WasmHost.mapBindgenError(operation, err, {
    slot,
    text,
    onDeviceLost: (reason, detail) => {
      triggerLost(state, reason, detail)
    },
  })

const settleCompileResult = (state: EngineState, cid: number, sgRc: number): void => {
  state.activeCompileId = undefined
  const waiter = state.pendingShaderCompiles.get(cid)
  if (waiter === undefined) return
  state.pendingShaderCompiles.delete(cid)
  if (sgRc === 1) waiter.resolve('applied')
  else if (sgRc === 2) waiter.resolve('superseded')
  else waiter.reject(Err.mapReactorCode('updateShaderGraph', sgRc))
}

const pumpShadersAndState = (state: EngineState): void => {
  const wasm = state.wasmRef
  if (wasm === undefined || state.disposed || state.deviceLostError !== undefined) return
  try {
    wasm.scene.poll()
  } catch (err) {
    mapBindgenWithLost(state, 'poll', err)
    return
  }
  const cid = state.activeCompileId
  if (cid === undefined) return
  try {
    const sgRc = wasm.scene.pollShaderGraph(cid)
    if (sgRc !== 0) settleCompileResult(state, cid, sgRc)
  } catch (err) {
    state.activeCompileId = undefined
    const waiter = state.pendingShaderCompiles.get(cid)
    if (waiter !== undefined) {
      state.pendingShaderCompiles.delete(cid)
      waiter.reject(mapBindgenWithLost(state, 'updateShaderGraph', err))
    }
  }
}

const awaitReactorInit = (
  state: EngineState,
  wasm: WasmHost.WasmHostHandle,
  timeoutMs: number,
): Promise<void> =>
  new Promise((resolve, reject) => {
    let settled = false
    const timer = setTimeout(() => {
      if (settled) return
      settled = true
      state.initPollHook = undefined
      reject(Err.gfxError(new Err.InitTimedOut({ timeoutMs })))
    }, timeoutMs)

    const finish = (err?: Err.GfxError): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      state.initPollHook = undefined
      if (err !== undefined) reject(err)
      else resolve()
    }

    const tryPoll = (): void => {
      if (settled || state.disposed) return
      if (state.deviceLostError !== undefined) {
        finish(Err.gfxError(state.deviceLostError))
        return
      }
      try {
        if (wasm.scene.poll() === 1) finish()
      } catch (err) {
        finish(mapBindgenWithLost(state, 'create', err))
      }
    }

    state.initPollHook = tryPoll
    tryPoll()
  })

const disposeHost = (state: EngineState, wasm: WasmHost.WasmHostHandle): void => {
  if (state.disposed) return
  state.disposed = true
  wasm.markDisposed()
  state.initPollHook = undefined
  state.activeCompileId = undefined
  const disposedErr = Err.gfxError(new Err.Disposed({ operation: 'updateShaderGraph' }))
  for (const waiter of state.pendingShaderCompiles.values()) {
    waiter.reject(disposedErr)
  }
  state.pendingShaderCompiles.clear()
  wasm.gpuHost.onWake = undefined
  wasm.gpuHost.onDeviceLost = undefined
  wasm.gpuHost.onUncapturedError = undefined
  try {
    wasm.scene.dispose()
  } catch {
    // Ignore secondary dispose errors on unwind.
  }
  try {
    wasm.mod.dispose()
  } catch {
    // Ignore secondary module dispose errors on unwind.
  }
}

const executeDirectFrame = (
  state: EngineState,
  wasm: WasmHost.WasmHostHandle,
  cache: SlabWordCache,
  frame: SceneFrame.SceneFrame,
): Err.GfxError | undefined => {
  const dead = checkLiveSync(state, 'renderFrame')
  if (dead !== undefined) return dead
  if (frame.meshes.length > FramePacket.MAX_MESHES) {
    return Err.gfxError(
      new Err.InvalidScenePacket({
        detail: `meshCount ${frame.meshes.length} exceeds ${FramePacket.MAX_MESHES}`,
      }),
    )
  }
  if (frame.lights.length > FramePacket.MAX_LIGHTS) {
    return Err.gfxError(
      new Err.InvalidScenePacket({
        detail: `lightCount ${frame.lights.length} exceeds ${FramePacket.MAX_LIGHTS}`,
      }),
    )
  }
  const totalBytes =
    FramePacket.HEADER_BYTES +
    frame.meshes.length * FramePacket.MESH_STRIDE +
    frame.lights.length * FramePacket.LIGHT_STRIDE
  const slab = wasm.mod.slabView(totalBytes)
  let encErr: Err.GfxError | undefined
  if (FramePacket.IS_LITTLE_ENDIAN && (slab.byteOffset & 3) === 0) {
    syncSlabWords(cache, slab.buffer, slab.byteOffset)
    encErr = FramePacket.encodeIntoWords(frame, cache.f32, cache.u32, 0, totalBytes)
  } else {
    encErr = FramePacket.encodeInto(frame, slab)
  }
  if (encErr !== undefined) return encErr
  wasm.scene.renderPacket(slab)
  state.frameCount++
  return undefined
}

const buildEngineHandle = (state: EngineState, wasm: WasmHost.WasmHostHandle, deviceLost: Promise<Err.DeviceLost>): GfxEngine => {
  const slabCache: SlabWordCache = {
    buf: undefined,
    ptr: -1,
    u32: new Uint32Array(0),
    f32: new Float32Array(0),
  }

  const renderFrameSafe = (frame: SceneFrame.SceneFrame): Err.GfxError | undefined => {
    try {
      return executeDirectFrame(state, wasm, slabCache, frame)
    } catch (err) {
      return mapBindgenWithLost(state, 'renderFrame', err)
    }
  }

  const renderFrameTypedSafe = (frame: TypedSceneFrame): Err.GfxError | undefined => {
    const dead = checkLiveSync(state, 'renderFrame')
    if (dead !== undefined) return dead
    try {
      wasm.scene.renderFrame(frame)
      state.frameCount++
      return undefined
    } catch (err) {
      return mapBindgenWithLost(state, 'renderFrame', err)
    }
  }

  const instances = makeInstanceTable(
    {
      checkLive: (op) => checkLiveSync(state, op),
      mapError: (op, err) => mapBindgenWithLost(state, op, err),
      onFrameRendered: () => {
        state.frameCount++
      },
    },
    wasm,
  )

  const dispose = (): void => {
    disposeHost(state, wasm)
  }

  return {
    instances,
    renderFrame: (frame) => {
      const err = renderFrameSafe(frame)
      if (err !== undefined) throw err
    },
    renderFrameSafe,
    renderFrameTyped: (frame) => {
      const err = renderFrameTypedSafe(frame)
      if (err !== undefined) throw err
    },
    renderFrameTypedSafe,
    resize: (newW, newH) => {
      const dead = checkLiveSync(state, 'resize')
      if (dead !== undefined) throw dead
      const w = Math.floor(newW)
      const h = Math.floor(newH)
      if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) {
        throw Err.gfxError(
          new Err.InvalidScenePacket({ detail: `Invalid resize dimensions ${newW}x${newH}` }),
        )
      }
      try {
        wasm.scene.resize(w >>> 0, h >>> 0)
      } catch (err) {
        throw mapBindgenWithLost(state, 'resize', err)
      }
      state.width = w
      state.height = h
    },
    loadFont: (bytes) => {
      const dead = checkLiveSync(state, 'loadFont')
      if (dead !== undefined) throw dead
      if (bytes.byteLength === 0) {
        throw Err.gfxError(new Err.FontInvalid({ detail: 'Font buffer is empty' }))
      }
      try {
        wasm.scene.loadFont(bytes)
      } catch (err) {
        throw mapBindgenWithLost(state, 'loadFont', err)
      }
    },
    setText: (slot, text, options) => {
      const dead = checkLiveSync(state, 'setText')
      if (dead !== undefined) throw dead
      if (!Number.isInteger(slot) || slot < 0 || slot >= FramePacket.MAX_TEXT_SLOTS) {
        throw Err.gfxError(
          new Err.InvalidScenePacket({ detail: `text slot ${slot} out of range 0..7` }),
        )
      }
      if (text.length === 0) {
        throw Err.gfxError(
          new Err.FontExtrudeFailed({ slot, text, detail: 'Empty text cannot extrude' }),
        )
      }
      try {
        const metrics = wasm.scene.setText(slot >>> 0, text, options)
        state.activeTextSlots.add(slot)
        return metrics
      } catch (err) {
        throw mapBindgenWithLost(state, 'setText', err, slot, text)
      }
    },
    clearText: (slot) => {
      const dead = checkLiveSync(state, 'clearText')
      if (dead !== undefined) throw dead
      if (!Number.isInteger(slot) || slot < 0 || slot >= FramePacket.MAX_TEXT_SLOTS) {
        throw Err.gfxError(
          new Err.InvalidScenePacket({ detail: `text slot ${slot} out of range 0..7` }),
        )
      }
      try {
        wasm.scene.clearText(slot >>> 0)
      } catch (err) {
        throw mapBindgenWithLost(state, 'clearText', err, slot)
      }
      state.activeTextSlots.delete(slot)
    },
    updateShaderGraph: (spec) => {
      const dead = checkLiveSync(state, 'updateShaderGraph')
      if (dead !== undefined) return Promise.reject(dead)
      const encoded = FramePacket.encodeShaderGraphSpec(spec)
      let compileId: number
      try {
        compileId = wasm.scene.startShaderGraph(encoded)
      } catch (err) {
        return Promise.reject(mapBindgenWithLost(state, 'updateShaderGraph', err))
      }
      for (const [prevId, prevWaiter] of state.pendingShaderCompiles.entries()) {
        if (prevId < compileId) {
          state.pendingShaderCompiles.delete(prevId)
          prevWaiter.resolve('superseded')
        }
      }
      state.activeCompileId = compileId
      return new Promise<SceneFrame.ShaderUpdateOutcome>((resolve, reject) => {
        state.pendingShaderCompiles.set(compileId, { resolve, reject })
      })
    },
    gpuIdle: () => wasm.gpuHost.idle(),
    deviceLost,
    stats: () => ({
      width: state.width,
      height: state.height,
      frameCount: state.frameCount,
      activeTextSlots: state.activeTextSlots.size,
      disposed: state.disposed,
      deviceLost: state.deviceLostError !== undefined,
    }),
    dispose,
    [Symbol.dispose]: dispose,
  }
}

/**
 * Creates and initializes a WebGPU 3D `GfxEngine` on the main thread (or inside a Web Worker).
 *
 * Prewarms the WebGPU adapter and device in parallel with fetching `gfx-scene.wasm`, instantiates
 * the Silk WASM module, and resolves once the renderer is ready to draw frames.
 */
export const createEngine = async (options: CreateEngineOptions): Promise<GfxEngine> => {
  const prewarm = WasmHost.prewarm()
  const wasmUrl =
    options.wasmUrl === undefined
      ? defaultWasmUrl()
      : options.wasmUrl instanceof URL
        ? options.wasmUrl.href
        : options.wasmUrl
  const fetcher = options.fetchBytes ?? defaultFetchBytes
  const wasmBytes = options.wasmBytes ?? (await fetcher(wasmUrl))

  const canvasSelector = options.canvasSelector ?? `#silk-gfx-canvas-${nextCanvasId++}`
  let resolveDeviceLost: ((err: Err.DeviceLost) => void) | undefined
  const deviceLost = new Promise<Err.DeviceLost>((resolve) => {
    resolveDeviceLost = resolve
  })

  const state: EngineState = {
    disposed: false,
    deviceLostError: undefined,
    resolveDeviceLost,
    onDeviceLostCallback: options.onDeviceLost,
    activeCompileId: undefined,
    pendingShaderCompiles: new Map(),
    width: Math.max(1, Math.floor(options.width)),
    height: Math.max(1, Math.floor(options.height)),
    frameCount: 0,
    activeTextSlots: new Set(),
    initPollHook: undefined,
    wasmRef: undefined,
  }

  const wasm = await WasmHost.instantiate({
    wasmBytes,
    canvas: options.canvas,
    canvasSelector,
    width: state.width,
    height: state.height,
    prewarm,
    onUncapturedError: options.onUncapturedError,
    onDeviceLost: (reason, message) => {
      triggerLost(state, reason, message)
    },
    onWake: () => {
      state.initPollHook?.()
      pumpShadersAndState(state)
    },
  })
  state.wasmRef = wasm

  try {
    await awaitReactorInit(state, wasm, options.initTimeoutMs ?? 15000)
  } catch (err) {
    disposeHost(state, wasm)
    throw err
  }

  return buildEngineHandle(state, wasm, deviceLost)
}
