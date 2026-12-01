/** 2D point in vector path space. */
export interface Vec2 {
  readonly x: number
  readonly y: number
}

export type PathCommand =
  | { readonly kind: 'moveTo'; readonly x: number; readonly y: number }
  | { readonly kind: 'lineTo'; readonly x: number; readonly y: number }
  | {
      readonly kind: 'quadTo'
      readonly cx: number
      readonly cy: number
      readonly x: number
      readonly y: number
    }
  | {
      readonly kind: 'cubicTo'
      readonly c1x: number
      readonly c1y: number
      readonly c2x: number
      readonly c2y: number
      readonly x: number
      readonly y: number
    }
  | { readonly kind: 'close' }

export interface TrimRange {
  readonly start: number
  readonly end: number
  readonly offset?: number | undefined
}

export interface VectorLayer {
  readonly id: string
  readonly commands: readonly PathCommand[]
  readonly stroke?: string | undefined
  readonly strokeWidth?: number | undefined
  readonly fill?: string | undefined
  readonly strokeLinecap?: 'butt' | 'round' | 'square' | undefined
  readonly strokeLinejoin?: 'miter' | 'round' | 'bevel' | undefined
  readonly opacity?: number | undefined
  readonly trim?: TrimRange | undefined
}

export interface VectorSvgOptions {
  readonly viewBox?: string | undefined
  readonly background?: string | undefined
  readonly tolerance?: number | undefined
}

export interface VectorScene {
  readonly width: number
  readonly height: number
  readonly addLayer: (layer: VectorLayer) => void
  readonly setLayerTrim: (id: string, trim: TrimRange | undefined) => void
  readonly updateLayer: (id: string, patch: Partial<Omit<VectorLayer, 'id'>>) => void
  readonly removeLayer: (id: string) => void
  readonly layers: () => readonly VectorLayer[]
  readonly toSvg: (options?: VectorSvgOptions) => string
}

const dist2 = (ax: number, ay: number, bx: number, by: number): number => {
  const dx = bx - ax
  const dy = by - ay
  return Math.sqrt(dx * dx + dy * dy)
}

const subdivideQuad = (
  ax: number,
  ay: number,
  cx: number,
  cy: number,
  bx: number,
  by: number,
  tol: number,
  depth: number,
  out: Vec2[],
): void => {
  const mx = (ax + 2 * cx + bx) * 0.25
  const my = (ay + 2 * cy + by) * 0.25
  const lx = (ax + bx) * 0.5
  const ly = (ay + by) * 0.5
  if (depth >= 8 || dist2(mx, my, lx, ly) <= tol) {
    out.push({ x: bx, y: by })
    return
  }
  const q1x = (ax + cx) * 0.5
  const q1y = (ay + cy) * 0.5
  const q2x = (cx + bx) * 0.5
  const q2y = (cy + by) * 0.5
  subdivideQuad(ax, ay, q1x, q1y, mx, my, tol, depth + 1, out)
  subdivideQuad(mx, my, q2x, q2y, bx, by, tol, depth + 1, out)
}

const subdivideCubic = (
  p0x: number,
  p0y: number,
  p1x: number,
  p1y: number,
  p2x: number,
  p2y: number,
  p3x: number,
  p3y: number,
  tol: number,
  depth: number,
  out: Vec2[],
): void => {
  const d1 = Math.abs((p1x - p0x) * (p3y - p0y) - (p1y - p0y) * (p3x - p0x))
  const d2 = Math.abs((p2x - p0x) * (p3y - p0y) - (p2y - p0y) * (p3x - p0x))
  const chord = dist2(p0x, p0y, p3x, p3y)
  if (depth >= 8 || d1 + d2 <= tol * Math.max(1, chord)) {
    out.push({ x: p3x, y: p3y })
    return
  }
  const m01x = (p0x + p1x) * 0.5
  const m01y = (p0y + p1y) * 0.5
  const m12x = (p1x + p2x) * 0.5
  const m12y = (p1y + p2y) * 0.5
  const m23x = (p2x + p3x) * 0.5
  const m23y = (p2y + p3y) * 0.5
  const m012x = (m01x + m12x) * 0.5
  const m012y = (m01y + m12y) * 0.5
  const m123x = (m12x + m23x) * 0.5
  const m123y = (m12y + m23y) * 0.5
  const midx = (m012x + m123x) * 0.5
  const midy = (m012y + m123y) * 0.5
  subdivideCubic(p0x, p0y, m01x, m01y, m012x, m012y, midx, midy, tol, depth + 1, out)
  subdivideCubic(midx, midy, m123x, m123y, m23x, m23y, p3x, p3y, tol, depth + 1, out)
}

