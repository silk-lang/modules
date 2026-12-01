import { dual } from './dual.ts'
import { invertMat4 } from './mat4Invert.ts'
import * as Vec3 from './Vec3.ts'

/** Column-major 4x4 matrix of 16 numbers (`[m0..m15]`). */
export type Mat4 = readonly [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
]

const f = Math.fround

export const identity: Mat4 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]

export const fromTuple = (vals: Mat4): Mat4 => vals

export const fromArray = (arr: ReadonlyArray<number>): Mat4 | undefined => {
  if (arr.length !== 16) return undefined
  return [
    arr[0] ?? 0,
    arr[1] ?? 0,
    arr[2] ?? 0,
    arr[3] ?? 0,
    arr[4] ?? 0,
    arr[5] ?? 0,
    arr[6] ?? 0,
    arr[7] ?? 0,
    arr[8] ?? 0,
    arr[9] ?? 0,
    arr[10] ?? 0,
    arr[11] ?? 0,
    arr[12] ?? 0,
    arr[13] ?? 0,
    arr[14] ?? 0,
    arr[15] ?? 0,
  ]
}

export const isFinite = (m: Mat4): boolean => {
  for (let i = 0; i < 16; i++) {
    const val = m[i]
    if (val === undefined || !Number.isFinite(val)) return false
  }
  return true
}

export const multiplyDirect = (a: Mat4, b: Mat4): Mat4 => {
  const [a0, a1, a2, a3, a4, a5, a6, a7, a8, a9, a10, a11, a12, a13, a14, a15] = a
  const [b0, b1, b2, b3, b4, b5, b6, b7, b8, b9, b10, b11, b12, b13, b14, b15] = b
  return [
    a0 * b0 + a4 * b1 + a8 * b2 + a12 * b3,
    a1 * b0 + a5 * b1 + a9 * b2 + a13 * b3,
    a2 * b0 + a6 * b1 + a10 * b2 + a14 * b3,
    a3 * b0 + a7 * b1 + a11 * b2 + a15 * b3,
    a0 * b4 + a4 * b5 + a8 * b6 + a12 * b7,
    a1 * b4 + a5 * b5 + a9 * b6 + a13 * b7,
    a2 * b4 + a6 * b5 + a10 * b6 + a14 * b7,
    a3 * b4 + a7 * b5 + a11 * b6 + a15 * b7,
    a0 * b8 + a4 * b9 + a8 * b10 + a12 * b11,
    a1 * b8 + a5 * b9 + a9 * b10 + a13 * b11,
    a2 * b8 + a6 * b9 + a10 * b10 + a14 * b11,
    a3 * b8 + a7 * b9 + a11 * b10 + a15 * b11,
    a0 * b12 + a4 * b13 + a8 * b14 + a12 * b15,
    a1 * b12 + a5 * b13 + a9 * b14 + a13 * b15,
    a2 * b12 + a6 * b13 + a10 * b14 + a14 * b15,
    a3 * b12 + a7 * b13 + a11 * b14 + a15 * b15,
  ]
}

/** Column-major `a * b`. */
export const multiply: {
  (b: Mat4): (a: Mat4) => Mat4
  (a: Mat4, b: Mat4): Mat4
} = dual(2, multiplyDirect)

const mulCellF32 = (
  a0: number,
  a1: number,
  a2: number,
  a3: number,
  b0: number,
  b1: number,
  b2: number,
  b3: number,
): number => f(f(f(f(a0 * b0) + f(a1 * b1)) + f(a2 * b2)) + f(a3 * b3))

