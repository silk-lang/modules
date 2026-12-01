import * as Mat4 from './Mat4.ts'
import * as Vec3 from './Vec3.ts'

/** Euler angles in radians (`Y -> X -> Z` extrinsic / intrinsic YXZ order) or identity transform. */
export interface Transform {
  readonly position: Vec3.Vec3
  readonly rotation: Vec3.Vec3
  readonly scale: Vec3.Vec3
}

export const identity: Transform = {
  position: Vec3.zero,
  rotation: Vec3.zero,
  scale: Vec3.one,
}

const buildRotatedTrs = (
  position: Vec3.Vec3,
  rotationEulerRad: Vec3.Vec3,
  scaleVec: Vec3.Vec3,
): Mat4.Mat4 => {
  const cx = Math.cos(rotationEulerRad.x)
  const sx = Math.sin(rotationEulerRad.x)
  const cy = Math.cos(rotationEulerRad.y)
  const sy = Math.sin(rotationEulerRad.y)
  const cz = Math.cos(rotationEulerRad.z)
  const sz = Math.sin(rotationEulerRad.z)

  // R = Ry * Rx * Rz (standard yaw-pitch-roll right-handed camera/object basis)
  const m00 = cy * cz + sy * sx * sz
  const m01 = cx * sz
  const m02 = -sy * cz + cy * sx * sz

  const m10 = -cy * sz + sy * sx * cz
  const m11 = cx * cz
  const m12 = sy * sz + cy * sx * cz

  const m20 = sy * cx
  const m21 = -sx
  const m22 = cy * cx

  return [
    m00 * scaleVec.x,
    m01 * scaleVec.x,
    m02 * scaleVec.x,
    0,
    m10 * scaleVec.y,
    m11 * scaleVec.y,
    m12 * scaleVec.y,
    0,
    m20 * scaleVec.z,
    m21 * scaleVec.z,
    m22 * scaleVec.z,
    0,
    position.x,
    position.y,
    position.z,
    1,
  ]
}

export const fromTrs = (
  position: Vec3.Vec3,
  rotationEulerRad: Vec3.Vec3,
  scaleVec: Vec3.Vec3,
): Mat4.Mat4 => {
  if (rotationEulerRad.x === 0 && rotationEulerRad.y === 0 && rotationEulerRad.z === 0) {
    if (
      position.x === 0 &&
      position.y === 0 &&
      position.z === 0 &&
      scaleVec.x === 1 &&
      scaleVec.y === 1 &&
      scaleVec.z === 1
    ) {
      return Mat4.identity
    }
    return [
      scaleVec.x,
      0,
      0,
      0,
      0,
      scaleVec.y,
      0,
      0,
      0,
      0,
      scaleVec.z,
      0,
      position.x,
      position.y,
      position.z,
      1,
    ]
  }
  return buildRotatedTrs(position, rotationEulerRad, scaleVec)
}

export const toMat4 = (t: Transform): Mat4.Mat4 => fromTrs(t.position, t.rotation, t.scale)

const writeRotatedTrsScalarsInto = (
  out: Float32Array | Array<number>,
  px: number,
  py: number,
  pz: number,
  rx: number,
  ry: number,
  rz: number,
  sx: number,
  sy: number,
  sz: number,
): void => {
  const crx = Math.cos(rx)
  const srx = Math.sin(rx)
  const cry = Math.cos(ry)
  const sry = Math.sin(ry)
  const crz = Math.cos(rz)
  const srz = Math.sin(rz)
  const srySrx = sry * srx
  const crySrx = cry * srx

  out[0] = (cry * crz + srySrx * srz) * sx
  out[1] = crx * srz * sx
  out[2] = (-sry * crz + crySrx * srz) * sx
  out[3] = 0
  out[4] = (-cry * srz + srySrx * crz) * sy
  out[5] = crx * crz * sy
  out[6] = (sry * srz + crySrx * crz) * sy
  out[7] = 0
  out[8] = sry * crx * sz
  out[9] = -srx * sz
  out[10] = cry * crx * sz
  out[11] = 0
  out[12] = px
  out[13] = py
  out[14] = pz
  out[15] = 1
}

export const writeTrsScalarsInto = (
  out: Float32Array | Array<number>,
  px: number,
  py: number,
  pz: number,
  rx: number,
  ry: number,
  rz: number,
  sx: number,
  sy: number,
  sz: number,
): void => {
  if (rx === 0 && ry === 0 && rz === 0) {
    out[0] = sx
    out[1] = 0
    out[2] = 0
    out[3] = 0
    out[4] = 0
    out[5] = sy
    out[6] = 0
    out[7] = 0
    out[8] = 0
    out[9] = 0
    out[10] = sz
    out[11] = 0
    out[12] = px
    out[13] = py
    out[14] = pz
    out[15] = 1
    return
  }
  writeRotatedTrsScalarsInto(out, px, py, pz, rx, ry, rz, sx, sy, sz)
}

/**
 * Writes a translation, YXZ Euler rotation and scale as a column-major matrix into `out` starting
 * at `offset`: the form an `InstanceTable`'s `models` array holds, 16 floats per instance.
 */
export const writeTrsScalarsAt = (
  out: Float32Array,
  offset: number,
  px: number,
  py: number,
  pz: number,
  rx: number,
  ry: number,
  rz: number,
  sx: number,
  sy: number,
  sz: number,
): void => {
  const crx = Math.cos(rx)
  const srx = Math.sin(rx)
  const cry = Math.cos(ry)
  const sry = Math.sin(ry)
  const crz = Math.cos(rz)
  const srz = Math.sin(rz)
  const srySrx = sry * srx
  const crySrx = cry * srx
  out[offset] = (cry * crz + srySrx * srz) * sx
  out[offset + 1] = crx * srz * sx
  out[offset + 2] = (-sry * crz + crySrx * srz) * sx
  out[offset + 3] = 0
  out[offset + 4] = (-cry * srz + srySrx * crz) * sy
  out[offset + 5] = crx * crz * sy
  out[offset + 6] = (sry * srz + crySrx * crz) * sy
  out[offset + 7] = 0
  out[offset + 8] = sry * crx * sz
  out[offset + 9] = -srx * sz
  out[offset + 10] = cry * crx * sz
  out[offset + 11] = 0
  out[offset + 12] = px
  out[offset + 13] = py
  out[offset + 14] = pz
  out[offset + 15] = 1
}

export const writeTrsInto = (
  out: Float32Array | Array<number>,
  position: Vec3.Vec3,
  rotationEulerRad: Vec3.Vec3,
  scaleVec: Vec3.Vec3,
): void => {
  writeTrsScalarsInto(
    out,
    position.x,
    position.y,
    position.z,
    rotationEulerRad.x,
    rotationEulerRad.y,
    rotationEulerRad.z,
    scaleVec.x,
    scaleVec.y,
    scaleVec.z,
  )
}
