import { Context, Effect, Layer } from 'effect'
import type { PointerInputSample } from './PointerGesture.ts'

export interface PointerEventData {
  readonly kind: 'down' | 'move' | 'up' | 'leave'
  readonly sample: PointerInputSample
}

export interface WheelEventData {
  readonly deltaX: number
  readonly deltaY: number
  readonly deltaZ: number
  readonly ndcX: number
  readonly ndcY: number
  readonly clientX: number
  readonly clientY: number
}

export interface PointerSourceService {
  readonly onPointer: (cb: (ev: PointerEventData) => void) => () => void
  readonly onWheel: (cb: (ev: WheelEventData) => void) => () => void
}

export class PointerSource extends Context.Service<PointerSource, PointerSourceService>()(
  '@silkui/gfx/effect-ui/PointerSource',
) {}

export interface ManualPointerDriver {
  readonly emitPointer: (ev: PointerEventData) => void
  readonly emitWheel: (ev: WheelEventData) => void
}

const sampleFromDom = (
  canvas: HTMLCanvasElement,
  ev: PointerEvent | MouseEvent | WheelEvent,
): PointerInputSample => {
  const rect = canvas.getBoundingClientRect()
  const w = Math.max(1, rect.width)
  const h = Math.max(1, rect.height)
  const ndcX = ((ev.clientX - rect.left) / w) * 2 - 1
  const ndcY = 1 - ((ev.clientY - rect.top) / h) * 2
  return {
    ndcX,
    ndcY,
    clientX: ev.clientX,
    clientY: ev.clientY,
    button: ev.button,
    buttons: ev.buttons,
    shiftKey: ev.shiftKey,
    ctrlKey: ev.ctrlKey,
    altKey: ev.altKey,
    metaKey: ev.metaKey,
  }
}

const bindCanvasListeners = (
  canvas: HTMLCanvasElement,
  pointerListeners: Set<(ev: PointerEventData) => void>,
  wheelListeners: Set<(ev: WheelEventData) => void>,
): (() => void) => {
  const ac = new AbortController()
  for (const kind of ['down', 'move', 'up', 'leave'] as const) {
    canvas.addEventListener(
      `pointer${kind}`,
      (ev: PointerEvent) => {
        const data: PointerEventData = { kind, sample: sampleFromDom(canvas, ev) }
        for (const cb of Array.from(pointerListeners)) cb(data)
      },
      { signal: ac.signal },
    )
  }
  canvas.addEventListener(
    'wheel',
    (e) => {
      const s = sampleFromDom(canvas, e)
      const data: WheelEventData = {
        deltaX: e.deltaX,
        deltaY: e.deltaY,
        deltaZ: e.deltaZ,
        ndcX: s.ndcX,
        ndcY: s.ndcY,
        clientX: s.clientX,
        clientY: s.clientY,
      }
      for (const cb of Array.from(wheelListeners)) cb(data)
    },
    { signal: ac.signal, passive: true },
  )
  return () => {
    ac.abort()
    pointerListeners.clear()
    wheelListeners.clear()
  }
}

export const layerCanvas = (canvas: HTMLCanvasElement): Layer.Layer<PointerSource> =>
  Layer.effect(
    PointerSource,
    Effect.acquireRelease(
      Effect.sync(() => {
        const pointerListeners = new Set<(ev: PointerEventData) => void>()
        const wheelListeners = new Set<(ev: WheelEventData) => void>()
        const cleanup = bindCanvasListeners(canvas, pointerListeners, wheelListeners)
        const service: PointerSourceService = {
          onPointer: (cb) => {
            pointerListeners.add(cb)
            return () => {
              pointerListeners.delete(cb)
            }
          },
          onWheel: (cb) => {
            wheelListeners.add(cb)
            return () => {
              wheelListeners.delete(cb)
            }
          },
        }
        return { service, cleanup }
      }),
      ({ cleanup }) => Effect.sync(cleanup),
    ).pipe(Effect.map(({ service }) => service)),
  )

export const layerManual = (): {
  readonly layer: Layer.Layer<PointerSource>
  readonly driver: ManualPointerDriver
} => {
  const pointerListeners = new Set<(ev: PointerEventData) => void>()
  const wheelListeners = new Set<(ev: WheelEventData) => void>()

  const service: PointerSourceService = {
    onPointer: (cb) => {
      pointerListeners.add(cb)
      return () => {
        pointerListeners.delete(cb)
      }
    },
    onWheel: (cb) => {
      wheelListeners.add(cb)
      return () => {
        wheelListeners.delete(cb)
      }
    },
  }

  return {
    layer: Layer.succeed(PointerSource, service),
    driver: {
      emitPointer: (ev) => {
        for (const cb of Array.from(pointerListeners)) cb(ev)
      },
      emitWheel: (ev) => {
        for (const cb of Array.from(wheelListeners)) cb(ev)
      },
    },
  }
}
