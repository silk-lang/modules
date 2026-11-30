import type * as Camera from './Camera.ts'
import type * as Geometry from './Geometry.ts'
import type * as Light from './Light.ts'
import type * as Mat4 from './Mat4.ts'
import type * as Material from './Material.ts'
import type * as PostFx from './PostFx.ts'

export interface MeshDraw {
  readonly geometry: Geometry.GeometryKind
  readonly textSlot?: number | undefined
  readonly unlit?: boolean | undefined
  readonly modelMat4: Mat4.Mat4
  readonly material: Material.PhysicalMaterial
}

export interface TextExtrudeOptions {
  readonly weight: number
  readonly depth: number
  readonly bevel: number
}

export interface TextMeshMetrics {
  readonly triangleCount: number
  readonly minX: number
  readonly minY: number
  readonly minZ: number
  readonly maxX: number
  readonly maxY: number
  readonly maxZ: number
}

export interface SceneFrame {
  /** Environment palette preset; defaults to `'cyber'`. */
  readonly mood?: PostFx.Mood | undefined
  readonly timeSec: number
  readonly aspect: number
  readonly camera: Camera.Camera
  readonly canonicalCamera?: Camera.CanonicalCamera | undefined
  readonly sun: Light.SunLight
  readonly postfx: PostFx.PostFxConfig
  /** Optional refractive/shader-graph orb; defaults to disabled (`PostFx.defaultPrismOrb`). */
  readonly prismOrb?: PostFx.PrismOrbConfig | undefined
  readonly meshes: ReadonlyArray<MeshDraw>
  readonly lights: ReadonlyArray<Light.PointLight>
}

/** Everything a frame needs except its meshes: camera, lights, sun, mood and post effects. */
export type SceneView = Omit<SceneFrame, 'meshes'>

/** What a retained instance draws. Its transform lives in the instance table's `models` array. */
export interface InstanceSpec {
  readonly geometry: Geometry.GeometryKind
  readonly textSlot?: number | undefined
  readonly unlit?: boolean | undefined
  readonly material: Material.PhysicalMaterial
}

export type ShaderUpdateOutcome = 'applied' | 'superseded'

export interface EngineStats {
  readonly width: number
  readonly height: number
  readonly frameCount: number
  readonly activeTextSlots: number
  readonly disposed: boolean
  readonly deviceLost: boolean
}
