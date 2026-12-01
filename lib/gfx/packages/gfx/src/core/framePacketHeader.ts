import * as Camera from './Camera.ts'
import type * as Err from './Error.ts'
import * as Mat4 from './Mat4.ts'
import * as PostFx from './PostFx.ts'
import type * as SceneFrame from './SceneFrame.ts'
import * as Vec3 from './Vec3.ts'
import {
  FLAG_AGX,
  FLAG_BLOOM,
  FLAG_CLUSTERED,
  FLAG_DOF,
  FLAG_GTAO,
  FLAG_ORB_ENABLED,
  FLAG_SHADOWS,
  FLAG_SMAA,
  HEADER_BYTES,
  invalidPacket,
  LIGHT_STRIDE,
  MAGIC,
  MAX_LIGHTS,
  MAX_MESHES,
  MESH_STRIDE,
  VERSION,
  writeMat4,
  writeMat4Words,
} from './framePacketConsts.ts'

const f = Math.fround

const resolveMood = (frame: SceneFrame.SceneView): PostFx.Mood => frame.mood ?? 'cyber'

const resolvePrismOrb = (frame: SceneFrame.SceneView): PostFx.PrismOrbConfig =>
  frame.prismOrb ?? PostFx.defaultPrismOrb

export const validateFrameHeader = (
  frame: SceneFrame.SceneView,
  meshCount: number,
): Camera.CanonicalCamera | Err.GfxError => {
  if (meshCount > MAX_MESHES) {
    return invalidPacket(`meshCount ${meshCount} exceeds ${MAX_MESHES}`)
  }
  if (frame.lights.length > MAX_LIGHTS) {
    return invalidPacket(`lightCount ${frame.lights.length} exceeds ${MAX_LIGHTS}`)
  }
  const exposure = f(frame.postfx.exposure)
  const bloomIntensity = f(frame.postfx.bloomIntensity)
  const focusDist = f(frame.postfx.focusDist)
  const dofBlur = f(frame.postfx.dofBlur)
  const sunInt = f(frame.sun.intensity)
  const sunRaw = Vec3.fround(frame.sun.directionToLight)
  const sunColor = Vec3.fround(frame.sun.color)
  const scalarsOk =
    Number.isFinite(f(frame.timeSec)) &&
    Number.isFinite(exposure) &&
    Number.isFinite(bloomIntensity) &&
    Number.isFinite(focusDist) &&
    Number.isFinite(dofBlur) &&
    Number.isFinite(sunInt)
  if (!scalarsOk || !Vec3.isFinite(sunRaw) || !Vec3.isFinite(sunColor)) {
    return invalidPacket('header scalar or sun vector contains non-finite float')
  }
  if (exposure <= 0 || bloomIntensity < 0 || focusDist <= 0 || dofBlur < 0 || sunInt < 0) {
    return invalidPacket('postfx or sun scalar out of range')
  }
  const sunLen = Vec3.lengthF32(sunRaw)
  if (!Number.isFinite(sunLen) || sunLen <= 1e-5) {
    return invalidPacket('sun.directionToLight is zero in f32')
  }
  const prismOrb = resolvePrismOrb(frame)
  if (!Mat4.isFinite(prismOrb.modelMat4)) {
    return invalidPacket('prismOrb.modelMat4 contains non-finite values')
  }
  return frame.canonicalCamera ?? Camera.canonicalize(frame.camera, frame.aspect)
}

const computePacketFlags = (frame: SceneFrame.SceneView): number => {
  const prismOrb = resolvePrismOrb(frame)
  return (
    (frame.sun.shadows ? FLAG_SHADOWS : 0) |
    (frame.postfx.clustered ? FLAG_CLUSTERED : 0) |
    (frame.postfx.gtao ? FLAG_GTAO : 0) |
    (frame.postfx.dof ? FLAG_DOF : 0) |
    (frame.postfx.bloom ? FLAG_BLOOM : 0) |
    (frame.postfx.smaa ? FLAG_SMAA : 0) |
    (frame.postfx.agx ? FLAG_AGX : 0) |
    (prismOrb.enabled ? FLAG_ORB_ENABLED : 0)
  )
}

