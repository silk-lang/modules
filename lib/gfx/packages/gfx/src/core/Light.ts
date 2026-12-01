import * as Vec3 from './Vec3.ts'

/** Directional sun light. `directionToLight` points FROM the scene TOWARD the sun. */
export interface SunLight {
  readonly directionToLight: Vec3.Vec3
  readonly color: Vec3.Vec3
  readonly intensity: number
  readonly shadows: boolean
}

export const defaultSunLight: SunLight = {
  directionToLight: Vec3.normalize({ x: 0.55, y: 0.85, z: 0.45 }),
  color: { x: 0.94, y: 0.96, z: 1.0 },
  intensity: 2.15,
  shadows: true,
}

export interface PointLight {
  readonly position: Vec3.Vec3
  readonly color: Vec3.Vec3
  readonly intensity: number
  readonly range: number
  readonly showOrb: boolean
  readonly orbRadius: number
}

export const makePointLight = (
  position: Vec3.Vec3,
  color: Vec3.Vec3,
  options?: {
    readonly intensity?: number | undefined
    readonly range?: number | undefined
    readonly showOrb?: boolean | undefined
    readonly orbRadius?: number | undefined
  },
): PointLight => ({
  position,
  color,
  intensity: options?.intensity ?? 1.55,
  range: options?.range ?? 3.6,
  showOrb: options?.showOrb ?? false,
  orbRadius: options?.orbRadius ?? 0.045,
})
