import * as Mat4 from './Mat4.ts'
import type * as Vec3 from './Vec3.ts'

export type Mood = 'cyber' | 'solar' | 'aurora' | 'forge'

export const moodToWire: Record<Mood, number> = {
  cyber: 0,
  solar: 1,
  aurora: 2,
  forge: 3,
}

const wireToMoodList: ReadonlyArray<Mood> = ['cyber', 'solar', 'aurora', 'forge']

export const wireToMood = (id: number): Mood | undefined => wireToMoodList[id]

export interface PostFxConfig {
  readonly clustered: boolean
  readonly gtao: boolean
  readonly dof: boolean
  readonly bloom: boolean
  readonly smaa: boolean
  readonly agx: boolean
  readonly exposure: number
  readonly bloomIntensity: number
  readonly focusDist: number
  readonly dofBlur: number
}

export const defaultPostFx: PostFxConfig = {
  clustered: true,
  gtao: true,
  dof: false,
  bloom: true,
  smaa: true,
  agx: true,
  exposure: 1.12,
  bloomIntensity: 0.34,
  focusDist: 6.0,
  dofBlur: 2.5,
}

export interface PrismOrbConfig {
  readonly enabled: boolean
  readonly modelMat4: Mat4.Mat4
}

export const defaultPrismOrb: PrismOrbConfig = {
  enabled: false,
  modelMat4: Mat4.identity,
}

export type ShaderGraphSpec = {
  readonly mood: Mood
  readonly fresnelPower: number
  readonly pulseSpeed: number
  readonly waveScale?: number | undefined
  readonly rimBoost?: number | undefined
  readonly coreFloor?: number | undefined
  readonly metallic?: number | undefined
  readonly roughness?: number | undefined
  readonly baseColor?: Vec3.Vec3 | undefined
  readonly rimColor?: Vec3.Vec3 | undefined
  readonly coreColor?: Vec3.Vec3 | undefined
  readonly customWgsl?: string | undefined
}
