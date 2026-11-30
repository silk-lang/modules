import * as Err from './Error.ts'
import * as Geometry from './Geometry.ts'
import type * as Light from './Light.ts'
import * as Mat4 from './Mat4.ts'
import type * as SceneFrame from './SceneFrame.ts'
import {
  ABSENT_TEXT_SLOT,
  encodeAttenuationDistanceSync,
  invalidPacket,
  MAX_TEXT_SLOTS,
  writeMat4,
  writeMat4WordsSum,
} from './framePacketConsts.ts'

const f = Math.fround

const validateSlot = (draw: SceneFrame.MeshDraw, index: number): Err.GfxError | undefined => {
  if (draw.geometry === 'text3d') {
    const s = draw.textSlot
    if (s === undefined || !Number.isInteger(s) || s < 0 || s >= MAX_TEXT_SLOTS) {
      return invalidPacket(`mesh[${index}] text3d requires textSlot in 0..7`)
    }
    return undefined
  }
  if (draw.textSlot !== undefined) {
    return invalidPacket(`mesh[${index}] non-text geometry must not specify textSlot`)
  }
  return undefined
}

const isMaterialFinite = (m: SceneFrame.MeshDraw['material']): boolean =>
  Number.isFinite(f(m.baseColor.r)) &&
  Number.isFinite(f(m.baseColor.g)) &&
  Number.isFinite(f(m.baseColor.b)) &&
  Number.isFinite(f(m.baseColor.a)) &&
  Number.isFinite(f(m.emissive.x)) &&
  Number.isFinite(f(m.emissive.y)) &&
  Number.isFinite(f(m.emissive.z)) &&
  Number.isFinite(f(m.alphaCutoff)) &&
  Number.isFinite(f(m.metallic)) &&
  Number.isFinite(f(m.roughness)) &&
  Number.isFinite(f(m.clearcoat)) &&
  Number.isFinite(f(m.clearcoatRoughness)) &&
  Number.isFinite(f(m.sheenColor.x)) &&
  Number.isFinite(f(m.sheenColor.y)) &&
  Number.isFinite(f(m.sheenColor.z)) &&
  Number.isFinite(f(m.sheenRoughness)) &&
  Number.isFinite(f(m.transmission)) &&
  Number.isFinite(f(m.ior)) &&
  Number.isFinite(f(m.thickness)) &&
  Number.isFinite(f(m.attenuationColor.x)) &&
  Number.isFinite(f(m.attenuationColor.y)) &&
  Number.isFinite(f(m.attenuationColor.z))

const validateMeshCore = (draw: SceneFrame.MeshDraw, index: number): number | Err.GfxError => {
  if (!Mat4.isFinite(draw.modelMat4)) {
    return invalidPacket(`mesh[${index}].modelMat4 is non-finite`)
  }
  const slotErr = validateSlot(draw, index)
  if (slotErr !== undefined) return slotErr
  if (!isMaterialFinite(draw.material)) {
    return invalidPacket(`mesh[${index}].material contains non-finite float`)
  }
  return encodeAttenuationDistanceSync(draw.material.attenuationDistance, index)
}

const writeMaterialFieldsDv = (
  view: DataView,
  base: number,
  mat: SceneFrame.MeshDraw['material'],
  attenWire: number,
): void => {
  view.setFloat32(base + 0, mat.baseColor.r, true)
  view.setFloat32(base + 4, mat.baseColor.g, true)
  view.setFloat32(base + 8, mat.baseColor.b, true)
  view.setFloat32(base + 12, mat.baseColor.a, true)
  view.setFloat32(base + 16, mat.emissive.x, true)
  view.setFloat32(base + 20, mat.emissive.y, true)
  view.setFloat32(base + 24, mat.emissive.z, true)
  view.setFloat32(base + 28, mat.alphaCutoff, true)
  view.setFloat32(base + 32, mat.metallic, true)
  view.setFloat32(base + 36, mat.roughness, true)
  view.setFloat32(base + 40, mat.clearcoat, true)
  view.setFloat32(base + 44, mat.clearcoatRoughness, true)
  view.setFloat32(base + 48, mat.sheenColor.x, true)
  view.setFloat32(base + 52, mat.sheenColor.y, true)
  view.setFloat32(base + 56, mat.sheenColor.z, true)
  view.setFloat32(base + 60, mat.sheenRoughness, true)
  view.setFloat32(base + 64, mat.transmission, true)
  view.setFloat32(base + 68, mat.ior, true)
  view.setFloat32(base + 72, mat.thickness, true)
  view.setFloat32(base + 76, attenWire, true)
  view.setFloat32(base + 80, mat.attenuationColor.x, true)
  view.setFloat32(base + 84, mat.attenuationColor.y, true)
  view.setFloat32(base + 88, mat.attenuationColor.z, true)
  view.setUint32(base + 92, 0, true)
}

