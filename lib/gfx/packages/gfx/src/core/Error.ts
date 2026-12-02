/**
 * Plain tagged domain errors with zero runtime dependencies.
 *
 * Every error extends `Error` with a literal `readonly _tag`, so callers in plain TypeScript can
 * narrow via `instanceof` or `err._tag` while Effect v4 callers can catch them directly with
 * `Effect.catchTag('GfxError', ...)`.
 */

export class WebGpuUnsupported extends Error {
  readonly _tag = 'WebGpuUnsupported' as const
  readonly detail?: string | undefined

  constructor(props: { readonly detail?: string | undefined } = {}) {
    super(
      props.detail !== undefined && props.detail.length > 0
        ? `WebGPU unavailable: ${props.detail}`
        : 'WebGPU unavailable',
    )
    this.name = 'WebGpuUnsupported'
    this.detail = props.detail
  }
}

export class CanvasContextUnavailable extends Error {
  readonly _tag = 'CanvasContextUnavailable' as const
  readonly selector: string

  constructor(props: { readonly selector: string }) {
    super(`WebGPU canvas context unavailable for "${props.selector}"`)
    this.name = 'CanvasContextUnavailable'
    this.selector = props.selector
  }
}

export class AssetFetchFailed extends Error {
  readonly _tag = 'AssetFetchFailed' as const
  readonly url: string
  readonly status?: number | undefined

  constructor(props: {
    readonly url: string
    readonly status?: number | undefined
    readonly cause?: unknown
  }) {
    super(
      props.status === undefined
        ? `Failed to fetch asset "${props.url}"`
        : `Failed to fetch asset "${props.url}" (HTTP ${props.status})`,
      props.cause === undefined ? undefined : { cause: props.cause },
    )
    this.name = 'AssetFetchFailed'
    this.url = props.url
    this.status = props.status
  }
}

export class WasmInstantiateFailed extends Error {
  readonly _tag = 'WasmInstantiateFailed' as const

  constructor(props: { readonly cause?: unknown }) {
    super(
      'Failed to instantiate Silk WebGPU WASM reactor',
      props.cause === undefined ? undefined : { cause: props.cause },
    )
    this.name = 'WasmInstantiateFailed'
  }
}

export class InitTimedOut extends Error {
  readonly _tag = 'InitTimedOut' as const
  readonly timeoutMs: number

  constructor(props: { readonly timeoutMs: number }) {
    super(`WebGPU engine initialization timed out after ${props.timeoutMs}ms`)
    this.name = 'InitTimedOut'
    this.timeoutMs = props.timeoutMs
  }
}

export class DeviceLost extends Error {
  readonly _tag = 'DeviceLost' as const
  readonly reason: string
  readonly detail?: string | undefined

  constructor(props: { readonly reason: string; readonly detail?: string | undefined }) {
    super(
      props.detail !== undefined && props.detail.length > 0
        ? `WebGPU device lost (${props.reason}): ${props.detail}`
        : `WebGPU device lost (${props.reason})`,
    )
    this.name = 'DeviceLost'
    this.reason = props.reason
    this.detail = props.detail
  }
}

export class Disposed extends Error {
  readonly _tag = 'Disposed' as const
  readonly operation: string

  constructor(props: { readonly operation: string }) {
    super(`GfxEngine already disposed during "${props.operation}"`)
    this.name = 'Disposed'
    this.operation = props.operation
  }
}

export class OutOfMemory extends Error {
  readonly _tag = 'OutOfMemory' as const
  readonly operation: string
  readonly requestedBytes?: number | undefined

  constructor(props: { readonly operation: string; readonly requestedBytes?: number | undefined }) {
    super(
      props.requestedBytes === undefined
        ? `WASM reactor out of memory during "${props.operation}"`
        : `WASM reactor out of memory during "${props.operation}" (${props.requestedBytes} bytes)`,
    )
    this.name = 'OutOfMemory'
    this.operation = props.operation
    this.requestedBytes = props.requestedBytes
  }
}

export class InvalidScenePacket extends Error {
  readonly _tag = 'InvalidScenePacket' as const
  readonly detail: string

  constructor(props: { readonly detail: string }) {
    super(`Invalid scene packet: ${props.detail}`)
    this.name = 'InvalidScenePacket'
    this.detail = props.detail
  }
}

export class FontNotLoaded extends Error {
  readonly _tag = 'FontNotLoaded' as const
  readonly slot?: number | undefined

