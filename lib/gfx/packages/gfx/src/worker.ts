/**
 * `@silkui/gfx/worker` — OffscreenCanvas Web Worker render thread (zero `effect` dependency).
 */
export {
  connect,
  serve,
  type RenderThread,
  type RenderThreadOptions,
} from './engine/RenderThread.ts'

export {
  TRANSFORM_FLOATS,
  TRANSFORM_MODE,
  TRANSFORM_MODE_COMPOSE,
  TRANSFORM_MODE_COMPOSE_ONCE,
  TRANSFORM_MODE_MATRIX,
} from './engine/instanceTable.ts'
