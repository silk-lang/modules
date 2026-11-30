import type * as Err from '../../core/Error.ts'
import * as GfxEngine from '../../effect/GfxEngine.ts'
import type * as Geometry from '../../core/Geometry.ts'
import type * as Mat4 from '../../core/Mat4.ts'
import type * as Material from '../../core/Material.ts'
import type * as SceneFrame from '../../core/SceneFrame.ts'
import type { Silk3dNode } from '../SceneTree.ts'

const MODEL_FLOATS = 16
const MIN_CAPACITY = 64
/** Stands in a slot for transform props that match no node's, so the slot is written again. */
const STALE: unique symbol = Symbol('stale')

/**
 * What the engine's instance table holds, slot by slot, so that a compile writes only the slots
 * whose shape or transform changed. Slots are handed out in the order a compile visits nodes, so
 * an unchanged tree maps every node to the slot it had before. Props are compared by identity, as
 * the renderer compares them: a new value is a new object.
 */
export interface InstanceSync {
  readonly table: GfxEngine.InstanceTable
  models: Float32Array
  transforms: Float32Array
  capacity: number
  /** Slots claimed by the compile under way. */
  count: number
  /** Whether a slot waits for the engine to build its matrix. */
  needsCompose: boolean
  /** The compiled scene the table holds: another scene's compile replaces it. */
  holder: object | undefined
  failure: Err.GfxError | undefined
  /**
   * Per slot, what its transform was written from: a node's `trs` prop, the batch that owns the
   * slot, or `STALE` for a matrix the host wrote.
   */
  readonly trs: Array<unknown>
  readonly position: Array<unknown>
  readonly rotation: Array<unknown>
  readonly scale: Array<unknown>
  readonly geometry: Array<Geometry.GeometryKind | undefined>
  readonly material: Array<Material.PhysicalMaterial | undefined>
  readonly unlit: Array<boolean>
  readonly textSlot: Array<number>
}

const syncs = new WeakMap<GfxEngine.InstanceTable, InstanceSync>()

/** The one record of `table`'s contents, shared by every host that draws through it. */
export const instanceSyncFor = (table: GfxEngine.InstanceTable): InstanceSync => {
  const known = syncs.get(table)
  if (known !== undefined) return known
  const made: InstanceSync = {
    table,
    models: new Float32Array(0),
    transforms: new Float32Array(0),
    capacity: 0,
    count: 0,
    needsCompose: false,
    holder: undefined,
    failure: undefined,
    trs: [],
    position: [],
    rotation: [],
    scale: [],
    geometry: [],
    material: [],
    unlit: [],
    textSlot: [],
  }
  syncs.set(table, made)
  return made
}

/**
 * Takes the table's arrays again. They are views over engine memory, and any engine call that
 * allocates can move that memory.
 */
export const refreshViews = (sync: InstanceSync): void => {
  sync.models = sync.table.models()
  sync.transforms = sync.table.transforms()
}

export const beginInstances = (sync: InstanceSync): void => {
  sync.count = 0
  sync.failure = undefined
  refreshViews(sync)
}

const grow = (sync: InstanceSync, needed: number): boolean => {
  const next = Math.max(MIN_CAPACITY, sync.capacity * 2, needed)
  const failure = sync.table.reserve(next)
  if (failure !== undefined) {
    sync.failure = failure
    return false
  }
  sync.capacity = next
  refreshViews(sync)
  return true
}

/** The next slot. Returns -1 when the engine cannot hold another instance. */
export const claimSlot = (sync: InstanceSync): number => {
  const slot = claimSlots(sync, 1)
  if (slot >= sync.trs.length) sync.trs[slot] = STALE
  return slot
}

/**
 * The next `count` slots, as the first of them. Returns -1 when the engine cannot hold them. The
 * caller says what their transforms are: see `InstanceSync.trs`.
 */
export const claimSlots = (sync: InstanceSync, count: number): number => {
  if (sync.failure !== undefined) return -1
  const base = sync.count
  if (base + count > sync.capacity && !grow(sync, base + count)) return -1
  sync.count = base + count
  return base
}

/** Tells the engine what `slot` draws, when that differs from what it drew. */
export const setSlotSpec = (
  sync: InstanceSync,
  slot: number,
  geometry: Geometry.GeometryKind,
  textSlot: number,
  unlit: boolean,
  material: Material.PhysicalMaterial,
): void => {
  if (
    sync.geometry[slot] === geometry &&
    sync.material[slot] === material &&
    sync.unlit[slot] === unlit &&
    sync.textSlot[slot] === textSlot
  ) {
    return
  }
  const spec: SceneFrame.InstanceSpec =
    geometry === 'text3d' ? { geometry, textSlot, unlit, material } : { geometry, unlit, material }
  const failure = sync.table.set(slot, spec)
  refreshViews(sync)
  if (failure !== undefined) {
    sync.failure = failure
    return
  }
  sync.geometry[slot] = geometry
  sync.material[slot] = material
  sync.unlit[slot] = unlit
  sync.textSlot[slot] = textSlot
}

