import * as Err from '../core/Error.ts'
import * as FramePacket from '../core/FramePacket.ts'
import type * as Geometry from '../core/Geometry.ts'
import type * as SceneFrame from '../core/SceneFrame.ts'
import type { GeometryKind as BindgenGeometryKind } from '../generated/index.ts'
import type * as WasmHost from './WasmHost.ts'
import {
  TRANSFORM_FLOATS,
  TRANSFORM_MODE,
  TRANSFORM_MODE_COMPOSE,
  TRANSFORM_MODE_COMPOSE_ONCE,
  TRANSFORM_MODE_MATRIX,
} from './renderThreadProtocol.ts'

export {
  TRANSFORM_FLOATS,
  TRANSFORM_MODE,
  TRANSFORM_MODE_COMPOSE,
  TRANSFORM_MODE_COMPOSE_ONCE,
  TRANSFORM_MODE_MATRIX,
}

/**
 * Retained instances: transforms live in engine memory and materials are set only when they change.
 *
 * **When to use**
 *
 * Use it for anything drawn every frame. `renderFrame` re-describes every mesh on every call; here
 * a frame costs what the caller writes into `models` or `transforms` plus one `render` call, at any
 * instance count.
 *
 * **Gotchas**
 *
 * The arrays `models()` and `transforms()` return are views over WebAssembly linear memory.
 * `reserve`, and any call that grows engine memory, replaces them: call `models()` / `transforms()`
 * again each frame rather than keeping a stale reference.
 */
export interface InstanceTable {
  /** Makes room for `count` instances. Existing slots keep their contents. */
  readonly reserve: (count: number) => Err.GfxError | undefined
  /** Column-major model matrices, 16 floats per reserved instance, to write in place. */
  readonly models: () => Float32Array
  /**
   * Position, rotation and scale, `TRANSFORM_FLOATS` floats per reserved instance:
   * `px py pz  rx ry rz  sx sy sz`, a mode at `TRANSFORM_MODE`, and two unused. Rotation is in
   * radians, applied about Y, then X, then Z. Write these and call `compose` instead of writing
   * `models` when you hold position, rotation and scale: the engine builds the matrices with SIMD.
   */
  readonly transforms: () => Float32Array
  /**
   * Convenience writer for one instance's transform slot (`px, py, pz, rx, ry, rz, sx, sy, sz, mode`).
   */
  readonly setTransform?: (
    index: number,
    px: number,
    py: number,
    pz: number,
    rx: number,
    ry: number,
    rz: number,
    sx: number,
    sy: number,
    sz: number,
    mode?: number,
  ) => void
  /**
   * Builds the model matrices of the first `count` instances from `transforms`, for every instance
   * whose mode asks for it.
   */
  readonly compose: (count: number) => Err.GfxError | undefined
  /** Sets the geometry and material instance `index` draws. */
  readonly set: (index: number, spec: SceneFrame.InstanceSpec) => Err.GfxError | undefined
  /** Draws the first `count` instances with the camera, lights and post effects of `view`. */
  readonly render: (view: SceneFrame.SceneView, count: number) => Err.GfxError | undefined
  /**
   * Draws the first `count` instances from a view that is already encoded, as
   * `FramePacket.encodeViewIntoWords` writes it. A render thread uses this to draw frames another
   * thread encoded.
   */
  readonly renderEncoded: (packet: Uint8Array, count: number) => Err.GfxError | undefined
}

export interface SlabWordCache {
  buf: ArrayBufferLike | undefined
  ptr: number
  u32: Uint32Array
  f32: Float32Array
}

export const syncSlabWords = (cache: SlabWordCache, buf: ArrayBufferLike, ptr: number): void => {
  if (cache.buf !== buf || cache.ptr !== ptr) {
    const words = (buf.byteLength - ptr) >>> 2
    cache.buf = buf
    cache.ptr = ptr
    cache.u32 = new Uint32Array(buf, ptr, words)
    cache.f32 = new Float32Array(buf, ptr, words)
  }
}

export interface InstanceLiveHooks {
  readonly checkLive: (operation: string) => Err.GfxError | undefined
  readonly mapError: (operation: string, err: unknown) => Err.GfxError
  readonly onFrameRendered: () => void
}

const GEOMETRY_TO_BINDGEN: Readonly<Record<Geometry.GeometryKind, BindgenGeometryKind>> = {
  sphere: 'Sphere',
  box: 'Box',
  plane: 'Plane',
  torus: 'Torus',
  cylinder: 'Cylinder',
  cone: 'Cone',
  text3d: 'Text3d',
}

const MODEL_FLOATS = 16

interface MemoryView {
  address: number
  floats: Float32Array
}

const refresh = (
  view: MemoryView,
  memory: WebAssembly.Memory,
  address: number,
  length: number,
): Float32Array => {
  const { buffer } = memory
  if (
    view.floats.buffer !== buffer ||
    view.floats.byteOffset !== address ||
    view.floats.length !== length
  ) {
    view.floats = new Float32Array(buffer, address, length)
  }
  view.address = address
  return view.floats
}

