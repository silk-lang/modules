import type * as Err from './Error.ts'
import * as PostFx from './PostFx.ts'
import type * as SceneFrame from './SceneFrame.ts'
import * as Vec3 from './Vec3.ts'
import {
  ABSENT_TEXT_SLOT,
  HEADER_BYTES,
  invalidPacket,
  IS_LITTLE_ENDIAN,
  LIGHT_STRIDE,
  MAGIC,
  MAX_LIGHTS,
  MAX_MESHES,
  MAX_PACKET_BYTES,
  MAX_TEXT_SLOTS,
  MESH_STRIDE,
  SHADER_GRAPH_HEADER_BYTES,
  SHADER_GRAPH_MAGIC,
  TEXT_METRICS_BYTES,
  VERSION,
} from './framePacketConsts.ts'
import { decodePacketSync } from './framePacketDecode.ts'
import {
  encodePacketIntoSync,
  encodePacketIntoWordsSync,
  encodePacketSync,
  encodeViewIntoWordsSync,
  viewPacketByteLength,
} from './framePacketEncode.ts'

export {
  ABSENT_TEXT_SLOT,
  HEADER_BYTES,
  IS_LITTLE_ENDIAN,
  LIGHT_STRIDE,
  MAGIC,
  MAX_LIGHTS,
  MAX_MESHES,
  MAX_PACKET_BYTES,
  MAX_TEXT_SLOTS,
  MESH_STRIDE,
  SHADER_GRAPH_HEADER_BYTES,
  SHADER_GRAPH_MAGIC,
  TEXT_METRICS_BYTES,
  VERSION,
}

/** Encodes a `SceneFrame` into a little-endian 352B/176B/48B Binary ABI v1 packet. */
export const encode = encodePacketSync

/** Alias of `encode`. */
export const encodeSync = encodePacketSync

/** Zero-allocation packet encoder writing directly into a caller-sized buffer. */
export const encodeInto = encodePacketIntoSync

/** Alias of `encodeInto`. */
export const encodeIntoSync = encodePacketIntoSync

/** Zero-allocation packet encoder writing into caller-supplied word views. */
export const encodeIntoWords = encodePacketIntoWordsSync

/** Alias of `encodeIntoWords`. */
export const encodeIntoWordsSync = encodePacketIntoWordsSync

/** Encodes a view's header and lights, with no meshes, for `InstanceTable.render`. */
export const encodeViewIntoWords = encodeViewIntoWordsSync

/** Byte length of the packet `encodeViewIntoWords` writes for a view. */
export const viewByteLength = viewPacketByteLength

/** Decodes a Binary ABI v1 packet back into a `SceneFrame` for validation and round-trip testing. */
export const decode = decodePacketSync

/** Encodes a `ShaderGraphSpec` into the 80B+ wire format consumed by `startShaderGraph`. */
export const encodeShaderGraphSpec = (spec: PostFx.ShaderGraphSpec): Uint8Array => {
  const customBytes =
    spec.customWgsl === undefined ? new Uint8Array(0) : new TextEncoder().encode(spec.customWgsl)
  const out = new Uint8Array(SHADER_GRAPH_HEADER_BYTES + customBytes.byteLength)
  const view = new DataView(out.buffer)
  const hasCustom =
    spec.baseColor !== undefined || spec.rimColor !== undefined || spec.coreColor !== undefined
  const baseC = spec.baseColor ?? Vec3.zero
  const rimC = spec.rimColor ?? Vec3.zero
  const coreC = spec.coreColor ?? Vec3.zero

  view.setUint32(0, SHADER_GRAPH_MAGIC, true)
  view.setFloat32(4, spec.fresnelPower, true)
  view.setFloat32(8, spec.pulseSpeed, true)
  view.setUint32(12, PostFx.moodToWire[spec.mood], true)
  view.setFloat32(16, spec.waveScale ?? 10.0, true)
  view.setFloat32(20, spec.rimBoost ?? 3.4, true)
  view.setFloat32(24, spec.coreFloor ?? 0.16, true)
  view.setFloat32(28, spec.metallic ?? 0.88, true)
  view.setFloat32(32, spec.roughness ?? 0.14, true)
  view.setUint32(36, hasCustom ? 1 : 0, true)
  view.setFloat32(40, baseC.x, true)
  view.setFloat32(44, baseC.y, true)
  view.setFloat32(48, baseC.z, true)
  view.setFloat32(52, rimC.x, true)
  view.setFloat32(56, rimC.y, true)
  view.setFloat32(60, rimC.z, true)
  view.setFloat32(64, coreC.x, true)
  view.setFloat32(68, coreC.y, true)
  view.setFloat32(72, coreC.z, true)
  view.setUint32(76, customBytes.byteLength, true)
  if (customBytes.byteLength > 0) {
    out.set(customBytes, SHADER_GRAPH_HEADER_BYTES)
  }
  return out
}

/** Decodes 32-byte `TextMeshMetrics` returned by `setText`. */
export const decodeTextMetrics = (
  bytes: Uint8Array,
  offset = 0,
): SceneFrame.TextMeshMetrics | Err.GfxError => {
  if (bytes.byteLength < offset + TEXT_METRICS_BYTES) {
    return invalidPacket('TextMeshMetrics shorter than 32 bytes')
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset + offset, TEXT_METRICS_BYTES)
  return {
    triangleCount: view.getUint32(0, true),
    minX: view.getFloat32(8, true),
    minY: view.getFloat32(12, true),
    minZ: view.getFloat32(16, true),
    maxX: view.getFloat32(20, true),
    maxY: view.getFloat32(24, true),
    maxZ: view.getFloat32(28, true),
  }
}