/** Column-major `a * b` in strict f32 arithmetic matching Silk `mat4Mul`. */
export const multiplyF32 = (a: Mat4, b: Mat4): Mat4 => {
  const [a0, a1, a2, a3, a4, a5, a6, a7, a8, a9, a10, a11, a12, a13, a14, a15] = a
  const [b0, b1, b2, b3, b4, b5, b6, b7, b8, b9, b10, b11, b12, b13, b14, b15] = b
  return [
    mulCellF32(a0, a4, a8, a12, b0, b1, b2, b3),
    mulCellF32(a1, a5, a9, a13, b0, b1, b2, b3),
    mulCellF32(a2, a6, a10, a14, b0, b1, b2, b3),
    mulCellF32(a3, a7, a11, a15, b0, b1, b2, b3),
    mulCellF32(a0, a4, a8, a12, b4, b5, b6, b7),
    mulCellF32(a1, a5, a9, a13, b4, b5, b6, b7),
    mulCellF32(a2, a6, a10, a14, b4, b5, b6, b7),
    mulCellF32(a3, a7, a11, a15, b4, b5, b6, b7),
    mulCellF32(a0, a4, a8, a12, b8, b9, b10, b11),
    mulCellF32(a1, a5, a9, a13, b8, b9, b10, b11),
    mulCellF32(a2, a6, a10, a14, b8, b9, b10, b11),
    mulCellF32(a3, a7, a11, a15, b8, b9, b10, b11),
    mulCellF32(a0, a4, a8, a12, b12, b13, b14, b15),
    mulCellF32(a1, a5, a9, a13, b12, b13, b14, b15),
    mulCellF32(a2, a6, a10, a14, b12, b13, b14, b15),
    mulCellF32(a3, a7, a11, a15, b12, b13, b14, b15),
  ]
}

/** Transforms a 3D point `p` (`w = 1`) with perspective divide when `w != 1`. */
export const transformPoint: {
  (p: Vec3.Vec3): (m: Mat4) => Vec3.Vec3
  (m: Mat4, p: Vec3.Vec3): Vec3.Vec3
} = dual(2, (m: Mat4, p: Vec3.Vec3): Vec3.Vec3 => {
  const x = m[0] * p.x + m[4] * p.y + m[8] * p.z + m[12]
  const y = m[1] * p.x + m[5] * p.y + m[9] * p.z + m[13]
  const z = m[2] * p.x + m[6] * p.y + m[10] * p.z + m[14]
  const w = m[3] * p.x + m[7] * p.y + m[11] * p.z + m[15]
  if (Math.abs(w) <= 1e-12) return { x, y, z }
  const invW = 1 / w
  return { x: x * invW, y: y * invW, z: z * invW }
})

/** Transforms a 3D direction vector (`w = 0`, no translation or divide). */
export const transformDirection: {
  (d: Vec3.Vec3): (m: Mat4) => Vec3.Vec3
  (m: Mat4, d: Vec3.Vec3): Vec3.Vec3
} = dual(2, (m: Mat4, d: Vec3.Vec3): Vec3.Vec3 => ({
  x: m[0] * d.x + m[4] * d.y + m[8] * d.z,
  y: m[1] * d.x + m[5] * d.y + m[9] * d.z,
  z: m[2] * d.x + m[6] * d.y + m[10] * d.z,
}))

/** General 4x4 column-major inverse; returns `undefined` when singular or non-finite. */
export const inverse = (m: Mat4): Mat4 | undefined => invertMat4(m, isFinite)

/** Strict f32 WebGPU `[0, 1]` RH perspective matrix matching Silk `projection.silk`. */
export const perspectiveRhZoF32 = (
  fovYRad: number,
  aspect: number,
  near: number,
  far: number,
): Mat4 => {
  const halfFov = f(fovYRad * f(0.5))
  const tanHalf = f(Math.tan(halfFov))
  const cotF = f(f(1.0) / tanHalf)
  const nf = f(f(1.0) / f(near - far))
  const nearFar = f(near * far)
  return [
    f(cotF / aspect),
    0,
    0,
    0,
    0,
    cotF,
    0,
    0,
    0,
    0,
    f(far * nf),
    f(-1.0),
    0,
    0,
    f(nearFar * nf),
    0,
  ]
}

/** Strict f32 right-handed Y-up view matrix matching Silk `projection.silk`. */
export const lookAtRhF32 = (eye: Vec3.Vec3, target: Vec3.Vec3, up: Vec3.Vec3): Mat4 => {
  const fwd = Vec3.normalizeF32(Vec3.subF32(target, eye))
  const side = Vec3.normalizeF32(Vec3.crossF32(fwd, up))
  const u = Vec3.crossF32(side, fwd)
  return [
    side.x,
    u.x,
    f(-fwd.x),
    0,
    side.y,
    u.y,
    f(-fwd.y),
    0,
    side.z,
    u.z,
    f(-fwd.z),
    0,
    f(-Vec3.dotF32(side, eye)),
    f(-Vec3.dotF32(u, eye)),
    Vec3.dotF32(fwd, eye),
    1,
  ]
}