const writeCoreMatWordsSum = (
  f32: Float32Array,
  w: number,
  mat: SceneFrame.MeshDraw['material'],
): number => {
  const bc = mat.baseColor
  const em = mat.emissive
  const f0 = f(bc.r)
  const f1 = f(bc.g)
  const f2 = f(bc.b)
  const f3 = f(bc.a)
  const f4 = f(em.x)
  const f5 = f(em.y)
  const f6 = f(em.z)
  const f7 = f(mat.alphaCutoff)
  const f8 = f(mat.metallic)
  const f9 = f(mat.roughness)
  const f10 = f(mat.clearcoat)
  const f11 = f(mat.clearcoatRoughness)
  f32[w] = f0
  f32[w + 1] = f1
  f32[w + 2] = f2
  f32[w + 3] = f3
  f32[w + 4] = f4
  f32[w + 5] = f5
  f32[w + 6] = f6
  f32[w + 7] = f7
  f32[w + 8] = f8
  f32[w + 9] = f9
  f32[w + 10] = f10
  f32[w + 11] = f11
  return f0 + f1 + f2 + f3 + f4 + f5 + f6 + f7 + f8 + f9 + f10 + f11
}

const writeOptMatWordsSum = (
  f32: Float32Array,
  u32: Uint32Array,
  w: number,
  mat: SceneFrame.MeshDraw['material'],
  attenWire: number,
): number => {
  const sh = mat.sheenColor
  const ac = mat.attenuationColor
  const f12 = f(sh.x)
  const f13 = f(sh.y)
  const f14 = f(sh.z)
  const f15 = f(mat.sheenRoughness)
  const f16 = f(mat.transmission)
  const f17 = f(mat.ior)
  const f18 = f(mat.thickness)
  const f20 = f(ac.x)
  const f21 = f(ac.y)
  const f22 = f(ac.z)
  f32[w + 12] = f12
  f32[w + 13] = f13
  f32[w + 14] = f14
  f32[w + 15] = f15
  f32[w + 16] = f16
  f32[w + 17] = f17
  f32[w + 18] = f18
  f32[w + 19] = attenWire
  f32[w + 20] = f20
  f32[w + 21] = f21
  f32[w + 22] = f22
  u32[w + 23] = 0
  return f12 + f13 + f14 + f15 + f16 + f17 + f18 + f20 + f21 + f22
}

export const writeMeshSync = (
  view: DataView,
  off: number,
  draw: SceneFrame.MeshDraw,
  index: number,
): Err.GfxError | undefined => {
  const attenWire = validateMeshCore(draw, index)
  if (attenWire instanceof Err.GfxError) return attenWire
  const wireSlot = draw.geometry === 'text3d' ? (draw.textSlot ?? 0) : ABSENT_TEXT_SLOT
  view.setUint32(off + 0, Geometry.geometryKindToWire[draw.geometry], true)
  view.setUint32(off + 4, wireSlot, true)
  view.setUint32(off + 8, draw.unlit === true ? 1 : 0, true)
  view.setUint32(off + 12, 0, true)
  writeMat4(view, off + 16, draw.modelMat4)
  writeMaterialFieldsDv(view, off + 80, draw.material, attenWire)
  return undefined
}