export const writeHeaderDv = (
  view: DataView,
  frame: SceneFrame.SceneView,
  c: Camera.CanonicalCamera,
  totalBytes: number,
  meshCount: number,
): void => {
  const prismOrb = resolvePrismOrb(frame)
  view.setUint32(0, MAGIC, true)
  view.setUint32(4, VERSION, true)
  view.setUint32(8, totalBytes, true)
  view.setUint32(12, HEADER_BYTES, true)
  view.setUint32(16, meshCount, true)
  view.setUint32(20, MESH_STRIDE, true)
  view.setUint32(24, frame.lights.length, true)
  view.setUint32(28, LIGHT_STRIDE, true)
  view.setUint32(32, PostFx.moodToWire[resolveMood(frame)], true)
  view.setUint32(36, computePacketFlags(frame), true)
  view.setFloat32(40, f(frame.timeSec), true)
  view.setFloat32(44, f(frame.postfx.exposure), true)
  view.setFloat32(48, f(frame.postfx.bloomIntensity), true)
  view.setFloat32(52, f(frame.postfx.focusDist), true)
  view.setFloat32(56, f(frame.postfx.dofBlur), true)
  view.setFloat32(60, c.fovYRad, true)
  view.setFloat32(64, c.eye.x, true)
  view.setFloat32(68, c.eye.y, true)
  view.setFloat32(72, c.eye.z, true)
  view.setFloat32(76, c.near, true)
  view.setFloat32(80, c.target.x, true)
  view.setFloat32(84, c.target.y, true)
  view.setFloat32(88, c.target.z, true)
  view.setFloat32(92, c.far, true)
  view.setFloat32(96, c.up.x, true)
  view.setFloat32(100, c.up.y, true)
  view.setFloat32(104, c.up.z, true)
  view.setFloat32(108, c.aspect, true)
  writeMat4(view, 112, c.viewProj)
  writeMat4(view, 176, c.invViewProj)
  const sunDir = Vec3.normalizeF32(Vec3.fround(frame.sun.directionToLight))
  const sunCol = Vec3.fround(frame.sun.color)
  view.setFloat32(240, sunDir.x, true)
  view.setFloat32(244, sunDir.y, true)
  view.setFloat32(248, sunDir.z, true)
  view.setFloat32(252, f(frame.sun.intensity), true)
  view.setFloat32(256, sunCol.x, true)
  view.setFloat32(260, sunCol.y, true)
  view.setFloat32(264, sunCol.z, true)
  view.setUint32(268, 0, true)
  writeMat4(view, 272, prismOrb.enabled ? prismOrb.modelMat4 : Mat4.identity)
  for (let p = 336; p < 352; p += 4) view.setUint32(p, 0, true)
}

const writeHeaderSceneWords = (
  f32: Float32Array,
  u32: Uint32Array,
  frame: SceneFrame.SceneView,
  c: Camera.CanonicalCamera,
  base: number,
): void => {
  const prismOrb = resolvePrismOrb(frame)
  f32[base + 15] = c.fovYRad
  f32[base + 16] = c.eye.x
  f32[base + 17] = c.eye.y
  f32[base + 18] = c.eye.z
  f32[base + 19] = c.near
  f32[base + 20] = c.target.x
  f32[base + 21] = c.target.y
  f32[base + 22] = c.target.z
  f32[base + 23] = c.far
  f32[base + 24] = c.up.x
  f32[base + 25] = c.up.y
  f32[base + 26] = c.up.z
  f32[base + 27] = c.aspect
  writeMat4Words(f32, base + 28, c.viewProj)
  writeMat4Words(f32, base + 44, c.invViewProj)
  const sunDir = Vec3.normalizeF32(Vec3.fround(frame.sun.directionToLight))
  const sunCol = Vec3.fround(frame.sun.color)
  f32[base + 60] = sunDir.x
  f32[base + 61] = sunDir.y
  f32[base + 62] = sunDir.z
  f32[base + 63] = f(frame.sun.intensity)
  f32[base + 64] = sunCol.x
  f32[base + 65] = sunCol.y
  f32[base + 66] = sunCol.z
  u32[base + 67] = 0
  writeMat4Words(f32, base + 68, prismOrb.enabled ? prismOrb.modelMat4 : Mat4.identity)
  u32.fill(0, base + 84, base + 88)
}

export const writeHeaderWords = (
  f32: Float32Array,
  u32: Uint32Array,
  frame: SceneFrame.SceneView,
  c: Camera.CanonicalCamera,
  totalBytes: number,
  base: number,
  meshCount: number,
): void => {
  u32[base + 0] = MAGIC
  u32[base + 1] = VERSION
  u32[base + 2] = totalBytes
  u32[base + 3] = HEADER_BYTES
  u32[base + 4] = meshCount
  u32[base + 5] = MESH_STRIDE
  u32[base + 6] = frame.lights.length
  u32[base + 7] = LIGHT_STRIDE
  u32[base + 8] = PostFx.moodToWire[resolveMood(frame)]
  u32[base + 9] = computePacketFlags(frame)
  f32[base + 10] = f(frame.timeSec)
  f32[base + 11] = f(frame.postfx.exposure)
  f32[base + 12] = f(frame.postfx.bloomIntensity)
  f32[base + 13] = f(frame.postfx.focusDist)
  f32[base + 14] = f(frame.postfx.dofBlur)
  writeHeaderSceneWords(f32, u32, frame, c, base)
}
