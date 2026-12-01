import { dual } from './dual.ts'

/** Immutable 3D vector in single-precision world/local space. */
export interface Vec3 {
  readonly x: number
  readonly y: number
  readonly z: number
}

export const make = (x: number, y: number, z: number): Vec3 => ({ x, y, z })

export const zero: Vec3 = { x: 0, y: 0, z: 0 }
export const one: Vec3 = { x: 1, y: 1, z: 1 }
export const unitX: Vec3 = { x: 1, y: 0, z: 0 }
export const unitY: Vec3 = { x: 0, y: 1, z: 0 }
export const unitZ: Vec3 = { x: 0, y: 0, z: 1 }

export const splat = (s: number): Vec3 => ({ x: s, y: s, z: s })

export const fround = (v: Vec3): Vec3 => ({
  x: Math.fround(v.x),
  y: Math.fround(v.y),
  z: Math.fround(v.z),
})

export const isFinite = (v: Vec3): boolean =>
  Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z)

export const add: {
  (that: Vec3): (self: Vec3) => Vec3
  (self: Vec3, that: Vec3): Vec3
} = dual(2, (self: Vec3, that: Vec3): Vec3 => ({
  x: self.x + that.x,
  y: self.y + that.y,
  z: self.z + that.z,
}))

export const sub: {
  (that: Vec3): (self: Vec3) => Vec3
  (self: Vec3, that: Vec3): Vec3
} = dual(2, (self: Vec3, that: Vec3): Vec3 => ({
  x: self.x - that.x,
  y: self.y - that.y,
  z: self.z - that.z,
}))

export const scale: {
  (factor: number): (self: Vec3) => Vec3
  (self: Vec3, factor: number): Vec3
} = dual(2, (self: Vec3, factor: number): Vec3 => ({
  x: self.x * factor,
  y: self.y * factor,
  z: self.z * factor,
}))

export const dot: {
  (that: Vec3): (self: Vec3) => number
  (self: Vec3, that: Vec3): number
} = dual(
  2,
  (self: Vec3, that: Vec3): number => self.x * that.x + self.y * that.y + self.z * that.z,
)

export const cross: {
  (that: Vec3): (self: Vec3) => Vec3
  (self: Vec3, that: Vec3): Vec3
} = dual(2, (self: Vec3, that: Vec3): Vec3 => ({
  x: self.y * that.z - self.z * that.y,
  y: self.z * that.x - self.x * that.z,
  z: self.x * that.y - self.y * that.x,
}))

export const length = (self: Vec3): number => Math.hypot(self.x, self.y, self.z)

export const normalize = (self: Vec3): Vec3 => {
  const len = length(self)
  if (!Number.isFinite(len) || len <= 1e-12) return zero
  return scale(self, 1 / len)
}

export const lerp: {
  (that: Vec3, t: number): (self: Vec3) => Vec3
  (self: Vec3, that: Vec3, t: number): Vec3
} = dual(3, (self: Vec3, that: Vec3, t: number): Vec3 => ({
  x: self.x + (that.x - self.x) * t,
  y: self.y + (that.y - self.y) * t,
  z: self.z + (that.z - self.z) * t,
}))

/** Single-precision (IEEE f32) subtraction matching Silk `Vec3.sub`. */
export const subF32 = (self: Vec3, that: Vec3): Vec3 => ({
  x: Math.fround(self.x - that.x),
  y: Math.fround(self.y - that.y),
  z: Math.fround(self.z - that.z),
})

/** Single-precision cross product matching Silk `Vec3.cross`. */
export const crossF32 = (self: Vec3, that: Vec3): Vec3 => ({
  x: Math.fround(Math.fround(self.y * that.z) - Math.fround(self.z * that.y)),
  y: Math.fround(Math.fround(self.z * that.x) - Math.fround(self.x * that.z)),
  z: Math.fround(Math.fround(self.x * that.y) - Math.fround(self.y * that.x)),
})

/** Single-precision dot product matching Silk `Vec3.dot`. */
export const dotF32 = (self: Vec3, that: Vec3): number =>
  Math.fround(
    Math.fround(Math.fround(self.x * that.x) + Math.fround(self.y * that.y)) +
      Math.fround(self.z * that.z),
  )

/** Single-precision vector length matching Silk `Vec3.length`. */
export const lengthF32 = (v: Vec3): number =>
  Math.fround(
    Math.sqrt(
      Math.fround(
        Math.fround(Math.fround(v.x * v.x) + Math.fround(v.y * v.y)) + Math.fround(v.z * v.z),
      ),
    ),
  )

/** Single-precision vector normalization matching Silk `Vec3.normalized`. */
export const normalizeF32 = (v: Vec3): Vec3 => {
  const len = lengthF32(v)
  if (!Number.isFinite(len) || len <= 1e-12) return zero
  return {
    x: Math.fround(v.x / len),
    y: Math.fround(v.y / len),
    z: Math.fround(v.z / len),
  }
}
