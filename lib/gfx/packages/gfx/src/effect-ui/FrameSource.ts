import { Context, Effect, Layer } from 'effect'

export interface FrameTick {
  readonly timeSec: number
  readonly dtMs: number
}

export interface FrameSourceService {
  readonly subscribe: (onTick: (tick: FrameTick) => void) => () => void
  readonly setActive: (active: boolean) => void
  readonly requestNext: () => void
  readonly isActive: () => boolean
}

export class FrameSource extends Context.Service<FrameSource, FrameSourceService>()(
  '@silkui/gfx/effect-ui/FrameSource',
) {}

export interface ManualFrameDriver {
  readonly emitTick: (dtMs?: number) => void
  readonly isActive: () => boolean
  readonly pendingRequests: () => number
  readonly subscriberCount: () => number
  readonly timeSec: () => number
}

interface BrowserRafController {
  readonly service: FrameSourceService
  readonly dispose: () => void
}

interface RafState {
  readonly subscribers: Set<(tick: FrameTick) => void>
  active: boolean
  requestedNext: boolean
  disposed: boolean
  rafId: number | undefined
  startMs: number | undefined
  lastMs: number | undefined
}

const cancelRaf = (s: RafState): void => {
  if (s.rafId !== undefined && typeof globalThis.cancelAnimationFrame === 'function') {
    globalThis.cancelAnimationFrame(s.rafId)
    s.rafId = undefined
  }
}

const scheduleRaf = (s: RafState, step: (nowMs: number) => void): void => {
  if (s.disposed || s.rafId !== undefined || (!s.active && !s.requestedNext)) return
  if (typeof globalThis.requestAnimationFrame === 'function') {
    s.rafId = globalThis.requestAnimationFrame(step)
  }
}

const createBrowserRafController = (): BrowserRafController => {
  const s: RafState = {
    subscribers: new Set(),
    active: false,
    requestedNext: false,
    disposed: false,
    rafId: undefined,
    startMs: undefined,
    lastMs: undefined,
  }
  const step = (nowMs: number): void => {
    s.rafId = undefined
    if (s.disposed) return
    s.startMs ??= nowMs
    const prev = s.lastMs ?? nowMs
    s.lastMs = nowMs
    s.requestedNext = false
    const tick: FrameTick = {
      timeSec: (nowMs - s.startMs) * 0.001,
      dtMs: Math.min(100, Math.max(0, nowMs - prev)),
    }
    for (const cb of Array.from(s.subscribers)) cb(tick)
    if ((s.active || s.requestedNext) && !s.disposed) scheduleRaf(s, step)
  }
  return {
    service: makeBrowserService(
      s.subscribers,
      () => s.active,
      (next) => {
        s.active = next
        if (next) scheduleRaf(s, step)
        else if (!s.requestedNext) cancelRaf(s)
      },
      () => {
        s.requestedNext = true
        scheduleRaf(s, step)
      },
    ),
    dispose: () => {
      s.disposed = true
      cancelRaf(s)
      s.subscribers.clear()
    },
  }
}

const makeBrowserService = (
  subscribers: Set<(tick: FrameTick) => void>,
  isActive: () => boolean,
  setActive: (active: boolean) => void,
  requestNext: () => void,
): FrameSourceService => ({
  subscribe: (onTick) => {
    subscribers.add(onTick)
    return () => {
      subscribers.delete(onTick)
    }
  },
  setActive,
  requestNext,
  isActive,
})

const makeBrowserFrameSource = Effect.acquireRelease(
  Effect.sync(createBrowserRafController),
  ({ dispose }) =>
    Effect.sync(() => {
      dispose()
    }),
).pipe(Effect.map(({ service }) => service))

export const layerBrowser: Layer.Layer<FrameSource> = Layer.effect(
  FrameSource,
  makeBrowserFrameSource,
)

export const layerManual = (): {
  readonly layer: Layer.Layer<FrameSource>
  readonly driver: ManualFrameDriver
} => {
  const subscribers = new Set<(tick: FrameTick) => void>()
  let active = false
  let pendingReqs = 0
  let currentTimeSec = 0

  const service: FrameSourceService = {
    subscribe: (onTick) => {
      subscribers.add(onTick)
      return () => {
        subscribers.delete(onTick)
      }
    },
    setActive: (next) => {
      active = next
    },
    requestNext: () => {
      pendingReqs++
    },
    isActive: () => active,
  }

  const driver: ManualFrameDriver = {
    emitTick: (dtMs = 16.6667) => {
      currentTimeSec += dtMs * 0.001
      const tick: FrameTick = { timeSec: currentTimeSec, dtMs }
      for (const cb of Array.from(subscribers)) cb(tick)
    },
    isActive: () => active,
    pendingRequests: () => pendingReqs,
    subscriberCount: () => subscribers.size,
    timeSec: () => currentTimeSec,
  }

  return { layer: Layer.succeed(FrameSource, service), driver }
}
