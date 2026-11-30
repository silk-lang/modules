import * as GfxEngine from '../../effect/GfxEngine.ts'
import type * as Geometry from '../../core/Geometry.ts'
import * as Mat4 from '../../core/Mat4.ts'
import * as Material from '../../core/Material.ts'
import * as Transform from '../../core/Transform.ts'
import type { Silk3dNode } from '../SceneTree.ts'
import { isMaterialLike, isPrimitiveGeometry } from './compileRead.ts'
import * as InstanceSync from './instanceSync.ts'

/**
 * Fills the transforms of an `instances` node. `out` holds `TRANSFORM_FLOATS` floats for each of
 * `count` instances: write the first nine, `px py pz  rx ry rz  sx sy sz`, and leave the rest.
 */
export type TransformWriter = (out: Float32Array, count: number) => void

const TF = GfxEngine.TRANSFORM_FLOATS
const MODEL_FLOATS = 16
const NO_TEXT_SLOT = -1

/** What the instance table holds for one `instances` node. */
interface Batch {
  base: number
  count: number
  writer: TransformWriter | undefined
  /** The node's world matrix when its transforms were last written. */
  world: Mat4.Mat4 | undefined
  geometry: unknown
  material: unknown
  unlit: boolean
}

const batches = new WeakMap<Silk3dNode, Batch>()

const batchOf = (node: Silk3dNode): Batch => {
  const known = batches.get(node)
  if (known !== undefined) return known
  const made: Batch = {
    base: -1,
    count: 0,
    writer: undefined,
    world: undefined,
    geometry: undefined,
    material: undefined,
    unlit: false,
  }
  batches.set(node, made)
  return made
}

const isWriter = (u: unknown): u is TransformWriter => typeof u === 'function'

const readCount = (u: unknown): number =>
  typeof u === 'number' && Number.isInteger(u) && u > 0 ? u : 0

/** `value` itself, or when it is a list its entry for `index`, the list repeating past its end. */
const entryFor = (value: unknown, index: number): unknown =>
  Array.isArray(value) ? value[index % value.length] : value

const setSpecs = (sync: InstanceSync.InstanceSync, batch: Batch, props: Silk3dNode['props']) => {
  const unlit = props.unlit === true
  for (let i = 0; i < batch.count && sync.failure === undefined; i++) {
    const geometry: unknown = entryFor(props.geometry, i)
    const material: unknown = entryFor(props.material, i)
    InstanceSync.setSlotSpec(
      sync,
      batch.base + i,
      isPrimitiveGeometry(geometry) ? geometry : ('box' satisfies Geometry.GeometryKind),
      NO_TEXT_SLOT,
      unlit,
      isMaterialLike(material) ? material : Material.defaultMaterial,
    )
  }
  batch.geometry = props.geometry
  batch.material = props.material
  batch.unlit = unlit
}

/** Takes the node's slots: marks them as this batch's and rests every instance at the origin. */
const layOut = (sync: InstanceSync.InstanceSync, batch: Batch): void => {
  const out = sync.transforms
  for (let i = 0; i < batch.count; i++) {
    const slot = batch.base + i
    sync.trs[slot] = batch
    out.fill(0, slot * TF, slot * TF + 6)
    out.fill(1, slot * TF + 6, slot * TF + 9)
  }
}

const scratch = new Float32Array(MODEL_FLOATS)

/** Writes `world * local` at `at`, `local` being the matrix `scratch` holds. */
const writeProduct = (out: Float32Array, at: number, world: Mat4.Mat4): void => {
  for (let col = 0; col < 4; col++) {
    for (let row = 0; row < 4; row++) {
      let sum = 0
      for (let k = 0; k < 4; k++) sum += (world[k * 4 + row] ?? 0) * (scratch[col * 4 + k] ?? 0)
      out[at + col * 4 + row] = sum
    }
  }
}

/**
 * Builds the batch's matrices. A batch nothing moves leaves that to the engine; one inside a moved
 * parent has each matrix multiplied by the parent's here.
 */
const settle = (sync: InstanceSync.InstanceSync, batch: Batch, world: Mat4.Mat4): void => {
  const t = sync.transforms
  if (world === Mat4.identity) {
    for (let i = 0; i < batch.count; i++) {
      t[(batch.base + i) * TF + GfxEngine.TRANSFORM_MODE] = GfxEngine.TRANSFORM_MODE_COMPOSE_ONCE
    }
    sync.needsCompose = true
    return
  }
  for (let i = 0; i < batch.count; i++) {
    const slot = batch.base + i
    const at = slot * TF
    const read = (k: number): number => t[at + k] ?? 0
    Transform.writeTrsScalarsAt(
      scratch,
      0,
      read(0),
      read(1),
      read(2),
      read(3),
      read(4),
      read(5),
      read(6),
      read(7),
      read(8),
    )
    writeProduct(sync.models, slot * MODEL_FLOATS, world)
    t[at + GfxEngine.TRANSFORM_MODE] = GfxEngine.TRANSFORM_MODE_MATRIX
  }
}

/**
 * Puts an `instances` node's instances in the table. They keep their slots from one compile to the
 * next, so a frame that only moves them runs the node's writer and nothing else, and a frame that
 * changes nothing about them does no work at all.
 */
export const pushBatch = (
  sync: InstanceSync.InstanceSync,
  node: Silk3dNode,
  world: Mat4.Mat4,
): void => {
  const { props } = node
  const count = readCount(props.count)
  if (count === 0) return
  const base = InstanceSync.claimSlots(sync, count)
  if (base < 0) return
  const batch = batchOf(node)
  // The first slot still naming this batch shows that no other node took its slots since.
  const kept = batch.base === base && batch.count === count && sync.trs[base] === batch
  batch.base = base
  batch.count = count
  if (
    !kept ||
    batch.geometry !== props.geometry ||
    batch.material !== props.material ||
    batch.unlit !== (props.unlit === true)
  ) {
    setSpecs(sync, batch, props)
    if (sync.failure !== undefined) {
      batch.base = -1
      return
    }
  }
  const writer = isWriter(props.transforms) ? props.transforms : undefined
  const still = world === Mat4.identity && batch.world === Mat4.identity
  if (kept && still && batch.writer === writer) return
  if (!kept) layOut(sync, batch)
  if (!kept || batch.writer !== writer) {
    writer?.(sync.transforms.subarray(base * TF, (base + count) * TF), count)
  }
  settle(sync, batch, world)
  batch.writer = writer
  batch.world = world
}
