import * as Mat4 from './Mat4.ts'
import * as Vec3 from './Vec3.ts'

/** 3D ray starting at `origin` along `direction`. */
export interface Ray {
  readonly origin: Vec3.Vec3
  readonly direction: Vec3.Vec3
}

/** Local axis-aligned bounding box. */
export interface Aabb {
  readonly min: Vec3.Vec3
  readonly max: Vec3.Vec3
}

/** Unprojects normalized device coordinates (`ndcX in [-1, 1]`, `ndcY in [-1, 1]`, WebGPU Z in `[0, 1]`). */
export const fromNdc = (invViewProj: Mat4.Mat4, ndcX: number, ndcY: number): Ray => {
  const nearWorld = Mat4.transformPoint(invViewProj, { x: ndcX, y: ndcY, z: 0 })
  const farWorld = Mat4.transformPoint(invViewProj, { x: ndcX, y: ndcY, z: 1 })
  return {
    origin: nearWorld,
    direction: Vec3.normalize(Vec3.sub(farWorld, nearWorld)),
  }
}

/**
 * Transforms a world-space ray into local space WITHOUT normalizing direction
 * so returned `t` remains in world-space units even under non-uniform scaling.
 */
export const transformUnnormalized = (invModel: Mat4.Mat4, worldRay: Ray): Ray => ({
  origin: Mat4.transformPoint(invModel, worldRay.origin),
  direction: Mat4.transformDirection(invModel, worldRay.direction),
})

/** Analytic intersection against a sphere centered at origin with `radius`, returning `t >= 0` or `undefined`. */
export const intersectSphere = (ray: Ray, radius: number): number | undefined => {
  const a = Vec3.dot(ray.direction, ray.direction)
  if (a <= 1e-18) return undefined
  const b = Vec3.dot(ray.origin, ray.direction)
  const c = Vec3.dot(ray.origin, ray.origin) - radius * radius
  const disc = b * b - a * c
  if (disc < 0) return undefined
  const sqrtD = Math.sqrt(disc)
  const t0 = (-b - sqrtD) / a
  if (t0 >= 0) return t0
  const t1 = (-b + sqrtD) / a
  return t1 >= 0 ? t1 : undefined
}

/** Slab intersection against a local-space AABB, returning nearest `t >= 0` or `undefined`. */
export const intersectAabb = (ray: Ray, box: Aabb): number | undefined => {
  let tMin = 0
  let tMax = Number.POSITIVE_INFINITY

  const axes: ReadonlyArray<readonly [number, number, number, number]> = [
    [ray.origin.x, ray.direction.x, box.min.x, box.max.x],
    [ray.origin.y, ray.direction.y, box.min.y, box.max.y],
    [ray.origin.z, ray.direction.z, box.min.z, box.max.z],
  ]

  for (const [orig, dir, minB, maxB] of axes) {
    if (Math.abs(dir) <= 1e-12) {
      if (orig < minB || orig > maxB) return undefined
    } else {
      const invD = 1 / dir
      let t1 = (minB - orig) * invD
      let t2 = (maxB - orig) * invD
      if (t1 > t2) {
        const tmp = t1
        t1 = t2
        t2 = tmp
      }
      if (t1 > tMin) tMin = t1
      if (t2 < tMax) tMax = t2
      if (tMin > tMax) return undefined
    }
  }
  return tMin >= 0 ? tMin : undefined
}