interface TableState {
  reserved: number
  readonly models: MemoryView
  readonly transforms: MemoryView
  transformsFor: number
  readonly slab: SlabWordCache
}

const invalid = (detail: string): Err.GfxError =>
  Err.gfxError(new Err.InvalidScenePacket({ detail }))

const renderView = (
  hooks: InstanceLiveHooks,
  wasm: WasmHost.WasmHostHandle,
  table: TableState,
  view: SceneFrame.SceneView,
  count: number,
): Err.GfxError | undefined => {
  if (!Number.isInteger(count) || count < 0 || count > table.reserved) {
    return invalid(`count ${count} exceeds reserved ${table.reserved}`)
  }
  const slab = wasm.mod.slabView(FramePacket.viewByteLength(view))
  if (!FramePacket.IS_LITTLE_ENDIAN || (slab.byteOffset & 3) !== 0) {
    return invalid('instances need an aligned little-endian slab')
  }
  syncSlabWords(table.slab, slab.buffer, slab.byteOffset)
  const encodeError = FramePacket.encodeViewIntoWords(view, table.slab.f32, table.slab.u32, 0)
  if (encodeError !== undefined) return encodeError
  wasm.scene.renderInstances(slab, count >>> 0)
  hooks.onFrameRendered()
  return undefined
}

const reserveSlots = (
  wasm: WasmHost.WasmHostHandle,
  table: TableState,
  count: number,
): Err.GfxError | undefined => {
  if (!Number.isInteger(count) || count < 0) return invalid(`invalid count ${count}`)
  if (count > table.reserved) {
    table.models.address = wasm.scene.reserveInstances(count >>> 0)
    table.reserved = count
  }
  return undefined
}

const transformsOf = (wasm: WasmHost.WasmHostHandle, table: TableState): Float32Array => {
  if (table.transformsFor !== table.reserved) {
    table.transforms.address = wasm.scene.instanceTransforms()
    table.transformsFor = table.reserved
  }
  return refresh(
    table.transforms,
    wasm.mod.memory,
    table.transforms.address,
    table.reserved * TRANSFORM_FLOATS,
  )
}

const setSlot = (
  wasm: WasmHost.WasmHostHandle,
  index: number,
  spec: SceneFrame.InstanceSpec,
): Err.GfxError | undefined => {
  const geometry = GEOMETRY_TO_BINDGEN[spec.geometry]
  wasm.scene.setInstance(index >>> 0, geometry, spec.textSlot, spec.unlit === true, spec.material)
  return undefined
}

const renderEncodedView = (
  hooks: InstanceLiveHooks,
  wasm: WasmHost.WasmHostHandle,
  packet: Uint8Array,
  count: number,
): Err.GfxError | undefined => {
  const slab = wasm.mod.slabView(packet.byteLength)
  slab.set(packet)
  wasm.scene.renderInstances(slab, count >>> 0)
  hooks.onFrameRendered()
  return undefined
}

export const makeInstanceTable = (
  hooks: InstanceLiveHooks,
  wasm: WasmHost.WasmHostHandle,
): InstanceTable => {
  const table: TableState = {
    reserved: 0,
    models: { address: 0, floats: new Float32Array(0) },
    transforms: { address: 0, floats: new Float32Array(0) },
    transformsFor: -1,
    slab: { buf: undefined, ptr: -1, u32: new Uint32Array(0), f32: new Float32Array(0) },
  }
  const guarded = (
    operation: string,
    run: () => Err.GfxError | undefined,
  ): Err.GfxError | undefined => {
    const dead = hooks.checkLive(operation)
    if (dead !== undefined) return dead
    try {
      return run()
    } catch (err) {
      return hooks.mapError(operation, err)
    }
  }
  return {
    reserve: (count) => guarded('reserveInstances', () => reserveSlots(wasm, table, count)),
    models: () =>
      refresh(table.models, wasm.mod.memory, table.models.address, table.reserved * MODEL_FLOATS),
    transforms: () => transformsOf(wasm, table),
    setTransform: (
      index,
      px,
      py,
      pz,
      rx,
      ry,
      rz,
      sx,
      sy,
      sz,
      mode = TRANSFORM_MODE_COMPOSE,
    ) => {
      const t = transformsOf(wasm, table)
      const base = index * TRANSFORM_FLOATS
      t[base] = px
      t[base + 1] = py
      t[base + 2] = pz
      t[base + 3] = rx
      t[base + 4] = ry
      t[base + 5] = rz
      t[base + 6] = sx
      t[base + 7] = sy
      t[base + 8] = sz
      t[base + TRANSFORM_MODE] = mode
    },
    compose: (count) =>
      guarded('composeInstances', () => {
        wasm.scene.composeInstances(count >>> 0)
        return undefined
      }),
    set: (index, spec) => guarded('setInstance', () => setSlot(wasm, index, spec)),
    render: (view, count) =>
      guarded('renderInstances', () => renderView(hooks, wasm, table, view, count)),
    renderEncoded: (packet, count) =>
      guarded('renderInstances', () => renderEncodedView(hooks, wasm, packet, count)),
  }
}
