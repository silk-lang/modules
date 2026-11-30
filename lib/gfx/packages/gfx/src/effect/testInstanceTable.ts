import * as Err from '../core/Error.ts'
import type * as Mat4 from '../core/Mat4.ts'
import type * as SceneFrame from '../core/SceneFrame.ts'
import * as Transform from '../core/Transform.ts'
import {
  type InstanceTable,
  TRANSFORM_FLOATS,
  TRANSFORM_MODE,
  TRANSFORM_MODE_COMPOSE,
  TRANSFORM_MODE_COMPOSE_ONCE,
  TRANSFORM_MODE_MATRIX,
} from '../engine/instanceTable.ts'
import type { TestState } from './testEngineOps.ts'

const MODEL_FLOATS = 16

interface TableState {
  reserved: number
  models: Float32Array
  transforms: Float32Array
  readonly specs: Array<SceneFrame.InstanceSpec | undefined>
}

const invalid = (detail: string): Err.GfxError =>
  Err.gfxError(new Err.InvalidScenePacket({ detail }))

const grow = (old: Float32Array, length: number): Float32Array => {
  const next = new Float32Array(length)
  next.set(old)
  return next
}

const reserve = (table: TableState, count: number): Err.GfxError | undefined => {
  if (!Number.isInteger(count) || count < 0) return invalid(`invalid count ${count}`)
  if (count > table.reserved) {
    table.models = grow(table.models, count * MODEL_FLOATS)
    table.transforms = grow(table.transforms, count * TRANSFORM_FLOATS)
    table.reserved = count
  }
  return undefined
}

const compose = (table: TableState, count: number): Err.GfxError | undefined => {
  if (count > table.reserved) return invalid(`count ${count} exceeds reserved ${table.reserved}`)
  const t = table.transforms
  for (let i = 0; i < count; i++) {
    const at = i * TRANSFORM_FLOATS
    const mode = t[at + TRANSFORM_MODE]
    if (mode === TRANSFORM_MODE_MATRIX) continue
    Transform.writeTrsScalarsAt(
      table.models,
      i * MODEL_FLOATS,
      t[at] ?? 0,
      t[at + 1] ?? 0,
      t[at + 2] ?? 0,
      t[at + 3] ?? 0,
      t[at + 4] ?? 0,
      t[at + 5] ?? 0,
      t[at + 6] ?? 0,
      t[at + 7] ?? 0,
      t[at + 8] ?? 0,
    )
    if (mode === TRANSFORM_MODE_COMPOSE_ONCE) t[at + TRANSFORM_MODE] = TRANSFORM_MODE_MATRIX
  }
  return undefined
}

const modelOf = (models: Float32Array, slot: number): Mat4.Mat4 => {
  const o = slot * MODEL_FLOATS
  const at = (k: number): number => models[o + k] ?? 0
  return [
    at(0),
    at(1),
    at(2),
    at(3),
    at(4),
    at(5),
    at(6),
    at(7),
    at(8),
    at(9),
    at(10),
    at(11),
    at(12),
    at(13),
    at(14),
    at(15),
  ]
}

const meshOf = (table: TableState, slot: number): SceneFrame.MeshDraw | undefined => {
  const spec = table.specs[slot]
  if (spec === undefined) return undefined
  return {
    geometry: spec.geometry,
    ...(spec.textSlot === undefined ? {} : { textSlot: spec.textSlot }),
    unlit: spec.unlit === true,
    modelMat4: modelOf(table.models, slot),
    material: spec.material,
  }
}

const liveError = (state: TestState, operation: string): Err.GfxError | undefined => {
  if (state.disposed) return Err.gfxError(new Err.Disposed({ operation }))
  if (state.deviceLostError !== undefined) return Err.gfxError(state.deviceLostError)
  return undefined
}

const render = (
  state: TestState,
  table: TableState,
  view: SceneFrame.SceneView,
  count: number,
): Err.GfxError | undefined => {
  const dead = liveError(state, 'renderInstances')
  if (dead !== undefined) return dead
  if (state.nextRenderFault !== undefined) {
    const fault = state.nextRenderFault
    state.nextRenderFault = undefined
    return fault
  }
  if (count > table.reserved) return invalid(`count ${count} exceeds reserved ${table.reserved}`)
  const meshes: Array<SceneFrame.MeshDraw> = []
  for (let slot = 0; slot < count; slot++) {
    const mesh = meshOf(table, slot)
    if (mesh === undefined) return invalid(`instance ${slot} has no geometry`)
    if (mesh.geometry === 'text3d' && !state.textSlotMap.has(mesh.textSlot ?? -1)) {
      return invalid(`text3d slot ${mesh.textSlot ?? 'undefined'} is not active`)
    }
    meshes.push(mesh)
  }
  state.frameSnapshots.push({ ...view, lights: [...view.lights], meshes })
  return undefined
}

const setSpec = (
  table: TableState,
  index: number,
  spec: SceneFrame.InstanceSpec,
): Err.GfxError | undefined => {
  if (!Number.isInteger(index) || index < 0 || index >= table.reserved) {
    return invalid(`instance ${index} is not reserved`)
  }
  table.specs[index] = spec
  return undefined
}

export const makeTestInstanceTable = (state: TestState): InstanceTable => {
  const table: TableState = {
    reserved: 0,
    models: new Float32Array(0),
    transforms: new Float32Array(0),
    specs: [],
  }
  return {
    reserve: (count) => reserve(table, count),
    models: () => table.models,
    transforms: () => table.transforms,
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
      const base = index * TRANSFORM_FLOATS
      table.transforms[base] = px
      table.transforms[base + 1] = py
      table.transforms[base + 2] = pz
      table.transforms[base + 3] = rx
      table.transforms[base + 4] = ry
      table.transforms[base + 5] = rz
      table.transforms[base + 6] = sx
      table.transforms[base + 7] = sy
      table.transforms[base + 8] = sz
      table.transforms[base + TRANSFORM_MODE] = mode
    },
    compose: (count) => compose(table, count),
    set: (index, spec) => setSpec(table, index, spec),
    render: (view, count) => render(state, table, view, count),
    renderEncoded: () => invalid('the test engine draws views, not encoded packets'),
  }
}
