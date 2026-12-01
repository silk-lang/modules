import * as FramePacket from '../core/FramePacket.ts'
import type * as Material from '../core/Material.ts'
import type { EngineProfile } from './defaultWasmUrl.ts'
import type {
  Vec3 as BindgenVec3,
  CustomMeshHandle,
  FontAxisSetting,
  ShapedTextExtrudeOptions,
  SparseMeshDraw,
  SurfaceHandle,
  SvgExtrudeOptions,
  SvgSecurityMode,
  UiHitMirrorEntry,
  UiSurfaceExtrudeOptions,
  WorldPlaneConfig,
} from '../generated/_core.ts'

export const surfaceKey = (surface: SurfaceHandle): string =>
  `${surface.slot}:${surface.generation}:${surface.engineId}:${surface.deviceGeneration}`

export const sameSurface = (a: SurfaceHandle, b: SurfaceHandle): boolean =>
  a.slot === b.slot &&
  a.generation === b.generation &&
  a.engineId === b.engineId &&
  a.deviceGeneration === b.deviceGeneration
import type * as SceneFrame from '../core/SceneFrame.ts'

/** Floats each instance occupies in a transform array. */
export const TRANSFORM_FLOATS = 12
/** Index, within an instance's floats, of its mode. */
export const TRANSFORM_MODE = 9
export const TRANSFORM_MODE_COMPOSE = 0
export const TRANSFORM_MODE_MATRIX = 1
export const TRANSFORM_MODE_COMPOSE_ONCE = 2

export const CTL_EVENT = 0
export const CTL_HEAD = 1
export const CTL_TAIL = 2
export const CTL_FLUSH = 3
export const CTL_DONE = 4
export const CTL_COMMANDS_APPLIED = 5
export const CTL_BUSY_MICROS = 6
export const CTL_HIT_SNAPSHOT_REV = 7
export const CTL_WORDS = 16

export const SLOT_COUNT = 0
export const SLOT_PACKET_BYTES = 1
export const SLOT_COMMAND_END = 2
export const SLOT_RESOURCE_SEQ = 3
export const SLOT_HEADER_WORDS = 4
export const PACKET_WORDS =
  (FramePacket.HEADER_BYTES + FramePacket.MAX_LIGHTS * FramePacket.LIGHT_STRIDE) >>> 2
/** `SLOT_COUNT` of a slot that only carries instance updates and draws nothing. */
export const COMMANDS_ONLY = 0xffffffff

export const COMMAND_WORDS = 32
export const COMMAND_CAPACITY = 16384
export const NO_TEXT_SLOT = 0xffffffff

/** Words in one frame slot: a small header, the encoded view, then the transforms. */
export const slotWords = (capacity: number): number =>
  SLOT_HEADER_WORDS + PACKET_WORDS + capacity * TRANSFORM_FLOATS

export interface Ring {
  readonly buffer: SharedArrayBuffer
  readonly capacity: number
  readonly frames: number
  readonly words: Uint32Array
  readonly floats: Float32Array
  readonly bytes: Uint8Array
}

export const makeRing = (buffer: SharedArrayBuffer, capacity: number, frames: number): Ring => ({
  buffer,
  capacity,
  frames,
  words: new Uint32Array(buffer),
  floats: new Float32Array(buffer),
  bytes: new Uint8Array(buffer),
})

export const allocateRing = (capacity: number, frames: number): Ring =>
  makeRing(new SharedArrayBuffer(slotWords(capacity) * frames * 4), capacity, frames)

export interface WorkerEndpoint<In, Out> {
  readonly postMessage: (message: Out, transfer: Array<Transferable>) => void
  readonly addEventListener: (
    type: 'message',
    listener: (event: MessageEvent<In>) => void,
  ) => void
  readonly removeEventListener: (
    type: 'message',
    listener: (event: MessageEvent<In>) => void,
  ) => void
}

export interface WorkerSurfaceHitSnapshot {
  readonly surface: SurfaceHandle
  readonly kind: 'ui' | 'svg'
  readonly width: number
  readonly height: number
  readonly overlay: boolean
  readonly entries: readonly UiHitMirrorEntry[]
}

