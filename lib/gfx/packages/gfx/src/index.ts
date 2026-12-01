/**
 * `@silkui/gfx` — Plain TypeScript WebGPU 3D graphics engine powered by Silk WASM.
 *
 * Zero runtime dependency on `effect` or `@effect/ui`. For Effect v4 services and layers use
 * `@silkui/gfx/effect`; for `@effect/ui` 3D components use `@silkui/gfx/effect-ui`; for dedicated
 * Web Worker rendering use `@silkui/gfx/worker`.
 */
export * as Camera from './core/Camera.ts'
export * as CaptionBinder from './core/CaptionBinder.ts'
export * as Error from './core/Error.ts'
export * as FlipAnimator from './core/FlipAnimator.ts'
export * as FramePacket from './core/FramePacket.ts'
export * as Geometry from './core/Geometry.ts'
export * as Light from './core/Light.ts'
export * as Mat4 from './core/Mat4.ts'
export * as Material from './core/Material.ts'
export * as PostFx from './core/PostFx.ts'
export * as Ray from './core/Ray.ts'
export * as SceneFrame from './core/SceneFrame.ts'
export * as Transform from './core/Transform.ts'
export * as Vec3 from './core/Vec3.ts'
export * as VectorScene from './core/VectorScene.ts'

export {
  createEngine,
  measureTypedFrameEncodeMs,
  type BindgenCanonicalCamera,
  type BindgenGeometryKind,
  type BindgenMeshDraw,
  type BindgenMood,
  type BindgenPhysicalMaterial,
  type BindgenPointLight,
  type BindgenPostFxConfig,
  type BindgenPrismOrbConfig,
  type BindgenSunLight,
  type BindgenVec3,
  type CreateEngineOptions,
  type CustomMeshHandle,
  type EngineProfile,
  type FontAxisSetting,
  type GfxEngine,
  type PlaneRaycastHit,
  type ShapedTextExtrudeOptions,
  type ShapedTextMeshResult,
  type SparseMeshDraw,
  type SurfaceHandle,
  type SvgExtrudeMeshResult,
  type SvgExtrudeOptions,
  type SvgHitResult,
  type SvgSecurityMode,
  type TypedSceneFrame,
  type UiHitMirrorEntry,
  type UiSurfaceExtrudeInput,
  type UiSurfaceExtrudeOptions,
  type WasmSource,
  type WorldPlaneConfig,
} from './engine/createEngine.ts'

export { defaultWasmUrl } from './engine/defaultWasmUrl.ts'

export {
  TRANSFORM_FLOATS,
  TRANSFORM_MODE,
  TRANSFORM_MODE_COMPOSE,
  TRANSFORM_MODE_COMPOSE_ONCE,
  TRANSFORM_MODE_MATRIX,
  type InstanceTable,
} from './engine/instanceTable.ts'

export * as RenderThread from './engine/RenderThread.ts'
export { type GpuPrewarm, prewarm } from './engine/WasmHost.ts'
