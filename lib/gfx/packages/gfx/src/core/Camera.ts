import * as Err from './Error.ts'
import * as Mat4 from './Mat4.ts'
import * as Vec3 from './Vec3.ts'

export interface Camera {
  readonly eye: Vec3.Vec3
  readonly target: Vec3.Vec3
  readonly up: Vec3.Vec3
  readonly fovYRad: number
  readonly near: number
  readonly far: number
}

export interface CanonicalCamera {
  readonly eye: Vec3.Vec3
  readonly target: Vec3.Vec3
  readonly up: Vec3.Vec3
  readonly fovYRad: number
  readonly near: number
  readonly far: number
  readonly aspect: number
  readonly viewProj: Mat4.Mat4
  readonly invViewProj: Mat4.Mat4
}

export const defaultCamera: Camera = {
  eye: { x: 0, y: 2.35, z: 6.2 },
  target: { x: 0, y: 0.9, z: 0 },
  up: Vec3.unitY,
  fovYRad: 0.72,
  near: 0.1,
  far: 80,
}

export const MIN_ASPECT = Math.fround(0.001)

const invalidCamera = (detail: string): Err.GfxError =>
  Err.gfxError(new Err.InvalidScenePacket({ detail: `camera: ${detail}` }))

interface RoundedScalars {
  readonly eye: Vec3.Vec3
  readonly target: Vec3.Vec3
  readonly up: Vec3.Vec3
  readonly fovYRad: number
  readonly near: number
  readonly far: number
  readonly aspect: number
}

const validateScalarsSync = (camera: Camera, aspect: number): RoundedScalars | Err.GfxError => {
  const eye = Vec3.fround(camera.eye)
  const target = Vec3.fround(camera.target)
  const up = Vec3.fround(camera.up)
  const fovYRad = Math.fround(camera.fovYRad)
  const near = Math.fround(camera.near)
  const far = Math.fround(camera.far)
  const aspectF32 = Math.fround(aspect)

  if (
    !Vec3.isFinite(eye) ||
    !Vec3.isFinite(target) ||
    !Vec3.isFinite(up) ||
    !Number.isFinite(fovYRad) ||
    !Number.isFinite(near) ||
    !Number.isFinite(far) ||
    !Number.isFinite(aspectF32)
  ) {
    return invalidCamera('non-finite component')
  }
  if (aspectF32 < MIN_ASPECT) return invalidCamera(`aspect ${aspectF32} < 0.001`)
  if (near <= 0) return invalidCamera('near must be > 0')
  if (far <= near) return invalidCamera('far must be > near')
  if (fovYRad <= 0.05 || fovYRad >= Math.PI - 0.05) {
    return invalidCamera('fovYRad must be strictly inside (0.05, pi - 0.05)')
  }
  return { eye, target, up, fovYRad, near, far, aspect: aspectF32 }
}

const deriveUpAndMatricesSync = (s: RoundedScalars): CanonicalCamera | Err.GfxError => {
  const rawForward = Vec3.subF32(s.target, s.eye)
  const forwardLen = Vec3.lengthF32(rawForward)
  if (!Number.isFinite(forwardLen) || forwardLen <= 1e-5) {
    return invalidCamera('eye and target collapse in f32')
  }
  const upLen = Vec3.lengthF32(s.up)
  if (!Number.isFinite(upLen) || upLen <= 1e-5) {
    return invalidCamera('up vector is degenerate in f32')
  }
  const upNorm = Vec3.normalizeF32(s.up)
  const crossLen = Vec3.lengthF32(Vec3.crossF32(Vec3.normalizeF32(rawForward), upNorm))
  if (!Number.isFinite(crossLen) || crossLen <= 1e-5) {
    return invalidCamera('forward and up vectors are collinear')
  }
  const viewProj = Mat4.multiplyF32(
    Mat4.perspectiveRhZoF32(s.fovYRad, s.aspect, s.near, s.far),
    Mat4.lookAtRhF32(s.eye, s.target, upNorm),
  )
  if (!Mat4.isFinite(viewProj)) return invalidCamera('derived viewProj overflows f32')
  const invViewProj = Mat4.inverse(viewProj)
  if (invViewProj === undefined || !Mat4.isFinite(invViewProj)) {
    return invalidCamera('viewProj is singular')
  }
  return { ...s, up: upNorm, viewProj, invViewProj }
}

/**
 * Canonicalizes camera scalars and vectors to IEEE-754 f32 before validating and deriving
 * WebGPU `[0, 1]` RH `viewProj` / `invViewProj` matrices matching Silk `physical.silk`.
 */
export const canonicalize = (camera: Camera, aspect: number): CanonicalCamera | Err.GfxError => {
  const scalars = validateScalarsSync(camera, aspect)
  if (scalars instanceof Err.GfxError) return scalars
  return deriveUpAndMatricesSync(scalars)
}

/** Alias of `canonicalize`. */
export const canonicalizeSync = canonicalize