export interface InitMessage {
  readonly type: 'init'
  readonly canvas: OffscreenCanvas
  readonly profile?: EngineProfile | undefined
  readonly wasmUrl?: string | undefined
  readonly initialFonts?: readonly Uint8Array[] | undefined
  readonly width: number
  readonly height: number
  readonly control: SharedArrayBuffer
  readonly commands: SharedArrayBuffer
  readonly ring: SharedArrayBuffer
  readonly capacity: number
  readonly frames: number
}

export interface ReserveMessage {
  readonly type: 'reserve'
  readonly ring: SharedArrayBuffer
  readonly capacity: number
  readonly frames: number
}

export interface ResizeMessage {
  readonly type: 'resize'
  readonly width: number
  readonly height: number
}

export type ResourceRpcOp =
  | { readonly kind: 'loadFont'; readonly bytes: Uint8Array }
  | { readonly kind: 'registerFont'; readonly bytes: Uint8Array }
  | {
      readonly kind: 'setText'
      readonly slot: number
      readonly text: string
      readonly options: SceneFrame.TextExtrudeOptions
    }
  | { readonly kind: 'clearText'; readonly slot: number }
  | { readonly kind: 'createUiSurface'; readonly width: number; readonly height: number }
  | { readonly kind: 'uiApplyMutations'; readonly surface: SurfaceHandle; readonly wire: Uint8Array }
  | { readonly kind: 'uiFocusSurface'; readonly surface: SurfaceHandle }
  | {
      readonly kind: 'createSvgSurface'
      readonly markup: string | Uint8Array
      readonly mode?: SvgSecurityMode | undefined
      readonly width: number
      readonly height: number
    }
  | {
      readonly kind: 'registerSvgAsset'
      readonly url: string | Uint8Array
      readonly bytes: string | Uint8Array
      readonly mediaType?: string | Uint8Array | undefined
    }
  | { readonly kind: 'removeSvgAsset'; readonly url: string | Uint8Array }
  | {
      readonly kind: 'resizeSurface'
      readonly surface: SurfaceHandle
      readonly width: number
      readonly height: number
    }
  | {
      readonly kind: 'setSurfaceScale'
      readonly surface: SurfaceHandle
      readonly scale: number
    }
  | { readonly kind: 'destroySurface'; readonly surface: SurfaceHandle }
  | { readonly kind: 'setOverlaySurfaces'; readonly surfaces: readonly SurfaceHandle[] }
  | {
      readonly kind: 'connectSurfaces'
      readonly producer: SurfaceHandle
      readonly consumer: SurfaceHandle
    }
  | {
      readonly kind: 'disconnectSurfaces'
      readonly producer: SurfaceHandle
      readonly consumer: SurfaceHandle
    }
  | { readonly kind: 'setWorldPlanes'; readonly planes: readonly WorldPlaneConfig[] }
  | {
      readonly kind: 'setMode2Root'
      readonly root: SurfaceHandle | undefined
      readonly canvasSurfaceId?: number | undefined
    }
  | {
      readonly kind: 'createCustomMesh'
      readonly vertices: Float32Array | readonly number[]
      readonly indices: Uint32Array | readonly number[]
    }
  | { readonly kind: 'destroyCustomMesh'; readonly mesh: CustomMeshHandle }
  | { readonly kind: 'setSparseDraws'; readonly draws: readonly SparseMeshDraw[] }
  | {
      readonly kind: 'extrudeShapedText'
      readonly text: string
      readonly options: ShapedTextExtrudeOptions
    }
  | {
      readonly kind: 'extrudeUiSurface'
      readonly surface: SurfaceHandle
      readonly options: UiSurfaceExtrudeOptions
    }
  | {
      readonly kind: 'extrudeSvg'
      readonly markup: string | Uint8Array
      readonly options: SvgExtrudeOptions
    }
  | {
      readonly kind: 'svgHitTest'
      readonly surface: SurfaceHandle
      readonly x: number
      readonly y: number
    }
  | {
      readonly kind: 'uiHitTest'
      readonly surface: SurfaceHandle
      readonly x: number
      readonly y: number
      readonly timeSec: number
    }
  | {
      readonly kind: 'uiHitSnapshot'
      readonly surface: SurfaceHandle
      readonly timeSec: number
    }
  | {
      readonly kind: 'raycastWorldPlanes'
      readonly origin: BindgenVec3
      readonly dir: BindgenVec3
    }
  | {
      readonly kind: 'resolveHit'
      readonly x: number
      readonly y: number
      readonly surface?: SurfaceHandle | undefined
      readonly timeSec: number
    }
  | {
      readonly kind: 'updateShaderGraph'
      readonly spec: {
        readonly mood: 'cyber' | 'solar' | 'aurora' | 'forge'
        readonly fresnelPower: number
        readonly pulseSpeed: number
        readonly waveScale?: number | undefined
        readonly rimBoost?: number | undefined
        readonly coreFloor?: number | undefined
        readonly baseColor?: BindgenVec3 | undefined
        readonly rimColor?: BindgenVec3 | undefined
        readonly coreColor?: BindgenVec3 | undefined
        readonly metallic?: number | undefined
        readonly roughness?: number | undefined
        readonly customWgsl?: string | undefined
      }
    }
  | { readonly kind: 'requestHitSnapshot' }

