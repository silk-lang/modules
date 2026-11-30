/**
 * `@silkui/gfx/effect` — Effect v4 services, scoped layers, frame streams, and test engine.
 */
export * as Camera from './core/Camera.ts'
export * as Error from './core/Error.ts'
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

export { defaultWasmUrl } from './engine/defaultWasmUrl.ts'
export * as RenderThread from './engine/RenderThread.ts'

export * as AssetLoader from './effect/AssetLoader.ts'
export * as GfxEngine from './effect/GfxEngine.ts'
export {
  TRANSFORM_FLOATS,
  TRANSFORM_MODE,
  TRANSFORM_MODE_COMPOSE,
  TRANSFORM_MODE_COMPOSE_ONCE,
  TRANSFORM_MODE_MATRIX,
  createTestEngine,
  frameStream,
  layer,
  layerNoDeps,
  layerTest,
  makeWasmEngine,
  nextFrame,
  type GfxEngineConfig,
  type GfxEngineService,
  type InstanceTable,
  type TestGfxEngine,
  type TestGfxEngineOptions,
  type TestShaderHistoryEntry,
  type TestTextRecord,
} from './effect/GfxEngine.ts'