/** Flattens `commands` into independent polyline subpaths. */
export const flattenSubpaths = (
  commands: readonly PathCommand[],
  tolerance = 0.5,
): readonly (readonly Vec2[])[] => {
  const tol = Math.max(0.05, tolerance)
  const subpaths: Vec2[][] = []
  let current: Vec2[] = []
  let startX = 0
  let startY = 0
  let curX = 0
  let curY = 0

  const finishCurrent = (): void => {
    if (current.length > 0) {
      subpaths.push(current)
      current = []
    }
  }

  for (const cmd of commands) {
    switch (cmd.kind) {
      case 'moveTo':
        finishCurrent()
        startX = cmd.x
        startY = cmd.y
        curX = cmd.x
        curY = cmd.y
        current.push({ x: curX, y: curY })
        break
      case 'lineTo':
        if (current.length === 0) current.push({ x: curX, y: curY })
        curX = cmd.x
        curY = cmd.y
        current.push({ x: curX, y: curY })
        break
      case 'quadTo':
        if (current.length === 0) current.push({ x: curX, y: curY })
        subdivideQuad(curX, curY, cmd.cx, cmd.cy, cmd.x, cmd.y, tol, 0, current)
        curX = cmd.x
        curY = cmd.y
        break
      case 'cubicTo':
        if (current.length === 0) current.push({ x: curX, y: curY })
        subdivideCubic(
          curX,
          curY,
          cmd.c1x,
          cmd.c1y,
          cmd.c2x,
          cmd.c2y,
          cmd.x,
          cmd.y,
          tol,
          0,
          current,
        )
        curX = cmd.x
        curY = cmd.y
        break
      case 'close':
        if (current.length > 0 && (curX !== startX || curY !== startY)) {
          current.push({ x: startX, y: startY })
        }
        curX = startX
        curY = startY
        break
    }
  }
  finishCurrent()
  return subpaths
}

/** Flattens `commands` into a single array of vertices. */
export const flattenCommands = (
  commands: readonly PathCommand[],
  tolerance = 0.5,
): readonly Vec2[] => flattenSubpaths(commands, tolerance).flat()

/** Computes total polyline arc length. */
export const polylineLength = (points: readonly Vec2[]): number => {
  let total = 0
  for (let i = 1; i < points.length; i++) {
    const prev = points[i - 1]!
    const next = points[i]!
    total += dist2(prev.x, prev.y, next.x, next.y)
  }
  return total
}

const sliceDistanceRange = (
  points: readonly Vec2[],
  d0: number,
  d1: number,
): readonly Vec2[] => {
  if (points.length < 2 || d1 <= d0) return []
  const out: Vec2[] = []
  let acc = 0
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!
    const b = points[i]!
    const seg = dist2(a.x, a.y, b.x, b.y)
    if (seg <= 0) continue
    const nextAcc = acc + seg
    if (nextAcc >= d0 && acc <= d1) {
      const tStart = Math.max(0, (d0 - acc) / seg)
      const tEnd = Math.min(1, (d1 - acc) / seg)
      if (tEnd > tStart) {
        const sx = a.x + (b.x - a.x) * tStart
        const sy = a.y + (b.y - a.y) * tStart
        const ex = a.x + (b.x - a.x) * tEnd
        const ey = a.y + (b.y - a.y) * tEnd
        const last = out.at(-1)
        if (last === undefined || Math.abs(last.x - sx) > 1e-5 || Math.abs(last.y - sy) > 1e-5) {
          out.push({ x: sx, y: sy })
        }
        out.push({ x: ex, y: ey })
      }
    }
    acc = nextAcc
    if (acc >= d1) break
  }
  return out
}

const wrapUnit = (v: number): number => {
  const m = v % 1
  return m < 0 ? m + 1 : m
}

const clamp01 = (v: number): number => (v <= 0 ? 0 : v >= 1 ? 1 : v)

const computeTrimIntervals = (
  range: TrimRange,
): readonly (readonly [number, number])[] => {
  const a = clamp01(Math.min(range.start, range.end))
  const b = clamp01(Math.max(range.start, range.end))
  const span = b - a
  if (span <= 0) return []
  if (span >= 1) return [[0, 1]]
  const shift = wrapUnit(range.offset ?? 0)
  const s = wrapUnit(a + shift)
  const e = s + span
  return e <= 1
    ? [[s, e]]
    : [
        [s, 1],
        [0, e - 1],
      ]
}

/** Trims a polyline to normalized `[start, end]` shifted by wrapping `offset`, returning vertex runs. */
export const trimPolyline = (
  points: readonly Vec2[],
  start: number,
  end: number,
  offset = 0,
): readonly Vec2[] => {
  const total = polylineLength(points)
  if (total <= 0) return []
  const intervals = computeTrimIntervals({ start, end, offset })
  const out: Vec2[] = []
  for (const [lo, hi] of intervals) {
    out.push(...sliceDistanceRange(points, lo * total, hi * total))
  }
  return out
}

/** Trims `commands` to normalized `[start, end]` + `offset` (matching Silk `trim_path`). */
export const trimPath = (
  commands: readonly PathCommand[],
  range: TrimRange,
  tolerance = 0.5,
): readonly PathCommand[] => {
  const subpaths = flattenSubpaths(commands, tolerance)
  const intervals = computeTrimIntervals(range)
  if (intervals.length === 0 || subpaths.length === 0) return []
  const out: PathCommand[] = []
  for (const pts of subpaths) {
    const total = polylineLength(pts)
    if (total <= 0) continue
    for (const [lo, hi] of intervals) {
      const piece = sliceDistanceRange(pts, lo * total, hi * total)
      if (piece.length >= 2) {
        const first = piece[0]!
        out.push({ kind: 'moveTo', x: first.x, y: first.y })
        for (let i = 1; i < piece.length; i++) {
          const p = piece[i]!
          out.push({ kind: 'lineTo', x: p.x, y: p.y })
        }
      }
    }
  }
  return out
}

