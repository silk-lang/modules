import type * as Ray from './Ray.ts'

export type PrimitiveGeometryKind = 'sphere' | 'box' | 'plane' | 'torus' | 'cylinder' | 'cone'

export type GeometryKind = PrimitiveGeometryKind | 'text3d'

export const geometryKindToWire: Record<GeometryKind, number> = {
  sphere: 0,
  box: 1,
  plane: 2,
  torus: 3,
  cylinder: 4,
  cone: 5,
  text3d: 6,
}

const wireToGeometryKindList: ReadonlyArray<GeometryKind> = [
  'sphere',
  'box',
  'plane',
  'torus',
  'cylinder',
  'cone',
  'text3d',
]

export const wireToGeometryKind = (code: number): GeometryKind | undefined =>
  wireToGeometryKindList[code]

const unitCubeAabb: Ray.Aabb = {
  min: { x: -0.5, y: -0.5, z: -0.5 },
  max: { x: 0.5, y: 0.5, z: 0.5 },
}

export const primitiveLocalBounds: Record<PrimitiveGeometryKind, Ray.Aabb> = {
  sphere: unitCubeAabb,
  box: unitCubeAabb,
  plane: {
    min: { x: -0.5, y: -0.005, z: -0.5 },
    max: { x: 0.5, y: 0.005, z: 0.5 },
  },
  torus: {
    min: { x: -0.5, y: -0.15, z: -0.5 },
    max: { x: 0.5, y: 0.15, z: 0.5 },
  },
  cylinder: unitCubeAabb,
  cone: unitCubeAabb,
}
