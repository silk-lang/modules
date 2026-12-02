/** Axis-aligned layout rectangle for FLIP layout transitions. */
export interface FlipRect {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

/** Transform offset mapping an element's `last` box back to its `first` box. */
export interface FlipDelta {
  readonly dx: number
  readonly dy: number
  readonly scaleX: number
  readonly scaleY: number
}

export type FlipEasing = (t: number) => number

export interface FlipAnimatorOptions {
  readonly durationSec?: number | undefined
  readonly easing?: FlipEasing | undefined
}

export interface FlipAnimator {
  readonly captureFirst: (rects: Readonly<Record<string, FlipRect>>) => void
  readonly playToLast: (rects: Readonly<Record<string, FlipRect>>, startSec: number) => void
  readonly sample: (nowSec: number) => Readonly<Record<string, FlipDelta>>
  readonly sampleRects: (nowSec: number) => Readonly<Record<string, FlipRect>>
  readonly isAnimating: (nowSec: number) => boolean
  readonly reset: () => void
}

const clamp01 = (v: number): number => (v <= 0 ? 0 : v >= 1 ? 1 : v)

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t

/** Default cubic ease-out curve matching interactive layout transitions. */
export const easeOutCubic: FlipEasing = (t) => {
  const c = 1 - clamp01(t)
  return 1 - c * c * c
}

/** Computes the inverse delta mapping `last` back to `first` (at normalized `t = 0`). */
export const invertRect = (first: FlipRect, last: FlipRect): FlipDelta => ({
  dx: first.x - last.x,
  dy: first.y - last.y,
  scaleX: last.width > 0 ? first.width / last.width : 1,
  scaleY: last.height > 0 ? first.height / last.height : 1,
})

/** Interpolates the inverse FLIP delta from `t = 0` (`invertRect`) to `t = 1` (identity). */
export const interpolateFlip = (
  first: FlipRect,
  last: FlipRect,
  t: number,
  easing: FlipEasing = easeOutCubic,
): FlipDelta => {
  const inv = invertRect(first, last)
  const k = easing(clamp01(t))
  return {
    dx: lerp(inv.dx, 0, k),
    dy: lerp(inv.dy, 0, k),
    scaleX: lerp(inv.scaleX, 1, k),
    scaleY: lerp(inv.scaleY, 1, k),
  }
}

/** Interpolates world/layout bounds directly between `first` and `last` at progress `t`. */
export const interpolateFlipDelta = (
  first: FlipRect,
  last: FlipRect,
  t: number,
  easing: FlipEasing = easeOutCubic,
): FlipRect => {
  const k = easing(clamp01(t))
  return {
    x: lerp(first.x, last.x, k),
    y: lerp(first.y, last.y, k),
    width: lerp(first.width, last.width, k),
    height: lerp(first.height, last.height, k),
  }
}

/** Creates a keyed multi-item FLIP (First-Last-Invert-Play) controller. */
export const createFlipAnimator = (options: FlipAnimatorOptions = {}): FlipAnimator => {
  const durationSec = Math.max(0.001, options.durationSec ?? 0.35)
  const easing = options.easing ?? easeOutCubic
  let firstMap: Record<string, FlipRect> = {}
  let lastMap: Record<string, FlipRect> = {}
  let startedAtSec = 0
  let playing = false

  const progressAt = (nowSec: number): number =>
    !playing || !Number.isFinite(nowSec) ? 1 : clamp01((nowSec - startedAtSec) / durationSec)

  return {
    captureFirst: (rects) => {
      firstMap = { ...rects }
      playing = false
    },
    playToLast: (rects, startSec) => {
      lastMap = { ...rects }
      startedAtSec = Number.isFinite(startSec) ? startSec : 0
      playing = true
    },
    sample: (nowSec) => {
      const t = progressAt(nowSec)
      const out: Record<string, FlipDelta> = {}
      for (const [id, last] of Object.entries(lastMap)) {
        const first = firstMap[id]
        out[id] =
          first === undefined || t >= 1
            ? { dx: 0, dy: 0, scaleX: 1, scaleY: 1 }
            : interpolateFlip(first, last, t, easing)
      }
      if (t >= 1) playing = false
      return out
    },
    sampleRects: (nowSec) => {
      const t = progressAt(nowSec)
      const out: Record<string, FlipRect> = {}
      for (const [id, last] of Object.entries(lastMap)) {
        const first = firstMap[id]
        out[id] = first === undefined || t >= 1 ? last : interpolateFlipDelta(first, last, t, easing)
      }
      if (t >= 1) playing = false
      return out
    },
    isAnimating: (nowSec) => playing && progressAt(nowSec) < 1,
    reset: () => {
      firstMap = {}
      lastMap = {}
      playing = false
    },
  }
}
