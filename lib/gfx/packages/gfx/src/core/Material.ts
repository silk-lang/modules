import * as Vec3 from './Vec3.ts'

export interface Rgba {
  readonly r: number
  readonly g: number
  readonly b: number
  readonly a: number
}

/** Physically-based material matching Silk's `PhysicalMaterial`. */
export interface PhysicalMaterial {
  readonly baseColor: Rgba
  readonly emissive: Vec3.Vec3
  readonly alphaCutoff: number
  readonly metallic: number
  readonly roughness: number
  readonly clearcoat: number
  readonly clearcoatRoughness: number
  readonly sheenColor: Vec3.Vec3
  readonly sheenRoughness: number
  readonly transmission: number
  readonly ior: number
  readonly thickness: number
  readonly attenuationDistance: number
  readonly attenuationColor: Vec3.Vec3
}

export const defaultMaterial: PhysicalMaterial = {
  baseColor: { r: 1, g: 1, b: 1, a: 1 },
  emissive: Vec3.zero,
  alphaCutoff: 0,
  metallic: 0,
  roughness: 0.45,
  clearcoat: 0,
  clearcoatRoughness: 0.08,
  sheenColor: Vec3.zero,
  sheenRoughness: 0.5,
  transmission: 0,
  ior: 1.5,
  thickness: 0,
  attenuationDistance: Number.POSITIVE_INFINITY,
  attenuationColor: Vec3.one,
}

export const standard = (overrides: Partial<PhysicalMaterial> = {}): PhysicalMaterial => ({
  ...defaultMaterial,
  ...overrides,
})

export const glossy = (
  baseColor: Rgba,
  overrides: Partial<PhysicalMaterial> = {},
): PhysicalMaterial => ({
  ...defaultMaterial,
  baseColor,
  roughness: 0.14,
  clearcoat: 1,
  clearcoatRoughness: 0.05,
  ...overrides,
})

export const metallic = (baseColor: Rgba, roughness = 0.18): PhysicalMaterial => ({
  ...defaultMaterial,
  baseColor,
  metallic: 0.96,
  roughness,
  clearcoat: 0.5,
  clearcoatRoughness: 0.06,
})

export const velvet = (baseColor: Rgba, sheenColor: Vec3.Vec3): PhysicalMaterial => ({
  ...defaultMaterial,
  baseColor,
  roughness: 0.85,
  sheenColor,
  sheenRoughness: 0.42,
})

export const glass = (
  baseColor: Rgba,
  attenuationColor: Vec3.Vec3 = Vec3.one,
  attenuationDistance = 1.2,
): PhysicalMaterial => ({
  ...defaultMaterial,
  baseColor,
  roughness: 0.06,
  clearcoat: 1,
  clearcoatRoughness: 0.04,
  transmission: 0.92,
  ior: 1.52,
  thickness: 1.1,
  attenuationColor,
  attenuationDistance,
})

export const emissive = (color: Vec3.Vec3): PhysicalMaterial => ({
  ...defaultMaterial,
  baseColor: { r: color.x, g: color.y, b: color.z, a: 1 },
  emissive: color,
})