  constructor(props: { readonly slot?: number | undefined } = {}) {
    super(
      props.slot === undefined
        ? 'No font loaded'
        : `No font loaded before extruding text slot ${props.slot}`,
    )
    this.name = 'FontNotLoaded'
    this.slot = props.slot
  }
}

export class FontInvalid extends Error {
  readonly _tag = 'FontInvalid' as const
  readonly detail?: string | undefined

  constructor(props: { readonly detail?: string | undefined } = {}) {
    super(
      props.detail !== undefined && props.detail.length > 0
        ? `Invalid font binary: ${props.detail}`
        : 'Invalid font binary',
    )
    this.name = 'FontInvalid'
    this.detail = props.detail
  }
}

export class FontExtrudeFailed extends Error {
  readonly _tag = 'FontExtrudeFailed' as const
  readonly slot: number
  readonly text?: string | undefined
  readonly detail?: string | undefined

  constructor(props: {
    readonly slot: number
    readonly text?: string | undefined
    readonly detail?: string | undefined
  }) {
    super(
      props.detail !== undefined && props.detail.length > 0
        ? `Text extrusion failed for slot ${props.slot}: ${props.detail}`
        : `Text extrusion failed for slot ${props.slot}`,
    )
    this.name = 'FontExtrudeFailed'
    this.slot = props.slot
    this.text = props.text
    this.detail = props.detail
  }
}

export class ShaderCompileFailed extends Error {
  readonly _tag = 'ShaderCompileFailed' as const
  readonly stage: 'wgsl' | 'pipeline'
  readonly detail?: string | undefined

  constructor(props: {
    readonly stage: 'wgsl' | 'pipeline'
    readonly detail?: string | undefined
  }) {
    super(
      props.detail !== undefined && props.detail.length > 0
        ? `Shader ${props.stage} compilation failed: ${props.detail}`
        : `Shader ${props.stage} compilation failed`,
    )
    this.name = 'ShaderCompileFailed'
    this.stage = props.stage
    this.detail = props.detail
  }
}

export class UnsupportedProfile extends Error {
  readonly _tag = 'UnsupportedProfile' as const
  readonly feature: string
  readonly requiredProfile: string

  constructor(props: {
    readonly feature: string
    readonly requiredProfile?: string | undefined
  }) {
    const req = props.requiredProfile ?? 'full'
    super(`Feature "${props.feature}" requires @silkui/gfx profile "${req}"`)
    this.name = 'UnsupportedProfile'
    this.feature = props.feature
    this.requiredProfile = req
  }
}

export class InvalidUiWire extends Error {
  readonly _tag = 'InvalidUiWire' as const
  readonly detail: string

  constructor(props: { readonly detail: string }) {
    super(`Invalid UI wire batch: ${props.detail}`)
    this.name = 'InvalidUiWire'
    this.detail = props.detail
  }
}

export class InvalidSvg extends Error {
  readonly _tag = 'InvalidSvg' as const
  readonly detail: string

  constructor(props: { readonly detail: string }) {
    super(`Invalid SVG input: ${props.detail}`)
    this.name = 'InvalidSvg'
    this.detail = props.detail
  }
}

export class InvalidSurfaceHandle extends Error {
  readonly _tag = 'InvalidSurfaceHandle' as const
  readonly detail: string

  constructor(props: { readonly detail: string }) {
    super(`Invalid surface handle: ${props.detail}`)
    this.name = 'InvalidSurfaceHandle'
    this.detail = props.detail
  }
}

export class SurfaceCycle extends Error {
  readonly _tag = 'SurfaceCycle' as const
  readonly detail: string

  constructor(props: { readonly detail: string }) {
    super(`Surface composition cycle: ${props.detail}`)
    this.name = 'SurfaceCycle'
    this.detail = props.detail
  }
}

export class UiMutationFailed extends Error {
  readonly _tag = 'UiMutationFailed' as const
  readonly mutationIndex: number
  readonly detail: string

  constructor(props: { readonly mutationIndex: number; readonly detail: string }) {
    super(`UI mutation failed at index ${props.mutationIndex}: ${props.detail}`)
    this.name = 'UiMutationFailed'
    this.mutationIndex = props.mutationIndex
    this.detail = props.detail
  }
}

export class UnsupportedSvgExtrusionFeature extends Error {
  readonly _tag = 'UnsupportedSvgExtrusionFeature' as const
  readonly feature: string
  readonly detail?: string | undefined