const fmt = (n: number): string => {
  const rounded = Math.round(n * 1000) / 1000
  return Number.isFinite(rounded) ? String(rounded) : '0'
}

/** Formats vector path commands into an SVG `d` attribute string. */
export const commandsToSvgPath = (commands: readonly PathCommand[]): string =>
  commands
    .map((cmd) => {
      switch (cmd.kind) {
        case 'moveTo':
          return `M ${fmt(cmd.x)} ${fmt(cmd.y)}`
        case 'lineTo':
          return `L ${fmt(cmd.x)} ${fmt(cmd.y)}`
        case 'quadTo':
          return `Q ${fmt(cmd.cx)} ${fmt(cmd.cy)} ${fmt(cmd.x)} ${fmt(cmd.y)}`
        case 'cubicTo':
          return `C ${fmt(cmd.c1x)} ${fmt(cmd.c1y)} ${fmt(cmd.c2x)} ${fmt(cmd.c2y)} ${fmt(cmd.x)} ${fmt(cmd.y)}`
        case 'close':
          return 'Z'
      }
    })
    .join(' ')

const escAttr = (v: string): string =>
  v.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')

/** Serializes trimmed/untrimmed `VectorLayer`s into a self-contained SVG document. */
export const buildVectorSvg = (
  width: number,
  height: number,
  layers: readonly VectorLayer[],
  options: VectorSvgOptions = {},
): string => {
  const w = Math.max(1, width)
  const h = Math.max(1, height)
  const vb = options.viewBox ?? `0 0 ${fmt(w)} ${fmt(h)}`
  const tol = options.tolerance ?? 0.5
  const body: string[] = []
  if (options.background !== undefined) {
    body.push(`<rect width="${fmt(w)}" height="${fmt(h)}" fill="${escAttr(options.background)}" />`)
  }
  for (const layer of layers) {
    const cmds = layer.trim === undefined ? layer.commands : trimPath(layer.commands, layer.trim, tol)
    const d = commandsToSvgPath(cmds)
    if (d.length === 0) continue
    const attrs = [
      `id="${escAttr(layer.id)}"`,
      `d="${d}"`,
      `fill="${escAttr(layer.fill ?? 'none')}"`,
    ]
    if (layer.stroke !== undefined) attrs.push(`stroke="${escAttr(layer.stroke)}"`)
    if (layer.strokeWidth !== undefined) attrs.push(`stroke-width="${fmt(layer.strokeWidth)}"`)
    if (layer.strokeLinecap !== undefined) attrs.push(`stroke-linecap="${layer.strokeLinecap}"`)
    if (layer.strokeLinejoin !== undefined) attrs.push(`stroke-linejoin="${layer.strokeLinejoin}"`)
    if (layer.opacity !== undefined) attrs.push(`opacity="${fmt(layer.opacity)}"`)
    body.push(`<path ${attrs.join(' ')} />`)
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${fmt(w)}" height="${fmt(h)}" viewBox="${escAttr(vb)}">${body.join('')}</svg>`
}

/** Creates an incremental procedural SVG layer scene controller. */
export const createVectorScene = (width: number, height: number): VectorScene => {
  const list: VectorLayer[] = []
  return {
    width,
    height,
    addLayer: (layer) => {
      const idx = list.findIndex((l) => l.id === layer.id)
      if (idx >= 0) list[idx] = layer
      else list.push(layer)
    },
    setLayerTrim: (id, trim) => {
      const idx = list.findIndex((l) => l.id === id)
      const prev = list[idx]
      if (prev === undefined) return
      list[idx] =
        trim === undefined
          ? {
              id: prev.id,
              commands: prev.commands,
              ...(prev.stroke === undefined ? {} : { stroke: prev.stroke }),
              ...(prev.strokeWidth === undefined ? {} : { strokeWidth: prev.strokeWidth }),
              ...(prev.fill === undefined ? {} : { fill: prev.fill }),
              ...(prev.strokeLinecap === undefined ? {} : { strokeLinecap: prev.strokeLinecap }),
              ...(prev.strokeLinejoin === undefined ? {} : { strokeLinejoin: prev.strokeLinejoin }),
              ...(prev.opacity === undefined ? {} : { opacity: prev.opacity }),
            }
          : { ...prev, trim }
    },
    updateLayer: (id, patch) => {
      const idx = list.findIndex((l) => l.id === id)
      const prev = list[idx]
      if (prev === undefined) return
      list[idx] = { ...prev, ...patch, id }
    },
    removeLayer: (id) => {
      const idx = list.findIndex((l) => l.id === id)
      if (idx >= 0) list.splice(idx, 1)
    },
    layers: () => list.slice(),
    toSvg: (options) => buildVectorSvg(width, height, list, options),
  }
}