export type { FontAxisSetting }

export interface ResourceRpcMessage {
  readonly type: 'rpc'
  readonly seq: number
  readonly op: ResourceRpcOp
}

export type ToWorker =
  | InitMessage
  | ReserveMessage
  | ResizeMessage
  | ResourceRpcMessage
  | { readonly type: 'dispose' }

export type FromWorker =
  | { readonly type: 'ready' }
  | { readonly type: 'reserved' }
  | { readonly type: 'rpcResult'; readonly seq: number; readonly ok: true; readonly value: unknown }
  | {
      readonly type: 'rpcResult'
      readonly seq: number
      readonly ok: false
      readonly message: string
      readonly tag?: string | undefined
    }
  | {
      readonly type: 'hitSnapshot'
      readonly rev: number
      readonly entries: readonly WorkerSurfaceHitSnapshot[]
    }
  | { readonly type: 'error'; readonly message: string }

export const writeMaterial = (
  out: Float32Array,
  at: number,
  m: Material.PhysicalMaterial,
): void => {
  out[at] = m.baseColor.r
  out[at + 1] = m.baseColor.g
  out[at + 2] = m.baseColor.b
  out[at + 3] = m.baseColor.a
  out[at + 4] = m.emissive.x
  out[at + 5] = m.emissive.y
  out[at + 6] = m.emissive.z
  out[at + 7] = m.alphaCutoff
  out[at + 8] = m.metallic
  out[at + 9] = m.roughness
  out[at + 10] = m.clearcoat
  out[at + 11] = m.clearcoatRoughness
  out[at + 12] = m.sheenColor.x
  out[at + 13] = m.sheenColor.y
  out[at + 14] = m.sheenColor.z
  out[at + 15] = m.sheenRoughness
  out[at + 16] = m.transmission
  out[at + 17] = m.ior
  out[at + 18] = m.thickness
  out[at + 19] = m.attenuationDistance
  out[at + 20] = m.attenuationColor.x
  out[at + 21] = m.attenuationColor.y
  out[at + 22] = m.attenuationColor.z
}

export const readMaterial = (f: Float32Array, at: number): Material.PhysicalMaterial => ({
  baseColor: { r: f[at] ?? 0, g: f[at + 1] ?? 0, b: f[at + 2] ?? 0, a: f[at + 3] ?? 0 },
  emissive: { x: f[at + 4] ?? 0, y: f[at + 5] ?? 0, z: f[at + 6] ?? 0 },
  alphaCutoff: f[at + 7] ?? 0,
  metallic: f[at + 8] ?? 0,
  roughness: f[at + 9] ?? 0,
  clearcoat: f[at + 10] ?? 0,
  clearcoatRoughness: f[at + 11] ?? 0,
  sheenColor: { x: f[at + 12] ?? 0, y: f[at + 13] ?? 0, z: f[at + 14] ?? 0 },
  sheenRoughness: f[at + 15] ?? 0,
  transmission: f[at + 16] ?? 0,
  ior: f[at + 17] ?? 0,
  thickness: f[at + 18] ?? 0,
  attenuationDistance: f[at + 19] ?? 0,
  attenuationColor: { x: f[at + 20] ?? 0, y: f[at + 21] ?? 0, z: f[at + 22] ?? 0 },
})
