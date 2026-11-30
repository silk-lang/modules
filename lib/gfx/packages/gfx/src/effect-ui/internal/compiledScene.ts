import * as Camera from '../../core/Camera.ts'
import * as Err from '../../core/Error.ts'
import type * as GfxEngine from '../../effect/GfxEngine.ts'
import type * as PostFx from '../../core/PostFx.ts'
import type * as SceneFrame from '../../core/SceneFrame.ts'
import type * as Vec3 from '../../core/Vec3.ts'
import type { CompiledScene } from './compileRead.ts'
import * as InstanceSync from './instanceSync.ts'

/**
 * Whether the engine's instance table still holds `compiled`'s instances. A later compile, of this
 * tree or another, replaces them.
 */
export const holdsInstances = (
  engine: GfxEngine.GfxEngineService,
  compiled: CompiledScene,
): boolean => InstanceSync.instanceSyncFor(engine.instances).holder === compiled

/** Draws `compiled`, whose instances the engine's table must hold: see `holdsInstances`. */
export const drawCompiled = (
  engine: GfxEngine.GfxEngineService,
  compiled: CompiledScene,
  view: SceneFrame.SceneView,
): Err.GfxError | undefined =>
  InstanceSync.drawInstances(
    InstanceSync.instanceSyncFor(engine.instances),
    view,
    compiled.instanceCount,
  )

export const toSceneView = (
  compiled: CompiledScene,
  timeSec: number,
  width: number,
  height: number,
  canonicalCamera?: Camera.CanonicalCamera,
): SceneFrame.SceneView => ({
  mood: compiled.mood,
  timeSec,
  aspect: Math.max(0.001, width / Math.max(1, height)),
  camera: compiled.camera,
  ...(canonicalCamera === undefined ? {} : { canonicalCamera }),
  sun: compiled.sun,
  postfx: compiled.postfx,
  prismOrb: compiled.prismOrb,
  lights: compiled.lights,
})

export const canonicalizeCompiledCamera = (
  compiled: CompiledScene,
  width: number,
  height: number,
): Camera.CanonicalCamera | undefined => {
  const aspect = Math.max(0.001, width / Math.max(1, height))
  const res = Camera.canonicalizeSync(compiled.camera, aspect)
  return res instanceof Err.GfxError ? undefined : res
}

const vec3EqualOpt = (a: Vec3.Vec3 | undefined, b: Vec3.Vec3 | undefined): boolean =>
  a === b || (a !== undefined && b !== undefined && a.x === b.x && a.y === b.y && a.z === b.z)

export const isShaderSpecEqual = (
  a: PostFx.ShaderGraphSpec | undefined,
  b: PostFx.ShaderGraphSpec | undefined,
): boolean =>
  a === b ||
  (a !== undefined &&
    b !== undefined &&
    a.mood === b.mood &&
    a.fresnelPower === b.fresnelPower &&
    a.pulseSpeed === b.pulseSpeed &&
    a.waveScale === b.waveScale &&
    a.rimBoost === b.rimBoost &&
    a.coreFloor === b.coreFloor &&
    a.metallic === b.metallic &&
    a.roughness === b.roughness &&
    a.customWgsl === b.customWgsl &&
    vec3EqualOpt(a.baseColor, b.baseColor) &&
    vec3EqualOpt(a.rimColor, b.rimColor) &&
    vec3EqualOpt(a.coreColor, b.coreColor))
