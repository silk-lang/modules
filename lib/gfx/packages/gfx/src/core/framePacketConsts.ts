import * as Err from './Error.ts'
import * as Mat4 from './Mat4.ts'

export const MAGIC = 0x44334b53
export const VERSION = 1
export const HEADER_BYTES = 352
export const MESH_STRIDE = 176
export const LIGHT_STRIDE = 48
export const MAX_MESHES = 256
export const MAX_LIGHTS = 24
export const MAX_TEXT_SLOTS = 8
export const ABSENT_TEXT_SLOT = 0xffffffff
export const MAX_PACKET_BYTES = HEADER_BYTES + MAX_MESHES * MESH_STRIDE + MAX_LIGHTS * LIGHT_STRIDE
export const TEXT_METRICS_BYTES = 32

export const SHADER_GRAPH_MAGIC = 0x47525348
export const SHADER_GRAPH_HEADER_BYTES = 80

export const FLAG_SHADOWS = 1
export const FLAG_CLUSTERED = 2
export const FLAG_GTAO = 4
export const FLAG_DOF = 8
export const FLAG_BLOOM = 16
export const FLAG_SMAA = 32
export const FLAG_AGX = 64
export const FLAG_ORB_ENABLED = 128

export const IS_LITTLE_ENDIAN = new Uint16Array(new Uint8Array([1, 0]).buffer)[0] === 1

export const invalidPacket = (detail: string): Err.GfxError =>
  Err.gfxError(new Err.InvalidScenePacket({ detail }))

const fround = Math.fround

export const writeMat4 = (view: DataView, offset: number, m: Mat4.Mat4): void => {
  for (let i = 0; i < 16; i++) {
    view.setFloat32(offset + i * 4, m[i] ?? 0, true)
  }
}

export const writeMat4WordsSum = (f32: Float32Array, wordOff: number, m: Mat4.Mat4): number => {
  const m0 = fround(m[0])
  const m1 = fround(m[1])
  const m2 = fround(m[2])
  const m3 = fround(m[3])
  const m4 = fround(m[4])
  const m5 = fround(m[5])
  const m6 = fround(m[6])
  const m7 = fround(m[7])
  const m8 = fround(m[8])
  const m9 = fround(m[9])
  const m10 = fround(m[10])
  const m11 = fround(m[11])
  const m12 = fround(m[12])
  const m13 = fround(m[13])
  const m14 = fround(m[14])
  const m15 = fround(m[15])
  f32[wordOff] = m0
  f32[wordOff + 1] = m1
  f32[wordOff + 2] = m2
  f32[wordOff + 3] = m3
  f32[wordOff + 4] = m4
  f32[wordOff + 5] = m5
  f32[wordOff + 6] = m6
  f32[wordOff + 7] = m7
  f32[wordOff + 8] = m8
  f32[wordOff + 9] = m9
  f32[wordOff + 10] = m10
  f32[wordOff + 11] = m11
  f32[wordOff + 12] = m12
  f32[wordOff + 13] = m13
  f32[wordOff + 14] = m14
  f32[wordOff + 15] = m15
  return m0 + m1 + m2 + m3 + m4 + m5 + m6 + m7 + m8 + m9 + m10 + m11 + m12 + m13 + m14 + m15
}

export const writeMat4Words = (f32: Float32Array, wordOff: number, m: Mat4.Mat4): void => {
  writeMat4WordsSum(f32, wordOff, m)
}

export const readMat4 = (view: DataView, offset: number): Mat4.Mat4 => {
  const arr = Array.from({ length: 16 }, (_, i) => view.getFloat32(offset + i * 4, true))
  return Mat4.fromArray(arr) ?? Mat4.identity
}

export const encodeAttenuationDistanceSync = (
  distance: number,
  meshIndex: number,
): number | Err.GfxError => {
  if (distance === Number.POSITIVE_INFINITY) return 0
  if (!Number.isFinite(distance) || distance <= 0) {
    return invalidPacket(
      `mesh[${meshIndex}].attenuationDistance must be Infinity or positive finite f32`,
    )
  }
  const d32 = Math.fround(distance)
  if (!Number.isFinite(d32) || d32 <= 0) {
    return invalidPacket(
      `mesh[${meshIndex}].attenuationDistance underflows/overflows f32 sentinel range`,
    )
  }
  return d32
}