export const writeMeshWords = (
  f32: Float32Array,
  u32: Uint32Array,
  wordOff: number,
  draw: SceneFrame.MeshDraw,
  index: number,
): Err.GfxError | undefined => {
  const slotErr = validateSlot(draw, index)
  if (slotErr !== undefined) return slotErr
  const wireSlot = draw.geometry === 'text3d' ? (draw.textSlot ?? 0) : ABSENT_TEXT_SLOT
  const ad = draw.material.attenuationDistance
  const attenWire = ad === Number.POSITIVE_INFINITY ? 0 : encodeAttenuationDistanceSync(ad, index)
  if (attenWire instanceof Err.GfxError) return attenWire
  u32[wordOff] = Geometry.geometryKindToWire[draw.geometry]
  u32[wordOff + 1] = wireSlot
  u32[wordOff + 2] = draw.unlit === true ? 1 : 0
  u32[wordOff + 3] = 0
  const matSum = writeMat4WordsSum(f32, wordOff + 4, draw.modelMat4)
  const coreSum = writeCoreMatWordsSum(f32, wordOff + 20, draw.material)
  const optSum = writeOptMatWordsSum(f32, u32, wordOff + 20, draw.material, attenWire)
  if (!Number.isFinite(matSum + coreSum + optSum)) {
    return invalidPacket(`mesh[${index}] contains non-finite float`)
  }
  return undefined
}

const validateLightSync = (light: Light.PointLight, index: number): Err.GfxError | undefined => {
  const px = f(light.position.x)
  const py = f(light.position.y)
  const pz = f(light.position.z)
  const cx = f(light.color.x)
  const cy = f(light.color.y)
  const cz = f(light.color.z)
  const range = f(light.range)
  const intensity = f(light.intensity)
  const orbRadius = f(light.orbRadius)
  if (
    !Number.isFinite(px) ||
    !Number.isFinite(py) ||
    !Number.isFinite(pz) ||
    !Number.isFinite(cx) ||
    !Number.isFinite(cy) ||
    !Number.isFinite(cz) ||
    !Number.isFinite(range) ||
    !Number.isFinite(intensity) ||
    !Number.isFinite(orbRadius)
  ) {
    return invalidPacket(`light[${index}] contains non-finite value`)
  }
  if (range <= 0 || intensity < 0 || orbRadius <= 0) {
    return invalidPacket(`light[${index}] has invalid range/intensity/orbRadius`)
  }
  return undefined
}

export const writeLightSync = (
  view: DataView,
  off: number,
  light: Light.PointLight,
  index: number,
): Err.GfxError | undefined => {
  const err = validateLightSync(light, index)
  if (err !== undefined) return err
  view.setFloat32(off + 0, light.position.x, true)
  view.setFloat32(off + 4, light.position.y, true)
  view.setFloat32(off + 8, light.position.z, true)
  view.setFloat32(off + 12, light.range, true)
  view.setFloat32(off + 16, light.color.x, true)
  view.setFloat32(off + 20, light.color.y, true)
  view.setFloat32(off + 24, light.color.z, true)
  view.setFloat32(off + 28, light.intensity, true)
  view.setUint32(off + 32, light.showOrb ? 1 : 0, true)
  view.setFloat32(off + 36, light.orbRadius, true)
  view.setUint32(off + 40, 0, true)
  view.setUint32(off + 44, 0, true)
  return undefined
}

export const writeLightWords = (
  f32: Float32Array,
  u32: Uint32Array,
  wordOff: number,
  light: Light.PointLight,
  index: number,
): Err.GfxError | undefined => {
  const px = f(light.position.x)
  const py = f(light.position.y)
  const pz = f(light.position.z)
  const range = f(light.range)
  const cx = f(light.color.x)
  const cy = f(light.color.y)
  const cz = f(light.color.z)
  const intensity = f(light.intensity)
  const orbRadius = f(light.orbRadius)
  f32[wordOff] = px
  f32[wordOff + 1] = py
  f32[wordOff + 2] = pz
  f32[wordOff + 3] = range
  f32[wordOff + 4] = cx
  f32[wordOff + 5] = cy
  f32[wordOff + 6] = cz
  f32[wordOff + 7] = intensity
  u32[wordOff + 8] = light.showOrb ? 1 : 0
  f32[wordOff + 9] = orbRadius
  u32[wordOff + 10] = 0
  u32[wordOff + 11] = 0
  if (!Number.isFinite(px + py + pz + range + cx + cy + cz + intensity + orbRadius)) {
    return invalidPacket(`light[${index}] contains non-finite value`)
  }
  if (range <= 0 || intensity < 0 || orbRadius <= 0) {
    return invalidPacket(`light[${index}] has invalid range/intensity/orbRadius`)
  }
  return undefined
}
