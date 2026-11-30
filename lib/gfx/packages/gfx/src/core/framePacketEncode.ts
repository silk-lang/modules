import type * as Camera from './Camera.ts'
import * as Err from './Error.ts'
import type * as SceneFrame from './SceneFrame.ts'
import {
  HEADER_BYTES,
  invalidPacket,
  IS_LITTLE_ENDIAN,
  LIGHT_STRIDE,
  MESH_STRIDE,
} from './framePacketConsts.ts'
import { validateFrameHeader, writeHeaderDv, writeHeaderWords } from './framePacketHeader.ts'
import {
  writeLightSync,
  writeLightWords,
  writeMeshSync,
  writeMeshWords,
} from './framePacketMeshEncode.ts'

const encodeWordsCore = (
  frame: SceneFrame.SceneFrame,
  c: Camera.CanonicalCamera,
  f32: Float32Array,
  u32: Uint32Array,
  wordOff: number,
  totalBytes: number,
): Err.GfxError | undefined => {
  writeHeaderWords(f32, u32, frame, c, totalBytes, wordOff, frame.meshes.length)
  const meshStart = wordOff + (HEADER_BYTES >>> 2)
  const meshWords = MESH_STRIDE >>> 2
  const lightWords = LIGHT_STRIDE >>> 2
  for (let i = 0; i < frame.meshes.length; i++) {
    const draw = frame.meshes[i]
    if (draw === undefined) continue
    const err = writeMeshWords(f32, u32, meshStart + i * meshWords, draw, i)
    if (err !== undefined) return err
  }
  const lightsStartW = meshStart + frame.meshes.length * meshWords
  for (let i = 0; i < frame.lights.length; i++) {
    const light = frame.lights[i]
    if (light === undefined) continue
    const err = writeLightWords(f32, u32, lightsStartW + i * lightWords, light, i)
    if (err !== undefined) return err
  }
  return undefined
}

const encodeIntoAligned = (
  buf: Uint8Array,
  frame: SceneFrame.SceneFrame,
  c: Camera.CanonicalCamera,
  totalBytes: number,
): Err.GfxError | undefined => {
  const words = totalBytes >>> 2
  const u32 = new Uint32Array(buf.buffer, buf.byteOffset, words)
  const f32 = new Float32Array(buf.buffer, buf.byteOffset, words)
  return encodeWordsCore(frame, c, f32, u32, 0, totalBytes)
}

const encodeIntoDv = (
  buf: Uint8Array,
  frame: SceneFrame.SceneFrame,
  c: Camera.CanonicalCamera,
  totalBytes: number,
): Err.GfxError | undefined => {
  const view = new DataView(buf.buffer, buf.byteOffset, totalBytes)
  writeHeaderDv(view, frame, c, totalBytes, frame.meshes.length)
  for (let i = 0; i < frame.meshes.length; i++) {
    const draw = frame.meshes[i]
    if (draw === undefined) continue
    const err = writeMeshSync(view, HEADER_BYTES + i * MESH_STRIDE, draw, i)
    if (err !== undefined) return err
  }
  const lightsStart = HEADER_BYTES + frame.meshes.length * MESH_STRIDE
  for (let i = 0; i < frame.lights.length; i++) {
    const light = frame.lights[i]
    if (light === undefined) continue
    const err = writeLightSync(view, lightsStart + i * LIGHT_STRIDE, light, i)
    if (err !== undefined) return err
  }
  return undefined
}

export const packetByteLength = (frame: SceneFrame.SceneFrame): number =>
  HEADER_BYTES + frame.meshes.length * MESH_STRIDE + frame.lights.length * LIGHT_STRIDE

export const encodePacketIntoWordsSync = (
  frame: SceneFrame.SceneFrame,
  f32: Float32Array,
  u32: Uint32Array,
  wordOff: number,
  totalBytes: number,
): Err.GfxError | undefined => {
  const canonical = validateFrameHeader(frame, frame.meshes.length)
  if (canonical instanceof Err.GfxError) return canonical
  const wordsNeeded = totalBytes >>> 2
  if (wordOff < 0 || f32.length < wordOff + wordsNeeded || u32.length < wordOff + wordsNeeded) {
    return invalidPacket('destination word buffer is too small')
  }
  return encodeWordsCore(frame, canonical, f32, u32, wordOff, totalBytes)
}

/** Byte length of a packet that carries a view's header and lights and no meshes. */
export const viewPacketByteLength = (view: SceneFrame.SceneView): number =>
  HEADER_BYTES + view.lights.length * LIGHT_STRIDE

/** Encodes a view (header and lights, no meshes) into caller-supplied word views. */
export const encodeViewIntoWordsSync = (
  view: SceneFrame.SceneView,
  f32: Float32Array,
  u32: Uint32Array,
  wordOff: number,
): Err.GfxError | undefined => {
  const canonical = validateFrameHeader(view, 0)
  if (canonical instanceof Err.GfxError) return canonical
  const totalBytes = viewPacketByteLength(view)
  const wordsNeeded = totalBytes >>> 2
  if (wordOff < 0 || f32.length < wordOff + wordsNeeded || u32.length < wordOff + wordsNeeded) {
    return invalidPacket('destination word buffer is too small')
  }
  writeHeaderWords(f32, u32, view, canonical, totalBytes, wordOff, 0)
  const lightsStartW = wordOff + (HEADER_BYTES >>> 2)
  const lightWords = LIGHT_STRIDE >>> 2
  for (let i = 0; i < view.lights.length; i++) {
    const light = view.lights[i]
    if (light === undefined) continue
    const err = writeLightWords(f32, u32, lightsStartW + i * lightWords, light, i)
    if (err !== undefined) return err
  }
  return undefined
}

export const encodePacketIntoSync = (
  frame: SceneFrame.SceneFrame,
  buf: Uint8Array,
): Err.GfxError | undefined => {
  const canonical = validateFrameHeader(frame, frame.meshes.length)
  if (canonical instanceof Err.GfxError) return canonical
  const totalBytes = packetByteLength(frame)
  if (IS_LITTLE_ENDIAN && (buf.byteOffset & 3) === 0) {
    return encodeIntoAligned(buf, frame, canonical, totalBytes)
  }
  return encodeIntoDv(buf, frame, canonical, totalBytes)
}

export const encodePacketSync = (
  frame: SceneFrame.SceneFrame,
  dst?: Uint8Array,
): Uint8Array | Err.GfxError => {
  const canonical = validateFrameHeader(frame, frame.meshes.length)
  if (canonical instanceof Err.GfxError) return canonical
  const totalBytes = packetByteLength(frame)
  let buf: Uint8Array
  if (dst === undefined || dst.byteLength < totalBytes) {
    buf = new Uint8Array(totalBytes)
  } else if (dst.byteLength === totalBytes) {
    buf = dst
  } else {
    buf = dst.subarray(0, totalBytes)
  }
  const err =
    IS_LITTLE_ENDIAN && (buf.byteOffset & 3) === 0
      ? encodeIntoAligned(buf, frame, canonical, totalBytes)
      : encodeIntoDv(buf, frame, canonical, totalBytes)
  return err ?? buf
}