interface Xyz {
  readonly x: number
  readonly y: number
  readonly z: number
}

const isXyz = (u: unknown): u is Xyz =>
  typeof u === 'object' &&
  u !== null &&
  'x' in u &&
  typeof u.x === 'number' &&
  'y' in u &&
  typeof u.y === 'number' &&
  'z' in u &&
  typeof u.z === 'number'

interface Trs extends Xyz {
  readonly rx: number
  readonly ry: number
  readonly rz: number
  readonly s: number
}

const isTrs = (u: unknown): u is Trs =>
  isXyz(u) &&
  'rx' in u &&
  typeof u.rx === 'number' &&
  'ry' in u &&
  typeof u.ry === 'number' &&
  'rz' in u &&
  typeof u.rz === 'number' &&
  's' in u &&
  typeof u.s === 'number'

const writeXyz = (out: Float32Array, at: number, value: unknown, fallback: number): void => {
  if (isXyz(value)) {
    out[at] = value.x
    out[at + 1] = value.y
    out[at + 2] = value.z
  } else {
    out[at] = fallback
    out[at + 1] = fallback
    out[at + 2] = fallback
  }
}

const writeProps = (out: Float32Array, at: number, props: Silk3dNode['props']): void => {
  const { trs } = props
  if (isTrs(trs)) {
    out[at] = trs.x
    out[at + 1] = trs.y
    out[at + 2] = trs.z
    out[at + 3] = trs.rx
    out[at + 4] = trs.ry
    out[at + 5] = trs.rz
    out[at + 6] = trs.s
    out[at + 7] = trs.s
    out[at + 8] = trs.s
    return
  }
  writeXyz(out, at, props.position, 0)
  writeXyz(out, at + 3, props.rotation, 0)
  const { scale } = props
  if (typeof scale === 'number') out.fill(scale, at + 6, at + 9)
  else writeXyz(out, at + 6, scale, 1)
}

/**
 * Places `slot` by its node's own position, rotation and scale, for a node whose parents do not
 * move it. The engine builds the matrix, and only when one of those props is a new value.
 */
export const placeByProps = (sync: InstanceSync, slot: number, node: Silk3dNode): void => {
  const { props } = node
  if (
    sync.trs[slot] === props.trs &&
    sync.position[slot] === props.position &&
    sync.rotation[slot] === props.rotation &&
    sync.scale[slot] === props.scale
  ) {
    return
  }
  sync.trs[slot] = props.trs
  sync.position[slot] = props.position
  sync.rotation[slot] = props.rotation
  sync.scale[slot] = props.scale
  const at = slot * GfxEngine.TRANSFORM_FLOATS
  writeProps(sync.transforms, at, props)
  sync.transforms[at + GfxEngine.TRANSFORM_MODE] = GfxEngine.TRANSFORM_MODE_COMPOSE_ONCE
  sync.needsCompose = true
}

/** Places `slot` by a world matrix the host worked out. */
export const placeByMatrix = (sync: InstanceSync, slot: number, world: Mat4.Mat4): void => {
  sync.trs[slot] = STALE
  sync.models.set(world, slot * MODEL_FLOATS)
  sync.transforms[slot * GfxEngine.TRANSFORM_FLOATS + GfxEngine.TRANSFORM_MODE] =
    GfxEngine.TRANSFORM_MODE_MATRIX
}

/** Ends a compile: the table now holds `holder`'s instances, `sync.count` of them. */
export const endInstances = (sync: InstanceSync, holder: object): number => {
  const { count } = sync
  // Forget the slots past the end, so that what removed nodes held can be collected.
  if (sync.trs.length > count) {
    sync.trs.length = count
    sync.position.length = count
    sync.rotation.length = count
    sync.scale.length = count
    sync.geometry.length = count
    sync.material.length = count
    sync.unlit.length = count
    sync.textSlot.length = count
  }
  sync.holder = holder
  return count
}

/** Draws the first `count` instances the table holds. */
export const drawInstances = (
  sync: InstanceSync,
  view: SceneFrame.SceneView,
  count: number,
): Err.GfxError | undefined => {
  if (sync.needsCompose) {
    const failure = sync.table.compose(count)
    if (failure !== undefined) return failure
    sync.needsCompose = false
  }
  return sync.table.render(view, count)
}
