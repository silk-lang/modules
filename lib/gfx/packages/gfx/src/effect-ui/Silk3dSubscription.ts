import { Subscription } from '@effect/ui'
import type * as Err from '../core/Error.ts'
import * as Context from 'effect/Context'
import type { FrameTick } from './FrameSource.ts'
import type { WheelEventData } from './PointerSource.ts'

export interface ResizeEvent {
  readonly width: number
  readonly height: number
}

export interface ShaderStatusEvent {
  readonly status: 'applied' | 'superseded' | 'failed'
  readonly error?: Err.GfxError | undefined
}

export interface CanvasDragEvent {
  readonly deltaNdcX: number
  readonly deltaNdcY: number
  readonly deltaX: number
  readonly deltaY: number
}

export interface GlobalEventMap {
  readonly frame: FrameTick
  readonly resize: ResizeEvent
  readonly deviceLost: Err.DeviceLost
  readonly shaderStatus: ShaderStatusEvent
  readonly wheel: WheelEventData
  readonly canvasDrag: CanvasDragEvent
}

export interface GlobalEventsService {
  readonly emit: <K extends keyof GlobalEventMap>(event: K, payload: GlobalEventMap[K]) => void
  readonly listen: <K extends keyof GlobalEventMap>(
    event: K,
    cb: (payload: GlobalEventMap[K]) => void,
  ) => () => void
  readonly listenerCount: (event: keyof GlobalEventMap) => number
}

interface EventChannel<T> {
  readonly emit: (payload: T) => void
  readonly listen: (cb: (payload: T) => void) => () => void
  readonly count: () => number
}

const makeChannel = <T>(onChange?: (size: number) => void): EventChannel<T> => {
  const set = new Set<(payload: T) => void>()
  return {
    emit: (payload) => {
      for (const cb of Array.from(set)) cb(payload)
    },
    listen: (cb) => {
      set.add(cb)
      onChange?.(set.size)
      return () => {
        set.delete(cb)
        onChange?.(set.size)
      }
    },
    count: () => set.size,
  }
}

export const makeGlobalEvents = (
  onFrameListenerChange?: (count: number) => void,
): GlobalEventsService => {
  const channels: { readonly [K in keyof GlobalEventMap]: EventChannel<GlobalEventMap[K]> } = {
    frame: makeChannel<FrameTick>(onFrameListenerChange),
    resize: makeChannel<ResizeEvent>(),
    deviceLost: makeChannel<Err.DeviceLost>(),
    shaderStatus: makeChannel<ShaderStatusEvent>(),
    wheel: makeChannel<WheelEventData>(),
    canvasDrag: makeChannel<CanvasDragEvent>(),
  }

  return {
    emit: (event, payload) => {
      channels[event].emit(payload)
    },
    listen: (event, cb) => channels[event].listen(cb),
    listenerCount: (event) => channels[event].count(),
  }
}

export const GlobalEvents = Context.Reference<GlobalEventsService>('@silkui/gfx/effect-ui/GlobalEvents', {
  defaultValue: () => makeGlobalEvents(),
})

const subscribeEvent = <K extends keyof GlobalEventMap, Msg>(
  subName: string,
  eventName: K,
  handler: (payload: GlobalEventMap[K]) => Msg | undefined,
): Subscription.Subscription<Msg> =>
  Subscription.direct(subName, undefined, handler, (ctx, controls) => {
    const events = Context.get(ctx, GlobalEvents)
    return events.listen(eventName, (payload) => {
      controls.enter((latest) => {
        const msg = latest(payload)
        if (msg !== undefined) controls.emit(msg)
      })
    })
  })

export const onFrame = <Msg>(
  handler: (tick: FrameTick) => Msg | undefined,
): Subscription.Subscription<Msg> => subscribeEvent('silk3d/frame', 'frame', handler)

export const onResize = <Msg>(
  handler: (event: ResizeEvent) => Msg | undefined,
): Subscription.Subscription<Msg> => subscribeEvent('silk3d/resize', 'resize', handler)

export const onDeviceLost = <Msg>(
  handler: (error: Err.DeviceLost) => Msg | undefined,
): Subscription.Subscription<Msg> => subscribeEvent('silk3d/deviceLost', 'deviceLost', handler)

export const onShaderStatus = <Msg>(
  handler: (event: ShaderStatusEvent) => Msg | undefined,
): Subscription.Subscription<Msg> => subscribeEvent('silk3d/shaderStatus', 'shaderStatus', handler)

export const onWheel = <Msg>(
  handler: (event: WheelEventData) => Msg | undefined,
): Subscription.Subscription<Msg> => subscribeEvent('silk3d/wheel', 'wheel', handler)

export const onCanvasDrag = <Msg>(
  handler: (event: CanvasDragEvent) => Msg | undefined,
): Subscription.Subscription<Msg> => subscribeEvent('silk3d/canvasDrag', 'canvasDrag', handler)