  constructor(props: { readonly feature: string; readonly detail?: string | undefined }) {
    super(
      props.detail !== undefined && props.detail.length > 0
        ? `SVG feature "${props.feature}" is unsupported by 3D extrusion: ${props.detail}`
        : `SVG feature "${props.feature}" is unsupported by 3D extrusion`,
    )
    this.name = 'UnsupportedSvgExtrusionFeature'
    this.feature = props.feature
    this.detail = props.detail
  }
}

export class ReactorCallFailed extends Error {
  readonly _tag = 'ReactorCallFailed' as const
  readonly operation: string
  readonly code?: number | undefined

  constructor(props: {
    readonly operation: string
    readonly code?: number | undefined
    readonly cause?: unknown
  }) {
    super(
      props.code === undefined
        ? `Reactor call "${props.operation}" failed`
        : `Reactor call "${props.operation}" failed with status ${props.code}`,
      props.cause === undefined ? undefined : { cause: props.cause },
    )
    this.name = 'ReactorCallFailed'
    this.operation = props.operation
    this.code = props.code
  }
}

export type GfxErrorReason =
  | WebGpuUnsupported
  | CanvasContextUnavailable
  | AssetFetchFailed
  | WasmInstantiateFailed
  | InitTimedOut
  | DeviceLost
  | Disposed
  | OutOfMemory
  | InvalidScenePacket
  | FontNotLoaded
  | FontInvalid
  | FontExtrudeFailed
  | ShaderCompileFailed
  | UnsupportedProfile
  | InvalidUiWire
  | InvalidSvg
  | InvalidSurfaceHandle
  | SurfaceCycle
  | UiMutationFailed
  | UnsupportedSvgExtrusionFeature
  | ReactorCallFailed

/** Domain error raised by `@silkui/gfx` operations. */
export class GfxError extends Error {
  readonly _tag = 'GfxError' as const
  readonly reason: GfxErrorReason

  constructor(props: { readonly reason: GfxErrorReason }) {
    super(props.reason.message, { cause: props.reason })
    this.name = 'GfxError'
    this.reason = props.reason
  }

  override get cause(): GfxErrorReason {
    return this.reason
  }
}

export const isGfxError = (value: unknown): value is GfxError =>
  value instanceof GfxError ||
  (typeof value === 'object' && value !== null && '_tag' in value && value._tag === 'GfxError')

export const gfxError = (reason: GfxErrorReason): GfxError => new GfxError({ reason })

/** Maps Silk WASM reactor negative status codes `-1..-9` strictly 1:1 into `GfxError`. */
export const mapReactorCode = (
  operation: string,
  code: number,
  options?: { readonly slot?: number | undefined; readonly text?: string | undefined },
): GfxError => {
  switch (code) {
    case -1:
      return gfxError(new Disposed({ operation }))
    case -2:
      return gfxError(new DeviceLost({ reason: 'unknown', detail: operation }))
    case -3:
      return gfxError(new OutOfMemory({ operation }))
    case -4:
      return gfxError(new InvalidScenePacket({ detail: `${operation} rejected packet` }))
    case -5:
      return gfxError(new FontNotLoaded(options?.slot === undefined ? {} : { slot: options.slot }))
    case -6:
      return gfxError(new FontInvalid({ detail: operation }))
    case -7:
      return gfxError(
        new FontExtrudeFailed({
          slot: options?.slot ?? 0,
          ...(options?.text === undefined ? {} : { text: options.text }),
        }),
      )
    case -8:
      return gfxError(new ShaderCompileFailed({ stage: 'wgsl' }))
    case -9:
      return gfxError(new ShaderCompileFailed({ stage: 'pipeline' }))
    case -10:
      return gfxError(new UnsupportedProfile({ feature: operation, requiredProfile: 'full' }))
    case -11:
      return gfxError(new InvalidUiWire({ detail: operation }))
    case -12:
      return gfxError(new InvalidSvg({ detail: operation }))
    case -13:
      return gfxError(new InvalidSurfaceHandle({ detail: operation }))
    case -14:
      return gfxError(new SurfaceCycle({ detail: operation }))
    case -15:
      return gfxError(new UiMutationFailed({ mutationIndex: 0, detail: operation }))
    case -16:
      return gfxError(new UnsupportedSvgExtrusionFeature({ feature: operation }))
    default:
      return gfxError(new ReactorCallFailed({ operation, code }))
  }
}
