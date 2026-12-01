// Auto-generated shared WebAssembly core runtime (silk.wasm.bindgen).
// Do not edit by hand.

export const ABI_HASH = 15966325055184299639n;

export const UTF8_ENCODER = new TextEncoder();
export const UTF8_DECODER = new TextDecoder("utf-8", { fatal: true });
const EMPTY_U8 = new Uint8Array(0);
const SCALAR_SCRATCH = new DataView(new ArrayBuffer(8));

function u32ToF32(bits: number): number {
  SCALAR_SCRATCH.setUint32(0, bits >>> 0, true);
  return SCALAR_SCRATCH.getFloat32(0, true);
}

function u32PairToF64(lo: number, hi: number): number {
  SCALAR_SCRATCH.setUint32(0, lo >>> 0, true);
  SCALAR_SCRATCH.setUint32(4, hi >>> 0, true);
  return SCALAR_SCRATCH.getFloat64(0, true);
}

export class SilkWasmError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = new.target.name;
  }
}

export class SilkAbiMismatchError extends SilkWasmError {
  readonly expected: bigint;
  readonly actual: bigint;
  constructor(expected: bigint, actual: bigint) {
    super(`WASM ABI hash mismatch: expected 0x${expected.toString(16)}, got 0x${actual.toString(16)}`);
    this.expected = expected;
    this.actual = actual;
  }
}

export class SilkTrapError extends SilkWasmError {
  readonly report: string;
  constructor(message: string, report: string, cause?: unknown) {
    super(report ? `${message}: ${report}` : message, cause !== undefined ? { cause } : undefined);
    this.report = report;
  }
}

export class SilkDefectError extends SilkWasmError {}
export class SilkDisposedInstanceError extends SilkWasmError {}
export class SilkCancelledError extends SilkWasmError {}
export class DisposedHandleError extends SilkWasmError {}
export class ForeignHandleError extends SilkWasmError {}

export interface InstantiateOptions {
  readonly extraImports?: WebAssembly.Imports;
  readonly onInstantiate?: (instance: WebAssembly.Instance) => void;
}

export type WasmSource =
  | WebAssembly.Module
  | BufferSource
  | Response
  | PromiseLike<Response>;

export interface RawHandle {
  readonly slot: number;
  readonly gen: number;
}

export interface HandleCell {
  readonly rt: WasmRuntime;
  readonly typeName: string;
  readonly slot: number;
  gen: number;
}


export interface Vec3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface CanonicalCamera {
  readonly eye: Vec3;
  readonly target: Vec3;
  readonly up: Vec3;
  readonly fovYRad: number;
  readonly near: number;
  readonly far: number;
  readonly aspect: number;
  readonly viewProj: readonly (number)[];
  readonly invViewProj: readonly (number)[];
}

export interface CustomMeshHandle {
  readonly engineId: bigint;
  readonly slot: number;
  readonly generation: number;
  readonly deviceGeneration: bigint;
}

export interface DeviceLost {
  readonly reason: string;
  readonly detail?: string | undefined;
}

export interface FontAxisSetting {
  readonly tag: string;
  readonly value: number;
}

export interface FontExtrudeFailed {
  readonly slot: number;
  readonly text?: string | undefined;
  readonly detail?: string | undefined;
}

export interface FontInvalid {
  readonly detail?: string | undefined;
}

export interface FontNotLoaded {
  readonly slot?: number | undefined;
}

export type GeometryKind = "Sphere" | "Box" | "Plane" | "Torus" | "Cylinder" | "Cone" | "Text3d";

export interface InvalidScenePacket {
  readonly detail: string;
}

export interface InvalidSurfaceHandle {
  readonly detail: string;
}

export interface InvalidSvg {
  readonly detail: string;
}

export interface InvalidUiWire {
  readonly detail: string;
}

export interface Rgba {
  readonly r: number;
  readonly g: number;
  readonly b: number;
  readonly a: number;
}

export interface PhysicalMaterial {
  readonly baseColor: Rgba;
  readonly emissive: Vec3;
  readonly alphaCutoff: number;
  readonly metallic: number;
  readonly roughness: number;
  readonly clearcoat: number;
  readonly clearcoatRoughness: number;
  readonly sheenColor: Vec3;
  readonly sheenRoughness: number;
  readonly transmission: number;
  readonly ior: number;
  readonly thickness: number;
  readonly attenuationDistance: number;
  readonly attenuationColor: Vec3;
}

export interface MeshDraw {
  readonly geometry: GeometryKind;
  readonly textSlot?: number | undefined;
  readonly unlit: boolean;
  readonly modelMat4: readonly (number)[];
  readonly material: PhysicalMaterial;
}

export type Mood = "Cyber" | "Solar" | "Aurora" | "Forge";

export interface SurfaceHandle {
  readonly engineId: bigint;
  readonly slot: number;
  readonly generation: number;
  readonly deviceGeneration: bigint;
}

export interface PlaneRaycastHit {
  readonly hit: boolean;
  readonly surface: SurfaceHandle;
  readonly u: number;
  readonly v: number;
  readonly distance: number;
}

export interface PointLight {
  readonly position: Vec3;
  readonly color: Vec3;
  readonly intensity: number;
  readonly range: number;
  readonly showOrb: boolean;
  readonly orbRadius: number;
}

export interface PostFxConfig {
  readonly clustered: boolean;
  readonly gtao: boolean;
  readonly dof: boolean;
  readonly bloom: boolean;
  readonly smaa: boolean;
  readonly agx: boolean;
  readonly exposure: number;
  readonly bloomIntensity: number;
  readonly focusDist: number;
  readonly dofBlur: number;
}

export interface PrismOrbConfig {
  readonly enabled: boolean;
  readonly modelMat4: readonly (number)[];
}

export interface ShaderCompileFailed {
  readonly stage: string;
  readonly detail?: string | undefined;
}

export interface ShapedTextExtrudeOptions {
  readonly family: string;
  readonly fontSizePx: number;
  readonly maxWidthPx: number;
  readonly rtl: boolean;
  readonly weight: number;
  readonly depth: number;
  readonly bevelSize: number;
  readonly bevelSegments: number;
  readonly scale: number;
  readonly variations: readonly (FontAxisSetting)[];
}

export interface ShapedTextMeshResult {
  readonly mesh: CustomMeshHandle;
  readonly triangleCount: number;
  readonly minX: number;
  readonly minY: number;
  readonly minZ: number;
  readonly maxX: number;
  readonly maxY: number;
  readonly maxZ: number;
  readonly glyphCount: number;
  readonly lineCount: number;
  readonly nonOutlineGlyphCount: number;
}

export interface SparseMeshDraw {
  readonly mesh: CustomMeshHandle;
  readonly albedoSurface?: SurfaceHandle | undefined;
  readonly premultipliedAlbedo: boolean;
  readonly modelMat4: readonly (number)[];
  readonly material: PhysicalMaterial;
  readonly doubleSided: boolean;
  readonly castShadows: boolean;
  readonly unlit: boolean;
  readonly transparent: boolean;
}

export interface SunLight {
  readonly directionToLight: Vec3;
  readonly color: Vec3;
  readonly intensity: number;
  readonly shadows: boolean;
}

export interface SurfaceCycle {
  readonly detail: string;
}

export interface SvgExtrudeMeshResult {
  readonly mesh: CustomMeshHandle;
  readonly triangleCount: number;
  readonly minX: number;
  readonly minY: number;
  readonly minZ: number;
  readonly maxX: number;
  readonly maxY: number;
  readonly maxZ: number;
  readonly fellBackToPlane: boolean;
  readonly unsupportedFeature?: string | undefined;
}

export type SvgSecurityMode = "SecureStatic" | "SecureAnimated" | "HostAssetsStatic" | "HostAssetsAnimated";

export interface SvgExtrudeOptions {
  readonly mode: SvgSecurityMode;
  readonly width: number;
  readonly height: number;
  readonly depth: number;
  readonly bevelSize: number;
  readonly bevelSegments: number;
  readonly scale: number;
  readonly fallbackPlane: boolean;
}

export interface SvgHitResult {
  readonly hit: boolean;
  readonly documentId: number;
  readonly nodeId: number;
  readonly hasHost: boolean;
  readonly hostDocumentId: number;
  readonly hostNodeId: number;
}

export interface TextExtrudeOptions {
  readonly weight: number;
  readonly depth: number;
  readonly bevel: number;
}

export interface TextMeshMetrics {
  readonly triangleCount: number;
  readonly minX: number;
  readonly minY: number;
  readonly minZ: number;
  readonly maxX: number;
  readonly maxY: number;
  readonly maxZ: number;
}

export interface TypedSceneFrame {
  readonly mood: Mood;
  readonly timeSec: number;
  readonly camera: CanonicalCamera;
  readonly sun: SunLight;
  readonly postfx: PostFxConfig;
  readonly prismOrb: PrismOrbConfig;
  readonly meshes: readonly (MeshDraw)[];
  readonly lights: readonly (PointLight)[];
}

export interface UiHitMirrorEntry {
  readonly nodeId: number;
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
  readonly ambiguous: boolean;
}

export interface UiMutationFailed {
  readonly mutationIndex: number;
  readonly detail: string;
}

export interface UiSurfaceExtrudeOptions {
  readonly depth: number;
  readonly bevelSize: number;
  readonly bevelSegments: number;
  readonly scale: number;
  readonly timeSec: number;
}

export interface UnsupportedProfile {
  readonly feature: string;
  readonly requiredProfile: string;
}

export interface UnsupportedSvgExtrusionFeature {
  readonly feature: string;
  readonly detail?: string | undefined;
}

export interface WorldPlaneConfig {
  readonly surface: SurfaceHandle;
  readonly modelMat4: readonly (number)[];
  readonly halfWidth: number;
  readonly halfHeight: number;
  readonly opacity: number;
  readonly doubleSided: boolean;
}

// ============================================================================
// Positional Little-Endian Binary Writer & Reader
// ============================================================================

export class BinaryWriter {
  #buf: Uint8Array = new Uint8Array(256);
  #view: DataView = new DataView(this.#buf.buffer);
  #pos = 0;

  reset(): void {
    this.#pos = 0;
  }

  #ensure(extra: number): void {
    const need = this.#pos + extra;
    if (need <= this.#buf.byteLength) return;
    let next = this.#buf.byteLength * 2;
    while (next < need) next *= 2;
    const grown = new Uint8Array(next);
    grown.set(this.#buf.subarray(0, this.#pos), 0);
    this.#buf = grown;
    this.#view = new DataView(grown.buffer);
  }

  finish(): Uint8Array {
    return this.#buf.subarray(0, this.#pos);
  }

  writeBool(v: boolean): void {
    this.#ensure(1);
    this.#buf[this.#pos++] = v ? 1 : 0;
  }

  writeU8(v: number): void {
    if (!Number.isInteger(v) || v < 0 || v > 0xff) {
      throw new SilkDefectError("expected u8, got " + String(v));
    }
    this.#ensure(1);
    this.#buf[this.#pos++] = v;
  }

  writeI8(v: number): void {
    if (!Number.isInteger(v) || v < -128 || v > 127) {
      throw new SilkDefectError("expected i8, got " + String(v));
    }
    this.#ensure(1);
    this.#view.setInt8(this.#pos++, v);
  }

  writeU16(v: number): void {
    if (!Number.isInteger(v) || v < 0 || v > 0xffff) {
      throw new SilkDefectError("expected u16, got " + String(v));
    }
    this.#ensure(2);
    this.#view.setUint16(this.#pos, v, true);
    this.#pos += 2;
  }

  writeI16(v: number): void {
    if (!Number.isInteger(v) || v < -32768 || v > 32767) {
      throw new SilkDefectError("expected i16, got " + String(v));
    }
    this.#ensure(2);
    this.#view.setInt16(this.#pos, v, true);
    this.#pos += 2;
  }

  writeU32(v: number): void {
    if (!Number.isInteger(v) || v < 0 || v > 0xffffffff) {
      throw new SilkDefectError("expected u32, got " + String(v));
    }
    this.#ensure(4);
    this.#view.setUint32(this.#pos, v, true);
    this.#pos += 4;
  }

  writeI32(v: number): void {
    if (!Number.isInteger(v) || v < -2147483648 || v > 2147483647) {
      throw new SilkDefectError("expected i32, got " + String(v));
    }
    this.#ensure(4);
    this.#view.setInt32(this.#pos, v, true);
    this.#pos += 4;
  }

  writeU64(v: bigint): void {
    if (v < 0n || v > 0xffffffffffffffffn) {
      throw new SilkDefectError("u64 out of range: " + v.toString());
    }
    this.#ensure(8);
    this.#view.setBigUint64(this.#pos, v, true);
    this.#pos += 8;
  }

  writeI64(v: bigint): void {
    if (v < -0x8000000000000000n || v > 0x7fffffffffffffffn) {
      throw new SilkDefectError("i64 out of range: " + v.toString());
    }
    this.#ensure(8);
    this.#view.setBigInt64(this.#pos, v, true);
    this.#pos += 8;
  }

  writeF32(v: number): void {
    this.#ensure(4);
    this.#view.setFloat32(this.#pos, v, true);
    this.#pos += 4;
  }

  writeF64(v: number): void {
    this.#ensure(8);
    this.#view.setFloat64(this.#pos, v, true);
    this.#pos += 8;
  }

  writeStr(v: string): void {
    const maxBytes = v.length * 3;
    this.#ensure(4 + maxBytes);
    const lenPos = this.#pos;
    const start = lenPos + 4;
    const res = UTF8_ENCODER.encodeInto(v, this.#buf.subarray(start));
    const written = res.written ?? 0;
    this.#view.setUint32(lenPos, written, true);
    this.#pos = start + written;
  }

  writeBin(bytes: Uint8Array): void {
    const len = bytes.byteLength;
    this.#ensure(4 + len);
    this.#view.setUint32(this.#pos, len, true);
    this.#pos += 4;
    this.#buf.set(bytes, this.#pos);
    this.#pos += len;
  }
}

export class BinaryReader {
  #buf: Uint8Array;
  #view: DataView;
  #pos = 0;

  constructor(buf: Uint8Array) {
    this.#buf = buf;
    this.#view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  }

  #ensure(n: number): void {
    if (n < 0 || this.#buf.byteLength - this.#pos < n) {
      throw new SilkDefectError("unexpected EOF in binary wire payload");
    }
  }

  finish(): void {
    if (this.#pos !== this.#buf.byteLength) {
      throw new SilkDefectError("trailing bytes in binary wire payload");
    }
  }

  readU8(): number {
    this.#ensure(1);
    return this.#buf[this.#pos++]!;
  }

  readI8(): number {
    this.#ensure(1);
    return this.#view.getInt8(this.#pos++);
  }

  readBool(): boolean {
    const b = this.readU8();
    if (b === 0) return false;
    if (b === 1) return true;
    throw new SilkDefectError("invalid boolean byte in binary wire payload: " + String(b));
  }

  readOptionTag(): boolean {
    const b = this.readU8();
    if (b === 0) return false;
    if (b === 1) return true;
    throw new SilkDefectError("invalid option tag in binary wire payload: " + String(b));
  }

  readU16(): number {
    this.#ensure(2);
    const v = this.#view.getUint16(this.#pos, true);
    this.#pos += 2;
    return v;
  }

  readI16(): number {
    this.#ensure(2);
    const v = this.#view.getInt16(this.#pos, true);
    this.#pos += 2;
    return v;
  }

  readU32(): number {
    this.#ensure(4);
    const v = this.#view.getUint32(this.#pos, true);
    this.#pos += 4;
    return v;
  }

  readI32(): number {
    this.#ensure(4);
    const v = this.#view.getInt32(this.#pos, true);
    this.#pos += 4;
    return v;
  }

  readU64(): bigint {
    this.#ensure(8);
    const v = this.#view.getBigUint64(this.#pos, true);
    this.#pos += 8;
    return v;
  }

  readI64(): bigint {
    this.#ensure(8);
    const v = this.#view.getBigInt64(this.#pos, true);
    this.#pos += 8;
    return v;
  }

  readF32(): number {
    this.#ensure(4);
    const v = this.#view.getFloat32(this.#pos, true);
    this.#pos += 4;
    return v;
  }

  readF64(): number {
    this.#ensure(8);
    const v = this.#view.getFloat64(this.#pos, true);
    this.#pos += 8;
    return v;
  }

  readStr(): string {
    const len = this.readU32();
    this.#ensure(len);
    const slice = this.#buf.subarray(this.#pos, this.#pos + len);
    this.#pos += len;
    return len === 0 ? "" : UTF8_DECODER.decode(slice);
  }

  readBin(): Uint8Array {
    const len = this.readU32();
    this.#ensure(len);
    const slice = this.#buf.slice(this.#pos, this.#pos + len);
    this.#pos += len;
    return slice;
  }
}

export function encode_Vec3(enc: BinaryWriter, v: Vec3): void {
  enc.writeF32(v.x);
  enc.writeF32(v.y);
  enc.writeF32(v.z);
}

export function decode_Vec3(dec: BinaryReader): Vec3 {
  return { x: dec.readF32(), y: dec.readF32(), z: dec.readF32() };
}

export function encode_CanonicalCamera(enc: BinaryWriter, v: CanonicalCamera): void {
  encode_Vec3(enc, v.eye);
  encode_Vec3(enc, v.target);
  encode_Vec3(enc, v.up);
  enc.writeF32(v.fovYRad);
  enc.writeF32(v.near);
  enc.writeF32(v.far);
  enc.writeF32(v.aspect);
  ((arr) => { if (arr.length !== 16) throw new SilkDefectError("expected fixed array of length 16, got " + String(arr.length)); for (let i = 0; i < 16; i++) { enc.writeF32(arr[i]!); } })(v.viewProj);
  ((arr) => { if (arr.length !== 16) throw new SilkDefectError("expected fixed array of length 16, got " + String(arr.length)); for (let i = 0; i < 16; i++) { enc.writeF32(arr[i]!); } })(v.invViewProj);
}

export function decode_CanonicalCamera(dec: BinaryReader): CanonicalCamera {
  return { eye: decode_Vec3(dec), target: decode_Vec3(dec), up: decode_Vec3(dec), fovYRad: dec.readF32(), near: dec.readF32(), far: dec.readF32(), aspect: dec.readF32(), viewProj: (() => { const out = new Array<number>(16); for (let i = 0; i < 16; i++) out[i] = dec.readF32(); return out; })(), invViewProj: (() => { const out = new Array<number>(16); for (let i = 0; i < 16; i++) out[i] = dec.readF32(); return out; })() };
}

export function encode_CustomMeshHandle(enc: BinaryWriter, v: CustomMeshHandle): void {
  enc.writeU64(v.engineId);
  enc.writeU32(v.slot);
  enc.writeU32(v.generation);
  enc.writeU64(v.deviceGeneration);
}

export function decode_CustomMeshHandle(dec: BinaryReader): CustomMeshHandle {
  return { engineId: dec.readU64(), slot: dec.readU32(), generation: dec.readU32(), deviceGeneration: dec.readU64() };
}

export function encode_DeviceLost(enc: BinaryWriter, v: DeviceLost): void {
  enc.writeStr(v.reason);
  if (v.detail === undefined) { enc.writeU8(0); } else { enc.writeU8(1); enc.writeStr(v.detail); }
}

export function decode_DeviceLost(dec: BinaryReader): DeviceLost {
  const f_0 = dec.readStr();
  const f_1 = (dec.readOptionTag() ? dec.readStr() : undefined);
  return { reason: f_0, ...(f_1 !== undefined ? { detail: f_1 } : {}) };
}

export function encode_FontAxisSetting(enc: BinaryWriter, v: FontAxisSetting): void {
  enc.writeStr(v.tag);
  enc.writeF64(v.value);
}

export function decode_FontAxisSetting(dec: BinaryReader): FontAxisSetting {
  return { tag: dec.readStr(), value: dec.readF64() };
}

export function encode_FontExtrudeFailed(enc: BinaryWriter, v: FontExtrudeFailed): void {
  enc.writeU32(v.slot);
  if (v.text === undefined) { enc.writeU8(0); } else { enc.writeU8(1); enc.writeStr(v.text); }
  if (v.detail === undefined) { enc.writeU8(0); } else { enc.writeU8(1); enc.writeStr(v.detail); }
}

export function decode_FontExtrudeFailed(dec: BinaryReader): FontExtrudeFailed {
  const f_0 = dec.readU32();
  const f_1 = (dec.readOptionTag() ? dec.readStr() : undefined);
  const f_2 = (dec.readOptionTag() ? dec.readStr() : undefined);
  return { slot: f_0, ...(f_1 !== undefined ? { text: f_1 } : {}), ...(f_2 !== undefined ? { detail: f_2 } : {}) };
}

export function encode_FontInvalid(enc: BinaryWriter, v: FontInvalid): void {
  if (v.detail === undefined) { enc.writeU8(0); } else { enc.writeU8(1); enc.writeStr(v.detail); }
}

export function decode_FontInvalid(dec: BinaryReader): FontInvalid {
  const f_0 = (dec.readOptionTag() ? dec.readStr() : undefined);
  return { ...(f_0 !== undefined ? { detail: f_0 } : {}) };
}

export function encode_FontNotLoaded(enc: BinaryWriter, v: FontNotLoaded): void {
  if (v.slot === undefined) { enc.writeU8(0); } else { enc.writeU8(1); enc.writeU32(v.slot); }
}

export function decode_FontNotLoaded(dec: BinaryReader): FontNotLoaded {
  const f_0 = (dec.readOptionTag() ? dec.readU32() : undefined);
  return { ...(f_0 !== undefined ? { slot: f_0 } : {}) };
}

const ENUM_GeometryKind = ["Sphere", "Box", "Plane", "Torus", "Cylinder", "Cone", "Text3d"] as const;

export function encode_GeometryKind(enc: BinaryWriter, v: GeometryKind): void {
  switch (v) {
    case "Sphere": enc.writeU8(0); break;
    case "Box": enc.writeU8(1); break;
    case "Plane": enc.writeU8(2); break;
    case "Torus": enc.writeU8(3); break;
    case "Cylinder": enc.writeU8(4); break;
    case "Cone": enc.writeU8(5); break;
    case "Text3d": enc.writeU8(6); break;
    default: throw new SilkDefectError("unknown GeometryKind variant: " + String(v));
  }
}

export function decode_GeometryKind(dec: BinaryReader): GeometryKind {
  const v = ENUM_GeometryKind[dec.readU8()];
  if (v === undefined) throw new SilkDefectError("invalid GeometryKind discriminant");
  return v;
}

export function encode_InvalidScenePacket(enc: BinaryWriter, v: InvalidScenePacket): void {
  enc.writeStr(v.detail);
}

export function decode_InvalidScenePacket(dec: BinaryReader): InvalidScenePacket {
  return { detail: dec.readStr() };
}

export function encode_InvalidSurfaceHandle(enc: BinaryWriter, v: InvalidSurfaceHandle): void {
  enc.writeStr(v.detail);
}

export function decode_InvalidSurfaceHandle(dec: BinaryReader): InvalidSurfaceHandle {
  return { detail: dec.readStr() };
}

export function encode_InvalidSvg(enc: BinaryWriter, v: InvalidSvg): void {
  enc.writeStr(v.detail);
}

export function decode_InvalidSvg(dec: BinaryReader): InvalidSvg {
  return { detail: dec.readStr() };
}

export function encode_InvalidUiWire(enc: BinaryWriter, v: InvalidUiWire): void {
  enc.writeStr(v.detail);
}

export function decode_InvalidUiWire(dec: BinaryReader): InvalidUiWire {
  return { detail: dec.readStr() };
}

export function encode_Rgba(enc: BinaryWriter, v: Rgba): void {
  enc.writeF32(v.r);
  enc.writeF32(v.g);
  enc.writeF32(v.b);
  enc.writeF32(v.a);
}

export function decode_Rgba(dec: BinaryReader): Rgba {
  return { r: dec.readF32(), g: dec.readF32(), b: dec.readF32(), a: dec.readF32() };
}

export function encode_PhysicalMaterial(enc: BinaryWriter, v: PhysicalMaterial): void {
  encode_Rgba(enc, v.baseColor);
  encode_Vec3(enc, v.emissive);
  enc.writeF32(v.alphaCutoff);
  enc.writeF32(v.metallic);
  enc.writeF32(v.roughness);
  enc.writeF32(v.clearcoat);
  enc.writeF32(v.clearcoatRoughness);
  encode_Vec3(enc, v.sheenColor);
  enc.writeF32(v.sheenRoughness);
  enc.writeF32(v.transmission);
  enc.writeF32(v.ior);
  enc.writeF32(v.thickness);
  enc.writeF32(v.attenuationDistance);
  encode_Vec3(enc, v.attenuationColor);
}

export function decode_PhysicalMaterial(dec: BinaryReader): PhysicalMaterial {
  return { baseColor: decode_Rgba(dec), emissive: decode_Vec3(dec), alphaCutoff: dec.readF32(), metallic: dec.readF32(), roughness: dec.readF32(), clearcoat: dec.readF32(), clearcoatRoughness: dec.readF32(), sheenColor: decode_Vec3(dec), sheenRoughness: dec.readF32(), transmission: dec.readF32(), ior: dec.readF32(), thickness: dec.readF32(), attenuationDistance: dec.readF32(), attenuationColor: decode_Vec3(dec) };
}

export function encode_MeshDraw(enc: BinaryWriter, v: MeshDraw): void {
  encode_GeometryKind(enc, v.geometry);
  if (v.textSlot === undefined) { enc.writeU8(0); } else { enc.writeU8(1); enc.writeU32(v.textSlot); }
  enc.writeBool(v.unlit);
  ((arr) => { if (arr.length !== 16) throw new SilkDefectError("expected fixed array of length 16, got " + String(arr.length)); for (let i = 0; i < 16; i++) { enc.writeF32(arr[i]!); } })(v.modelMat4);
  encode_PhysicalMaterial(enc, v.material);
}

export function decode_MeshDraw(dec: BinaryReader): MeshDraw {
  const f_0 = decode_GeometryKind(dec);
  const f_1 = (dec.readOptionTag() ? dec.readU32() : undefined);
  const f_2 = dec.readBool();
  const f_3 = (() => { const out = new Array<number>(16); for (let i = 0; i < 16; i++) out[i] = dec.readF32(); return out; })();
  const f_4 = decode_PhysicalMaterial(dec);
  return { geometry: f_0, ...(f_1 !== undefined ? { textSlot: f_1 } : {}), unlit: f_2, modelMat4: f_3, material: f_4 };
}

const ENUM_Mood = ["Cyber", "Solar", "Aurora", "Forge"] as const;

export function encode_Mood(enc: BinaryWriter, v: Mood): void {
  switch (v) {
    case "Cyber": enc.writeU8(0); break;
    case "Solar": enc.writeU8(1); break;
    case "Aurora": enc.writeU8(2); break;
    case "Forge": enc.writeU8(3); break;
    default: throw new SilkDefectError("unknown Mood variant: " + String(v));
  }
}

export function decode_Mood(dec: BinaryReader): Mood {
  const v = ENUM_Mood[dec.readU8()];
  if (v === undefined) throw new SilkDefectError("invalid Mood discriminant");
  return v;
}

export function encode_SurfaceHandle(enc: BinaryWriter, v: SurfaceHandle): void {
  enc.writeU64(v.engineId);
  enc.writeU32(v.slot);
  enc.writeU32(v.generation);
  enc.writeU64(v.deviceGeneration);
}

export function decode_SurfaceHandle(dec: BinaryReader): SurfaceHandle {
  return { engineId: dec.readU64(), slot: dec.readU32(), generation: dec.readU32(), deviceGeneration: dec.readU64() };
}

export function encode_PlaneRaycastHit(enc: BinaryWriter, v: PlaneRaycastHit): void {
  enc.writeBool(v.hit);
  encode_SurfaceHandle(enc, v.surface);
  enc.writeF32(v.u);
  enc.writeF32(v.v);
  enc.writeF32(v.distance);
}

export function decode_PlaneRaycastHit(dec: BinaryReader): PlaneRaycastHit {
  return { hit: dec.readBool(), surface: decode_SurfaceHandle(dec), u: dec.readF32(), v: dec.readF32(), distance: dec.readF32() };
}

export function encode_PointLight(enc: BinaryWriter, v: PointLight): void {
  encode_Vec3(enc, v.position);
  encode_Vec3(enc, v.color);
  enc.writeF32(v.intensity);
  enc.writeF32(v.range);
  enc.writeBool(v.showOrb);
  enc.writeF32(v.orbRadius);
}

export function decode_PointLight(dec: BinaryReader): PointLight {
  return { position: decode_Vec3(dec), color: decode_Vec3(dec), intensity: dec.readF32(), range: dec.readF32(), showOrb: dec.readBool(), orbRadius: dec.readF32() };
}

export function encode_PostFxConfig(enc: BinaryWriter, v: PostFxConfig): void {
  enc.writeBool(v.clustered);
  enc.writeBool(v.gtao);
  enc.writeBool(v.dof);
  enc.writeBool(v.bloom);
  enc.writeBool(v.smaa);
  enc.writeBool(v.agx);
  enc.writeF32(v.exposure);
  enc.writeF32(v.bloomIntensity);
  enc.writeF32(v.focusDist);
  enc.writeF32(v.dofBlur);
}

export function decode_PostFxConfig(dec: BinaryReader): PostFxConfig {
  return { clustered: dec.readBool(), gtao: dec.readBool(), dof: dec.readBool(), bloom: dec.readBool(), smaa: dec.readBool(), agx: dec.readBool(), exposure: dec.readF32(), bloomIntensity: dec.readF32(), focusDist: dec.readF32(), dofBlur: dec.readF32() };
}

export function encode_PrismOrbConfig(enc: BinaryWriter, v: PrismOrbConfig): void {
  enc.writeBool(v.enabled);
  ((arr) => { if (arr.length !== 16) throw new SilkDefectError("expected fixed array of length 16, got " + String(arr.length)); for (let i = 0; i < 16; i++) { enc.writeF32(arr[i]!); } })(v.modelMat4);
}

export function decode_PrismOrbConfig(dec: BinaryReader): PrismOrbConfig {
  return { enabled: dec.readBool(), modelMat4: (() => { const out = new Array<number>(16); for (let i = 0; i < 16; i++) out[i] = dec.readF32(); return out; })() };
}

export function encode_ShaderCompileFailed(enc: BinaryWriter, v: ShaderCompileFailed): void {
  enc.writeStr(v.stage);
  if (v.detail === undefined) { enc.writeU8(0); } else { enc.writeU8(1); enc.writeStr(v.detail); }
}

export function decode_ShaderCompileFailed(dec: BinaryReader): ShaderCompileFailed {
  const f_0 = dec.readStr();
  const f_1 = (dec.readOptionTag() ? dec.readStr() : undefined);
  return { stage: f_0, ...(f_1 !== undefined ? { detail: f_1 } : {}) };
}

export function encode_ShapedTextExtrudeOptions(enc: BinaryWriter, v: ShapedTextExtrudeOptions): void {
  enc.writeStr(v.family);
  enc.writeF32(v.fontSizePx);
  enc.writeF32(v.maxWidthPx);
  enc.writeBool(v.rtl);
  enc.writeF32(v.weight);
  enc.writeF32(v.depth);
  enc.writeF32(v.bevelSize);
  enc.writeU32(v.bevelSegments);
  enc.writeF32(v.scale);
  ((arr) => { enc.writeU32(arr.length); for (let i = 0; i < arr.length; i++) { encode_FontAxisSetting(enc, arr[i]!); } })(v.variations);
}

export function decode_ShapedTextExtrudeOptions(dec: BinaryReader): ShapedTextExtrudeOptions {
  return { family: dec.readStr(), fontSizePx: dec.readF32(), maxWidthPx: dec.readF32(), rtl: dec.readBool(), weight: dec.readF32(), depth: dec.readF32(), bevelSize: dec.readF32(), bevelSegments: dec.readU32(), scale: dec.readF32(), variations: (() => { const n = dec.readU32(); const out = new Array<FontAxisSetting>(n); for (let i = 0; i < n; i++) out[i] = decode_FontAxisSetting(dec); return out; })() };
}

export function encode_ShapedTextMeshResult(enc: BinaryWriter, v: ShapedTextMeshResult): void {
  encode_CustomMeshHandle(enc, v.mesh);
  enc.writeU32(v.triangleCount);
  enc.writeF32(v.minX);
  enc.writeF32(v.minY);
  enc.writeF32(v.minZ);
  enc.writeF32(v.maxX);
  enc.writeF32(v.maxY);
  enc.writeF32(v.maxZ);
  enc.writeU32(v.glyphCount);
  enc.writeU32(v.lineCount);
  enc.writeU32(v.nonOutlineGlyphCount);
}

export function decode_ShapedTextMeshResult(dec: BinaryReader): ShapedTextMeshResult {
  return { mesh: decode_CustomMeshHandle(dec), triangleCount: dec.readU32(), minX: dec.readF32(), minY: dec.readF32(), minZ: dec.readF32(), maxX: dec.readF32(), maxY: dec.readF32(), maxZ: dec.readF32(), glyphCount: dec.readU32(), lineCount: dec.readU32(), nonOutlineGlyphCount: dec.readU32() };
}

export function encode_SparseMeshDraw(enc: BinaryWriter, v: SparseMeshDraw): void {
  encode_CustomMeshHandle(enc, v.mesh);
  if (v.albedoSurface === undefined) { enc.writeU8(0); } else { enc.writeU8(1); encode_SurfaceHandle(enc, v.albedoSurface); }
  enc.writeBool(v.premultipliedAlbedo);
  ((arr) => { if (arr.length !== 16) throw new SilkDefectError("expected fixed array of length 16, got " + String(arr.length)); for (let i = 0; i < 16; i++) { enc.writeF32(arr[i]!); } })(v.modelMat4);
  encode_PhysicalMaterial(enc, v.material);
  enc.writeBool(v.doubleSided);
  enc.writeBool(v.castShadows);
  enc.writeBool(v.unlit);
  enc.writeBool(v.transparent);
}

export function decode_SparseMeshDraw(dec: BinaryReader): SparseMeshDraw {
  const f_0 = decode_CustomMeshHandle(dec);
  const f_1 = (dec.readOptionTag() ? decode_SurfaceHandle(dec) : undefined);
  const f_2 = dec.readBool();
  const f_3 = (() => { const out = new Array<number>(16); for (let i = 0; i < 16; i++) out[i] = dec.readF32(); return out; })();
  const f_4 = decode_PhysicalMaterial(dec);
  const f_5 = dec.readBool();
  const f_6 = dec.readBool();
  const f_7 = dec.readBool();
  const f_8 = dec.readBool();
  return { mesh: f_0, ...(f_1 !== undefined ? { albedoSurface: f_1 } : {}), premultipliedAlbedo: f_2, modelMat4: f_3, material: f_4, doubleSided: f_5, castShadows: f_6, unlit: f_7, transparent: f_8 };
}

export function encode_SunLight(enc: BinaryWriter, v: SunLight): void {
  encode_Vec3(enc, v.directionToLight);
  encode_Vec3(enc, v.color);
  enc.writeF32(v.intensity);
  enc.writeBool(v.shadows);
}

export function decode_SunLight(dec: BinaryReader): SunLight {
  return { directionToLight: decode_Vec3(dec), color: decode_Vec3(dec), intensity: dec.readF32(), shadows: dec.readBool() };
}

export function encode_SurfaceCycle(enc: BinaryWriter, v: SurfaceCycle): void {
  enc.writeStr(v.detail);
}

export function decode_SurfaceCycle(dec: BinaryReader): SurfaceCycle {
  return { detail: dec.readStr() };
}

export function encode_SvgExtrudeMeshResult(enc: BinaryWriter, v: SvgExtrudeMeshResult): void {
  encode_CustomMeshHandle(enc, v.mesh);
  enc.writeU32(v.triangleCount);
  enc.writeF32(v.minX);
  enc.writeF32(v.minY);
  enc.writeF32(v.minZ);
  enc.writeF32(v.maxX);
  enc.writeF32(v.maxY);
  enc.writeF32(v.maxZ);
  enc.writeBool(v.fellBackToPlane);
  if (v.unsupportedFeature === undefined) { enc.writeU8(0); } else { enc.writeU8(1); enc.writeStr(v.unsupportedFeature); }
}

export function decode_SvgExtrudeMeshResult(dec: BinaryReader): SvgExtrudeMeshResult {
  const f_0 = decode_CustomMeshHandle(dec);
  const f_1 = dec.readU32();
  const f_2 = dec.readF32();
  const f_3 = dec.readF32();
  const f_4 = dec.readF32();
  const f_5 = dec.readF32();
  const f_6 = dec.readF32();
  const f_7 = dec.readF32();
  const f_8 = dec.readBool();
  const f_9 = (dec.readOptionTag() ? dec.readStr() : undefined);
  return { mesh: f_0, triangleCount: f_1, minX: f_2, minY: f_3, minZ: f_4, maxX: f_5, maxY: f_6, maxZ: f_7, fellBackToPlane: f_8, ...(f_9 !== undefined ? { unsupportedFeature: f_9 } : {}) };
}

const ENUM_SvgSecurityMode = ["SecureStatic", "SecureAnimated", "HostAssetsStatic", "HostAssetsAnimated"] as const;

export function encode_SvgSecurityMode(enc: BinaryWriter, v: SvgSecurityMode): void {
  switch (v) {
    case "SecureStatic": enc.writeU8(0); break;
    case "SecureAnimated": enc.writeU8(1); break;
    case "HostAssetsStatic": enc.writeU8(2); break;
    case "HostAssetsAnimated": enc.writeU8(3); break;
    default: throw new SilkDefectError("unknown SvgSecurityMode variant: " + String(v));
  }
}

export function decode_SvgSecurityMode(dec: BinaryReader): SvgSecurityMode {
  const v = ENUM_SvgSecurityMode[dec.readU8()];
  if (v === undefined) throw new SilkDefectError("invalid SvgSecurityMode discriminant");
  return v;
}

export function encode_SvgExtrudeOptions(enc: BinaryWriter, v: SvgExtrudeOptions): void {
  encode_SvgSecurityMode(enc, v.mode);
  enc.writeU32(v.width);
  enc.writeU32(v.height);
  enc.writeF32(v.depth);
  enc.writeF32(v.bevelSize);
  enc.writeU32(v.bevelSegments);
  enc.writeF32(v.scale);
  enc.writeBool(v.fallbackPlane);
}

export function decode_SvgExtrudeOptions(dec: BinaryReader): SvgExtrudeOptions {
  return { mode: decode_SvgSecurityMode(dec), width: dec.readU32(), height: dec.readU32(), depth: dec.readF32(), bevelSize: dec.readF32(), bevelSegments: dec.readU32(), scale: dec.readF32(), fallbackPlane: dec.readBool() };
}

export function encode_SvgHitResult(enc: BinaryWriter, v: SvgHitResult): void {
  enc.writeBool(v.hit);
  enc.writeU32(v.documentId);
  enc.writeU32(v.nodeId);
  enc.writeBool(v.hasHost);
  enc.writeU32(v.hostDocumentId);
  enc.writeU32(v.hostNodeId);
}

export function decode_SvgHitResult(dec: BinaryReader): SvgHitResult {
  return { hit: dec.readBool(), documentId: dec.readU32(), nodeId: dec.readU32(), hasHost: dec.readBool(), hostDocumentId: dec.readU32(), hostNodeId: dec.readU32() };
}

export function encode_TextExtrudeOptions(enc: BinaryWriter, v: TextExtrudeOptions): void {
  enc.writeF32(v.weight);
  enc.writeF32(v.depth);
  enc.writeF32(v.bevel);
}

export function decode_TextExtrudeOptions(dec: BinaryReader): TextExtrudeOptions {
  return { weight: dec.readF32(), depth: dec.readF32(), bevel: dec.readF32() };
}

export function encode_TextMeshMetrics(enc: BinaryWriter, v: TextMeshMetrics): void {
  enc.writeU32(v.triangleCount);
  enc.writeF32(v.minX);
  enc.writeF32(v.minY);
  enc.writeF32(v.minZ);
  enc.writeF32(v.maxX);
  enc.writeF32(v.maxY);
  enc.writeF32(v.maxZ);
}

export function decode_TextMeshMetrics(dec: BinaryReader): TextMeshMetrics {
  return { triangleCount: dec.readU32(), minX: dec.readF32(), minY: dec.readF32(), minZ: dec.readF32(), maxX: dec.readF32(), maxY: dec.readF32(), maxZ: dec.readF32() };
}

export function encode_TypedSceneFrame(enc: BinaryWriter, v: TypedSceneFrame): void {
  encode_Mood(enc, v.mood);
  enc.writeF32(v.timeSec);
  encode_CanonicalCamera(enc, v.camera);
  encode_SunLight(enc, v.sun);
  encode_PostFxConfig(enc, v.postfx);
  encode_PrismOrbConfig(enc, v.prismOrb);
  ((arr) => { enc.writeU32(arr.length); for (let i = 0; i < arr.length; i++) { encode_MeshDraw(enc, arr[i]!); } })(v.meshes);
  ((arr) => { enc.writeU32(arr.length); for (let i = 0; i < arr.length; i++) { encode_PointLight(enc, arr[i]!); } })(v.lights);
}

export function decode_TypedSceneFrame(dec: BinaryReader): TypedSceneFrame {
  return { mood: decode_Mood(dec), timeSec: dec.readF32(), camera: decode_CanonicalCamera(dec), sun: decode_SunLight(dec), postfx: decode_PostFxConfig(dec), prismOrb: decode_PrismOrbConfig(dec), meshes: (() => { const n = dec.readU32(); const out = new Array<MeshDraw>(n); for (let i = 0; i < n; i++) out[i] = decode_MeshDraw(dec); return out; })(), lights: (() => { const n = dec.readU32(); const out = new Array<PointLight>(n); for (let i = 0; i < n; i++) out[i] = decode_PointLight(dec); return out; })() };
}

export function encode_UiHitMirrorEntry(enc: BinaryWriter, v: UiHitMirrorEntry): void {
  enc.writeU32(v.nodeId);
  enc.writeF32(v.minX);
  enc.writeF32(v.minY);
  enc.writeF32(v.maxX);
  enc.writeF32(v.maxY);
  enc.writeBool(v.ambiguous);
}

export function decode_UiHitMirrorEntry(dec: BinaryReader): UiHitMirrorEntry {
  return { nodeId: dec.readU32(), minX: dec.readF32(), minY: dec.readF32(), maxX: dec.readF32(), maxY: dec.readF32(), ambiguous: dec.readBool() };
}

export function encode_UiMutationFailed(enc: BinaryWriter, v: UiMutationFailed): void {
  enc.writeU32(v.mutationIndex);
  enc.writeStr(v.detail);
}

export function decode_UiMutationFailed(dec: BinaryReader): UiMutationFailed {
  return { mutationIndex: dec.readU32(), detail: dec.readStr() };
}

export function encode_UiSurfaceExtrudeOptions(enc: BinaryWriter, v: UiSurfaceExtrudeOptions): void {
  enc.writeF32(v.depth);
  enc.writeF32(v.bevelSize);
  enc.writeU32(v.bevelSegments);
  enc.writeF32(v.scale);
  enc.writeF64(v.timeSec);
}

export function decode_UiSurfaceExtrudeOptions(dec: BinaryReader): UiSurfaceExtrudeOptions {
  return { depth: dec.readF32(), bevelSize: dec.readF32(), bevelSegments: dec.readU32(), scale: dec.readF32(), timeSec: dec.readF64() };
}

export function encode_UnsupportedProfile(enc: BinaryWriter, v: UnsupportedProfile): void {
  enc.writeStr(v.feature);
  enc.writeStr(v.requiredProfile);
}

export function decode_UnsupportedProfile(dec: BinaryReader): UnsupportedProfile {
  return { feature: dec.readStr(), requiredProfile: dec.readStr() };
}

export function encode_UnsupportedSvgExtrusionFeature(enc: BinaryWriter, v: UnsupportedSvgExtrusionFeature): void {
  enc.writeStr(v.feature);
  if (v.detail === undefined) { enc.writeU8(0); } else { enc.writeU8(1); enc.writeStr(v.detail); }
}

export function decode_UnsupportedSvgExtrusionFeature(dec: BinaryReader): UnsupportedSvgExtrusionFeature {
  const f_0 = dec.readStr();
  const f_1 = (dec.readOptionTag() ? dec.readStr() : undefined);
  return { feature: f_0, ...(f_1 !== undefined ? { detail: f_1 } : {}) };
}

export function encode_WorldPlaneConfig(enc: BinaryWriter, v: WorldPlaneConfig): void {
  encode_SurfaceHandle(enc, v.surface);
  ((arr) => { if (arr.length !== 16) throw new SilkDefectError("expected fixed array of length 16, got " + String(arr.length)); for (let i = 0; i < 16; i++) { enc.writeF32(arr[i]!); } })(v.modelMat4);
  enc.writeF32(v.halfWidth);
  enc.writeF32(v.halfHeight);
  enc.writeF32(v.opacity);
  enc.writeBool(v.doubleSided);
}

export function decode_WorldPlaneConfig(dec: BinaryReader): WorldPlaneConfig {
  return { surface: decode_SurfaceHandle(dec), modelMat4: (() => { const out = new Array<number>(16); for (let i = 0; i < 16; i++) out[i] = dec.readF32(); return out; })(), halfWidth: dec.readF32(), halfHeight: dec.readF32(), opacity: dec.readF32(), doubleSided: dec.readBool() };
}

// ============================================================================
// Shared WASM Runtime Instance
// ============================================================================

export class WasmRuntime {
  #instance!: WebAssembly.Instance;
  #exports!: WebAssembly.Exports;
  #memory!: WebAssembly.Memory;
  #buf: ArrayBuffer | null = null;
  #u8: Uint8Array | null = null;
  #view: DataView | null = null;
  #outSlotPtr = 0;
  #slabPtr = 0;
  #slabCap = 0;
  #slabBuf: ArrayBuffer | null = null;
  #wireWriter = new BinaryWriter();
  #depth = 0;
  #closing = false;
  #disposed = false;
  #poisoned = false;
  #poisonReport = "";
  #poisonCause: unknown = undefined;



  static async instantiate(source: WasmSource, options?: InstantiateOptions): Promise<WasmRuntime> {
    const rt = new WasmRuntime();
    const baseSilkImports: { [key: string]: WebAssembly.ImportValue } = {
      random: (ptr: number, len: number): void => {
        if (len === 0) return;
        const u8 = rt.#memU8();
        let offset = 0;
        while (offset < len) {
          const chunk = Math.min(65536, len - offset);
          crypto.getRandomValues(u8.subarray(ptr + offset, ptr + offset + chunk) as Uint8Array<ArrayBuffer>);
          offset += chunk;
        }
      },
      clock: (monotonic: number): number => {
        return monotonic !== 0 ? performance.now() : Date.now();
      },
      "time-zone": (ptr: number, cap: number): number => {
        const tz = Intl.DateTimeFormat().resolvedOptions().timeZone ?? "";
        if (!tz) return 0;
        const encoded = UTF8_ENCODER.encode(tz);
        if (encoded.byteLength > cap) return 0;
        rt.#memU8().set(encoded, ptr);
        return encoded.byteLength;
      },
    };

    const imports: WebAssembly.Imports = { ...(options?.extraImports ?? {}) };
    imports.silk = {
      ...baseSilkImports,
      ...((options?.extraImports?.silk as { [key: string]: WebAssembly.ImportValue } | undefined) ?? {}),
    };



    let instance: WebAssembly.Instance;
    if (source instanceof WebAssembly.Module) {
      instance = await WebAssembly.instantiate(source, imports);
    } else if (typeof Response !== "undefined" && (source instanceof Response || "then" in source)) {
      const resp = await source;
      if (typeof WebAssembly.instantiateStreaming === "function") {
        const res = await WebAssembly.instantiateStreaming(resp, imports);
        instance = res.instance;
      } else {
        const bytes = await resp.arrayBuffer();
        const res = (await WebAssembly.instantiate(bytes, imports)) as WebAssembly.WebAssemblyInstantiatedSource | WebAssembly.Instance;
        instance = "instance" in res ? res.instance : res;
      }
    } else {
      const res = (await WebAssembly.instantiate(source as BufferSource, imports)) as WebAssembly.WebAssemblyInstantiatedSource | WebAssembly.Instance;
      instance = "instance" in res ? res.instance : res;
    }

    rt.#instance = instance;
    rt.#exports = instance.exports;
    const mem = instance.exports.memory;
    if (!(mem instanceof WebAssembly.Memory)) {
      throw new SilkDefectError("WASM module does not export linear memory");
    }
    rt.#memory = mem;

    const hashFn = instance.exports.silk_wb_abi_hash;
    if (typeof hashFn !== "function") {
      throw new SilkDefectError("WASM module missing silk_wb_abi_hash export");
    }
    const actualHash = BigInt.asUintN(64, (hashFn as () => bigint)());
    if (actualHash !== ABI_HASH) {
      throw new SilkAbiMismatchError(ABI_HASH, actualHash);
    }

    rt.#outSlotPtr = rt.#alloc(16, 4);
    if (rt.#outSlotPtr === 0) throw new SilkDefectError("failed to allocate WASM result header slot");
    options?.onInstantiate?.(instance);

    return rt;
  }

  get instance(): WebAssembly.Instance { return this.#instance; }
  get memory(): WebAssembly.Memory { return this.#memory; }
  get exports(): WebAssembly.Exports { return this.#exports; }
  get isPoisoned(): boolean { return this.#poisoned; }
  get isDisposed(): boolean { return this.#disposed || this.#closing; }

  slabView(byteLength: number): Uint8Array {
    this.assertAlive();
    const size = byteLength >>> 0;
    if (size === 0) return this.#memU8().subarray(0, 0);
    if (this.#depth !== 0) {
      throw new SilkDefectError("slabView() cannot be called re-entrantly while a WASM call is active");
    }
    const ptr = this.#reserveSlab(size);
    return this.#memU8().subarray(ptr, ptr + size);
  }

  #refreshMemory(): void {
    const cur = this.#memory.buffer;
    if (cur !== this.#buf) {
      this.#buf = cur;
      this.#u8 = new Uint8Array(cur);
      this.#view = new DataView(cur);
    }
  }

  #memU8(): Uint8Array {
    this.#refreshMemory();
    return this.#u8!;
  }

  #memView(): DataView {
    this.#refreshMemory();
    return this.#view!;
  }

  #alloc(size: number, align: number): number {
    return ((this.#exports.silk_wb_alloc as (s: number, a: number) => number)(size, align)) >>> 0;
  }

  #free(ptr: number, size: number, align: number): void {
    (this.#exports.silk_wb_free as (p: number, s: number, a: number) => void)(ptr, size, align);
  }

  #resultFree(ptr: number, cap: number): void {
    (this.#exports.silk_wb_result_free as (p: number, c: number) => void)(ptr, cap);
  }

  #reserveSlab(minBytes: number): number {
    const cur = this.#memory.buffer;
    if (this.#slabPtr !== 0 && minBytes <= this.#slabCap && this.#slabBuf === cur) {
      return this.#slabPtr;
    }
    const ptr = ((this.#exports.silk_wb_slab_reserve as (m: number) => number)(minBytes)) >>> 0;
    if (minBytes > 0 && ptr === 0) {
      throw new SilkDefectError("WASM failed to reserve input slab of " + String(minBytes) + " bytes");
    }
    this.#slabPtr = ptr;
    this.#slabCap = minBytes;
    this.#slabBuf = this.#memory.buffer;
    return ptr;
  }

  #readReport(): string {
    try {
      const reportPtrFn = this.#exports.silk_report as (() => number) | undefined;
      const reportLenFn = this.#exports.silk_report_length as (() => number) | undefined;
      if (typeof reportPtrFn !== "function" || typeof reportLenFn !== "function") return "";
      const len = reportLenFn() >>> 0;
      if (len === 0) return "";
      const ptr = reportPtrFn() >>> 0;
      return UTF8_DECODER.decode(this.#memU8().subarray(ptr, ptr + len)).trim();
    } catch {
      return "";
    }
  }

  #markPoisoned(err: unknown): SilkTrapError {
    if (!this.#poisoned) {
      this.#poisoned = true;
      this.#poisonReport = this.#readReport();
      this.#poisonCause = err;
    }
    const trapErr =
      err instanceof SilkTrapError
        ? err
        : new SilkTrapError(
            (err instanceof Error ? err.message : String(err)) || "WASM guest trapped",
            this.#poisonReport,
            err,
          );


    return trapErr;
  }

  assertAlive(): void {
    if (this.#poisoned) {
      throw new SilkTrapError("WASM instance is poisoned", this.#poisonReport, this.#poisonCause);
    }
    if (this.#closing || this.#disposed) {
      throw new SilkDisposedInstanceError("WASM instance has been disposed");
    }
  }

  assertHandle(cell: HandleCell, expectedType: string): void {
    if (cell.rt !== this) {
      throw new ForeignHandleError(`${expectedType} handle belongs to a different WASM instance`);
    }
    if (cell.gen === 0) {
      throw new DisposedHandleError(`${expectedType} handle has already been disposed or moved`);
    }
  }

  dropHandle(dropExportName: string, cell: HandleCell): void {
    if (cell.gen === 0) return;
    if (cell.rt !== this) {
      throw new ForeignHandleError(`${cell.typeName} handle belongs to a different WASM instance`);
    }
    const slot = cell.slot;
    const gen = cell.gen;
    cell.gen = 0;
    if (this.#closing || this.#disposed || this.#poisoned) {
      return;
    }
    this.#depth++;
    try {
      (this.#exports[dropExportName] as (s: number, g: number) => void)(slot, gen);
    } catch (err) {
      throw this.#markPoisoned(err);
    } finally {
      this.#depth--;
      if (this.#depth === 0 && this.#closing && !this.#disposed) {
        this.#finalizeDispose();
      }
    }
  }

  dispose(): void {
    if (this.#disposed || this.#closing) return;
    this.#closing = true;


    if (this.#depth === 0) {
      this.#finalizeDispose();
    }
  }

  #finalizeDispose(): void {
    this.#disposed = true;
    this.#slabPtr = 0;
    this.#slabCap = 0;
    this.#slabBuf = null;
    const outPtr = this.#outSlotPtr;
    this.#outSlotPtr = 0;
    if (this.#poisoned) return;
    if (outPtr !== 0) {
      try {
        this.#free(outPtr, 16, 4);
      } catch {
        // best-effort slot cleanup
      }
    }
    const shutdown = this.#exports.silk_wb_shutdown as (() => void) | undefined;
    if (typeof shutdown === "function") {
      try {
        shutdown();
      } catch (err) {
        this.#markPoisoned(err);
      }
    }
  }


  call_GfxScene_create(p0: number, p1: number, p2: string, p3: bigint): { readonly ok: true; readonly value: RawHandle } | { readonly ok: false; readonly tag: number; readonly payload: Uint8Array } {
    this.assertAlive();
    const buf2 = UTF8_ENCODER.encode(p2);
    const isTopLevel = this.#depth === 0;
    const tempAllocs: [number, number, number][] = [];
    this.#depth++;
    try {
      let outPtr = 0;
      if (isTopLevel) {
        outPtr = this.#outSlotPtr;
      } else {
        outPtr = this.#alloc(16, 4);
        tempAllocs.push([outPtr, 16, 4]);
      }
      let totalIn = 0;
      totalIn += buf2.byteLength;
      let basePtr = 0;
      if (isTopLevel) {
        basePtr = this.#reserveSlab(totalIn);
      } else if (totalIn > 0) {
        basePtr = this.#alloc(totalIn, 4);
        tempAllocs.push([basePtr, totalIn, 4]);
      }
      let cursor = basePtr;
      const ptr2 = cursor;
      if (buf2.byteLength > 0) { this.#memU8().set(buf2, ptr2); cursor += buf2.byteLength; }
      (this.#exports["silk_wb_m_GfxScene_create"] as Function)(p0, p1, ptr2, buf2.byteLength, p3, outPtr);
      const view = this.#memView();
      const tag = view.getUint32(outPtr, true);
      const resPtr = view.getUint32(outPtr + 4, true);
      const resLen = view.getUint32(outPtr + 8, true);
      const resCap = view.getUint32(outPtr + 12, true);
      let payload: Uint8Array = EMPTY_U8;
      if (resCap > 0) {
        try {
          payload = this.#memU8().slice(resPtr, resPtr + resLen);
        } finally {
          if (!this.#poisoned) this.#resultFree(resPtr, resCap);
        }
      }
      if (tag === 1) {
        const msg = payload.byteLength > 0 ? UTF8_DECODER.decode(payload) : "guest defect or out of memory";
        throw new SilkDefectError(msg);
      }
      if (tag !== 0) {
        return { ok: false, tag, payload };
      }
      return { ok: true, value: { slot: resPtr, gen: resLen } };
    } catch (err) {
      if (err instanceof SilkDefectError) throw err;
      throw this.#markPoisoned(err);
    } finally {
      if (!this.#poisoned) {
        for (let i = tempAllocs.length - 1; i >= 0; i--) {
          const [p, s, a] = tempAllocs[i]!;
          this.#free(p, s, a);
        }
      }
      this.#depth--;
      if (this.#depth === 0 && this.#closing && !this.#disposed) {
        this.#finalizeDispose();
      }
    }
  }

  call_GfxScene_engineId(p0: HandleCell): bigint {
    this.assertHandle(p0, "GfxScene");
    this.assertAlive();
    const h0Slot = p0.slot;
    const h0Gen = p0.gen;
    const isTopLevel = this.#depth === 0;
    const tempAllocs: [number, number, number][] = [];
    this.#depth++;
    try {
      const raw = (this.#exports["silk_wb_m_GfxScene_engineId"] as Function)(h0Slot, h0Gen);
      return BigInt.asUintN(64, raw);
    } catch (err) {
      if (err instanceof SilkDefectError) throw err;
      throw this.#markPoisoned(err);
    } finally {
      if (!this.#poisoned) {
        for (let i = tempAllocs.length - 1; i >= 0; i--) {
          const [p, s, a] = tempAllocs[i]!;
          this.#free(p, s, a);
        }
      }
      this.#depth--;
      if (this.#depth === 0 && this.#closing && !this.#disposed) {
        this.#finalizeDispose();
      }
    }
  }

  call_GfxScene_poll(p0: HandleCell): { readonly ok: true; readonly value: number } | { readonly ok: false; readonly tag: number; readonly payload: Uint8Array } {
    this.assertHandle(p0, "GfxScene");
    this.assertAlive();
    const h0Slot = p0.slot;
    const h0Gen = p0.gen;
    const isTopLevel = this.#depth === 0;
    const tempAllocs: [number, number, number][] = [];
    this.#depth++;
    try {
      let outPtr = 0;
      if (isTopLevel) {
        outPtr = this.#outSlotPtr;
      } else {
        outPtr = this.#alloc(16, 4);
        tempAllocs.push([outPtr, 16, 4]);
      }
      (this.#exports["silk_wb_m_GfxScene_poll"] as Function)(h0Slot, h0Gen, outPtr);
      const view = this.#memView();
      const tag = view.getUint32(outPtr, true);
      const resPtr = view.getUint32(outPtr + 4, true);
      const resLen = view.getUint32(outPtr + 8, true);
      const resCap = view.getUint32(outPtr + 12, true);
      let payload: Uint8Array = EMPTY_U8;
      if (resCap > 0) {
        try {
          payload = this.#memU8().slice(resPtr, resPtr + resLen);
        } finally {
          if (!this.#poisoned) this.#resultFree(resPtr, resCap);
        }
      }
      if (tag === 1) {
        const msg = payload.byteLength > 0 ? UTF8_DECODER.decode(payload) : "guest defect or out of memory";
        throw new SilkDefectError(msg);
      }
      if (tag !== 0) {
        return { ok: false, tag, payload };
      }
      return { ok: true, value: (resPtr | 0) };
    } catch (err) {
      if (err instanceof SilkDefectError) throw err;
      throw this.#markPoisoned(err);
    } finally {
      if (!this.#poisoned) {
        for (let i = tempAllocs.length - 1; i >= 0; i--) {
          const [p, s, a] = tempAllocs[i]!;
          this.#free(p, s, a);
        }
      }
      this.#depth--;
      if (this.#depth === 0 && this.#closing && !this.#disposed) {
        this.#finalizeDispose();
      }
    }
  }

  call_GfxScene_resize(p0: HandleCell, p1: number, p2: number): { readonly ok: true; readonly value: void } | { readonly ok: false; readonly tag: number; readonly payload: Uint8Array } {
    this.assertHandle(p0, "GfxScene");
    this.assertAlive();
    const h0Slot = p0.slot;
    const h0Gen = p0.gen;
    const isTopLevel = this.#depth === 0;
    const tempAllocs: [number, number, number][] = [];
    this.#depth++;
    try {
      let outPtr = 0;
      if (isTopLevel) {
        outPtr = this.#outSlotPtr;
      } else {
        outPtr = this.#alloc(16, 4);
        tempAllocs.push([outPtr, 16, 4]);
      }
      (this.#exports["silk_wb_m_GfxScene_resize"] as Function)(h0Slot, h0Gen, p1, p2, outPtr);
      const view = this.#memView();
      const tag = view.getUint32(outPtr, true);
      const resPtr = view.getUint32(outPtr + 4, true);
      const resLen = view.getUint32(outPtr + 8, true);
      const resCap = view.getUint32(outPtr + 12, true);
      let payload: Uint8Array = EMPTY_U8;
      if (resCap > 0) {
        try {
          payload = this.#memU8().slice(resPtr, resPtr + resLen);
        } finally {
          if (!this.#poisoned) this.#resultFree(resPtr, resCap);
        }
      }
      if (tag === 1) {
        const msg = payload.byteLength > 0 ? UTF8_DECODER.decode(payload) : "guest defect or out of memory";
        throw new SilkDefectError(msg);
      }
      if (tag !== 0) {
        return { ok: false, tag, payload };
      }
      return { ok: true, value: undefined };
    } catch (err) {
      if (err instanceof SilkDefectError) throw err;
      throw this.#markPoisoned(err);
    } finally {
      if (!this.#poisoned) {
        for (let i = tempAllocs.length - 1; i >= 0; i--) {
          const [p, s, a] = tempAllocs[i]!;
          this.#free(p, s, a);
        }
      }
      this.#depth--;
      if (this.#depth === 0 && this.#closing && !this.#disposed) {
        this.#finalizeDispose();
      }
    }
  }

  call_GfxScene_loadFont(p0: HandleCell, p1: Uint8Array): { readonly ok: true; readonly value: void } | { readonly ok: false; readonly tag: number; readonly payload: Uint8Array } {
    this.assertHandle(p0, "GfxScene");
    this.assertAlive();
    const h0Slot = p0.slot;
    const h0Gen = p0.gen;
    const buf1 = p1;
    const isTopLevel = this.#depth === 0;
    const tempAllocs: [number, number, number][] = [];
    this.#depth++;
    try {
      let outPtr = 0;
      if (isTopLevel) {
        outPtr = this.#outSlotPtr;
      } else {
        outPtr = this.#alloc(16, 4);
        tempAllocs.push([outPtr, 16, 4]);
      }
      let ptr1 = 0;
      if (buf1.byteLength > 0) {
        if (buf1.buffer === this.#memory.buffer) {
          ptr1 = buf1.byteOffset;
        } else {
          if (isTopLevel) {
            ptr1 = this.#reserveSlab(buf1.byteLength);
          } else {
            ptr1 = this.#alloc(buf1.byteLength, 4);
            tempAllocs.push([ptr1, buf1.byteLength, 4]);
          }
          this.#memU8().set(buf1, ptr1);
        }
      }
      (this.#exports["silk_wb_m_GfxScene_loadFont"] as Function)(h0Slot, h0Gen, ptr1, buf1.byteLength, outPtr);
      const view = this.#memView();
      const tag = view.getUint32(outPtr, true);
      const resPtr = view.getUint32(outPtr + 4, true);
      const resLen = view.getUint32(outPtr + 8, true);
      const resCap = view.getUint32(outPtr + 12, true);
      let payload: Uint8Array = EMPTY_U8;
      if (resCap > 0) {
        try {
          payload = this.#memU8().slice(resPtr, resPtr + resLen);
        } finally {
          if (!this.#poisoned) this.#resultFree(resPtr, resCap);
        }
      }
      if (tag === 1) {
        const msg = payload.byteLength > 0 ? UTF8_DECODER.decode(payload) : "guest defect or out of memory";
        throw new SilkDefectError(msg);
      }
      if (tag !== 0) {
        return { ok: false, tag, payload };
      }
      return { ok: true, value: undefined };
    } catch (err) {
      if (err instanceof SilkDefectError) throw err;
      throw this.#markPoisoned(err);
    } finally {
      if (!this.#poisoned) {
        for (let i = tempAllocs.length - 1; i >= 0; i--) {
          const [p, s, a] = tempAllocs[i]!;
          this.#free(p, s, a);
        }
      }
      this.#depth--;
      if (this.#depth === 0 && this.#closing && !this.#disposed) {
        this.#finalizeDispose();
      }
    }
  }

  call_GfxScene_setText(p0: HandleCell, p1: number, p2: string, p3: TextExtrudeOptions): { readonly ok: true; readonly value: TextMeshMetrics } | { readonly ok: false; readonly tag: number; readonly payload: Uint8Array } {
    this.assertHandle(p0, "GfxScene");
    this.assertAlive();
    const h0Slot = p0.slot;
    const h0Gen = p0.gen;
    const buf2 = UTF8_ENCODER.encode(p2);
    const enc3 = this.#depth === 0 ? (this.#wireWriter.reset(), this.#wireWriter) : new BinaryWriter();
    encode_TextExtrudeOptions(enc3, p3); const buf3 = enc3.finish();
    const isTopLevel = this.#depth === 0;
    const tempAllocs: [number, number, number][] = [];
    this.#depth++;
    try {
      let outPtr = 0;
      if (isTopLevel) {
        outPtr = this.#outSlotPtr;
      } else {
        outPtr = this.#alloc(16, 4);
        tempAllocs.push([outPtr, 16, 4]);
      }
      let totalIn = 0;
      totalIn += buf2.byteLength;
      totalIn += buf3.byteLength;
      let basePtr = 0;
      if (isTopLevel) {
        basePtr = this.#reserveSlab(totalIn);
      } else if (totalIn > 0) {
        basePtr = this.#alloc(totalIn, 4);
        tempAllocs.push([basePtr, totalIn, 4]);
      }
      let cursor = basePtr;
      const ptr2 = cursor;
      if (buf2.byteLength > 0) { this.#memU8().set(buf2, ptr2); cursor += buf2.byteLength; }
      const ptr3 = cursor;
      if (buf3.byteLength > 0) { this.#memU8().set(buf3, ptr3); cursor += buf3.byteLength; }
      (this.#exports["silk_wb_m_GfxScene_setText"] as Function)(h0Slot, h0Gen, p1, ptr2, buf2.byteLength, ptr3, buf3.byteLength, outPtr);
      const view = this.#memView();
      const tag = view.getUint32(outPtr, true);
      const resPtr = view.getUint32(outPtr + 4, true);
      const resLen = view.getUint32(outPtr + 8, true);
      const resCap = view.getUint32(outPtr + 12, true);
      let payload: Uint8Array = EMPTY_U8;
      if (resCap > 0) {
        try {
          payload = this.#memU8().slice(resPtr, resPtr + resLen);
        } finally {
          if (!this.#poisoned) this.#resultFree(resPtr, resCap);
        }
      }
      if (tag === 1) {
        const msg = payload.byteLength > 0 ? UTF8_DECODER.decode(payload) : "guest defect or out of memory";
        throw new SilkDefectError(msg);
      }
      if (tag !== 0) {
        return { ok: false, tag, payload };
      }
      return { ok: true, value: (() => { const dec = new BinaryReader(payload); const v = decode_TextMeshMetrics(dec); dec.finish(); return v; })() };
    } catch (err) {
      if (err instanceof SilkDefectError) throw err;
      throw this.#markPoisoned(err);
    } finally {
      if (!this.#poisoned) {
        for (let i = tempAllocs.length - 1; i >= 0; i--) {
          const [p, s, a] = tempAllocs[i]!;
          this.#free(p, s, a);
        }
      }
      this.#depth--;
      if (this.#depth === 0 && this.#closing && !this.#disposed) {
        this.#finalizeDispose();
      }
    }
  }

  call_GfxScene_clearText(p0: HandleCell, p1: number): { readonly ok: true; readonly value: void } | { readonly ok: false; readonly tag: number; readonly payload: Uint8Array } {
    this.assertHandle(p0, "GfxScene");
    this.assertAlive();
    const h0Slot = p0.slot;
    const h0Gen = p0.gen;
    const isTopLevel = this.#depth === 0;
    const tempAllocs: [number, number, number][] = [];
    this.#depth++;
    try {
      let outPtr = 0;
      if (isTopLevel) {
        outPtr = this.#outSlotPtr;
      } else {
        outPtr = this.#alloc(16, 4);
        tempAllocs.push([outPtr, 16, 4]);
      }
      (this.#exports["silk_wb_m_GfxScene_clearText"] as Function)(h0Slot, h0Gen, p1, outPtr);
      const view = this.#memView();
      const tag = view.getUint32(outPtr, true);
      const resPtr = view.getUint32(outPtr + 4, true);
      const resLen = view.getUint32(outPtr + 8, true);
      const resCap = view.getUint32(outPtr + 12, true);
      let payload: Uint8Array = EMPTY_U8;
      if (resCap > 0) {
        try {
          payload = this.#memU8().slice(resPtr, resPtr + resLen);
        } finally {
          if (!this.#poisoned) this.#resultFree(resPtr, resCap);
        }
      }
      if (tag === 1) {
        const msg = payload.byteLength > 0 ? UTF8_DECODER.decode(payload) : "guest defect or out of memory";
        throw new SilkDefectError(msg);
      }
      if (tag !== 0) {
        return { ok: false, tag, payload };
      }
      return { ok: true, value: undefined };
    } catch (err) {
      if (err instanceof SilkDefectError) throw err;
      throw this.#markPoisoned(err);
    } finally {
      if (!this.#poisoned) {
        for (let i = tempAllocs.length - 1; i >= 0; i--) {
          const [p, s, a] = tempAllocs[i]!;
          this.#free(p, s, a);
        }
      }
      this.#depth--;
      if (this.#depth === 0 && this.#closing && !this.#disposed) {
        this.#finalizeDispose();
      }
    }
  }

  call_GfxScene_startShaderGraph(p0: HandleCell, p1: Uint8Array): { readonly ok: true; readonly value: number } | { readonly ok: false; readonly tag: number; readonly payload: Uint8Array } {
    this.assertHandle(p0, "GfxScene");
    this.assertAlive();
    const h0Slot = p0.slot;
    const h0Gen = p0.gen;
    const buf1 = p1;
    const isTopLevel = this.#depth === 0;
    const tempAllocs: [number, number, number][] = [];
    this.#depth++;
    try {
      let outPtr = 0;
      if (isTopLevel) {
        outPtr = this.#outSlotPtr;
      } else {
        outPtr = this.#alloc(16, 4);
        tempAllocs.push([outPtr, 16, 4]);
      }
      let ptr1 = 0;
      if (buf1.byteLength > 0) {
        if (buf1.buffer === this.#memory.buffer) {
          ptr1 = buf1.byteOffset;
        } else {
          if (isTopLevel) {
            ptr1 = this.#reserveSlab(buf1.byteLength);
          } else {
            ptr1 = this.#alloc(buf1.byteLength, 4);
            tempAllocs.push([ptr1, buf1.byteLength, 4]);
          }
          this.#memU8().set(buf1, ptr1);
        }
      }
      (this.#exports["silk_wb_m_GfxScene_startShaderGraph"] as Function)(h0Slot, h0Gen, ptr1, buf1.byteLength, outPtr);
      const view = this.#memView();
      const tag = view.getUint32(outPtr, true);
      const resPtr = view.getUint32(outPtr + 4, true);
      const resLen = view.getUint32(outPtr + 8, true);
      const resCap = view.getUint32(outPtr + 12, true);
      let payload: Uint8Array = EMPTY_U8;
      if (resCap > 0) {
        try {
          payload = this.#memU8().slice(resPtr, resPtr + resLen);
        } finally {
          if (!this.#poisoned) this.#resultFree(resPtr, resCap);
        }
      }
      if (tag === 1) {
        const msg = payload.byteLength > 0 ? UTF8_DECODER.decode(payload) : "guest defect or out of memory";
        throw new SilkDefectError(msg);
      }
      if (tag !== 0) {
        return { ok: false, tag, payload };
      }
      return { ok: true, value: (resPtr | 0) };
    } catch (err) {
      if (err instanceof SilkDefectError) throw err;
      throw this.#markPoisoned(err);
    } finally {
      if (!this.#poisoned) {
        for (let i = tempAllocs.length - 1; i >= 0; i--) {
          const [p, s, a] = tempAllocs[i]!;
          this.#free(p, s, a);
        }
      }
      this.#depth--;
      if (this.#depth === 0 && this.#closing && !this.#disposed) {
        this.#finalizeDispose();
      }
    }
  }

  call_GfxScene_pollShaderGraph(p0: HandleCell, p1: number): { readonly ok: true; readonly value: number } | { readonly ok: false; readonly tag: number; readonly payload: Uint8Array } {
    this.assertHandle(p0, "GfxScene");
    this.assertAlive();
    const h0Slot = p0.slot;
    const h0Gen = p0.gen;
    const isTopLevel = this.#depth === 0;
    const tempAllocs: [number, number, number][] = [];
    this.#depth++;
    try {
      let outPtr = 0;
      if (isTopLevel) {
        outPtr = this.#outSlotPtr;
      } else {
        outPtr = this.#alloc(16, 4);
        tempAllocs.push([outPtr, 16, 4]);
      }
      (this.#exports["silk_wb_m_GfxScene_pollShaderGraph"] as Function)(h0Slot, h0Gen, p1, outPtr);
      const view = this.#memView();
      const tag = view.getUint32(outPtr, true);
      const resPtr = view.getUint32(outPtr + 4, true);
      const resLen = view.getUint32(outPtr + 8, true);
      const resCap = view.getUint32(outPtr + 12, true);
      let payload: Uint8Array = EMPTY_U8;
      if (resCap > 0) {
        try {
          payload = this.#memU8().slice(resPtr, resPtr + resLen);
        } finally {
          if (!this.#poisoned) this.#resultFree(resPtr, resCap);
        }
      }
      if (tag === 1) {
        const msg = payload.byteLength > 0 ? UTF8_DECODER.decode(payload) : "guest defect or out of memory";
        throw new SilkDefectError(msg);
      }
      if (tag !== 0) {
        return { ok: false, tag, payload };
      }
      return { ok: true, value: (resPtr | 0) };
    } catch (err) {
      if (err instanceof SilkDefectError) throw err;
      throw this.#markPoisoned(err);
    } finally {
      if (!this.#poisoned) {
        for (let i = tempAllocs.length - 1; i >= 0; i--) {
          const [p, s, a] = tempAllocs[i]!;
          this.#free(p, s, a);
        }
      }
      this.#depth--;
      if (this.#depth === 0 && this.#closing && !this.#disposed) {
        this.#finalizeDispose();
      }
    }
  }

  call_GfxScene_renderPacket(p0: HandleCell, p1: Uint8Array): { readonly ok: true; readonly value: void } | { readonly ok: false; readonly tag: number; readonly payload: Uint8Array } {
    this.assertHandle(p0, "GfxScene");
    this.assertAlive();
    const h0Slot = p0.slot;
    const h0Gen = p0.gen;
    const buf1 = p1;
    const isTopLevel = this.#depth === 0;
    const tempAllocs: [number, number, number][] = [];
    this.#depth++;
    try {
      let outPtr = 0;
      if (isTopLevel) {
        outPtr = this.#outSlotPtr;
      } else {
        outPtr = this.#alloc(16, 4);
        tempAllocs.push([outPtr, 16, 4]);
      }
      let ptr1 = 0;
      if (buf1.byteLength > 0) {
        if (buf1.buffer === this.#memory.buffer) {
          ptr1 = buf1.byteOffset;
        } else {
          if (isTopLevel) {
            ptr1 = this.#reserveSlab(buf1.byteLength);
          } else {
            ptr1 = this.#alloc(buf1.byteLength, 4);
            tempAllocs.push([ptr1, buf1.byteLength, 4]);
          }
          this.#memU8().set(buf1, ptr1);
        }
      }
      (this.#exports["silk_wb_m_GfxScene_renderPacket"] as Function)(h0Slot, h0Gen, ptr1, buf1.byteLength, outPtr);
      const view = this.#memView();
      const tag = view.getUint32(outPtr, true);
      const resPtr = view.getUint32(outPtr + 4, true);
      const resLen = view.getUint32(outPtr + 8, true);
      const resCap = view.getUint32(outPtr + 12, true);
      let payload: Uint8Array = EMPTY_U8;
      if (resCap > 0) {
        try {
          payload = this.#memU8().slice(resPtr, resPtr + resLen);
        } finally {
          if (!this.#poisoned) this.#resultFree(resPtr, resCap);
        }
      }
      if (tag === 1) {
        const msg = payload.byteLength > 0 ? UTF8_DECODER.decode(payload) : "guest defect or out of memory";
        throw new SilkDefectError(msg);
      }
      if (tag !== 0) {
        return { ok: false, tag, payload };
      }
      return { ok: true, value: undefined };
    } catch (err) {
      if (err instanceof SilkDefectError) throw err;
      throw this.#markPoisoned(err);
    } finally {
      if (!this.#poisoned) {
        for (let i = tempAllocs.length - 1; i >= 0; i--) {
          const [p, s, a] = tempAllocs[i]!;
          this.#free(p, s, a);
        }
      }
      this.#depth--;
      if (this.#depth === 0 && this.#closing && !this.#disposed) {
        this.#finalizeDispose();
      }
    }
  }

  call_GfxScene_reserveInstances(p0: HandleCell, p1: number): { readonly ok: true; readonly value: number } | { readonly ok: false; readonly tag: number; readonly payload: Uint8Array } {
    this.assertHandle(p0, "GfxScene");
    this.assertAlive();
    const h0Slot = p0.slot;
    const h0Gen = p0.gen;
    const isTopLevel = this.#depth === 0;
    const tempAllocs: [number, number, number][] = [];
    this.#depth++;
    try {
      let outPtr = 0;
      if (isTopLevel) {
        outPtr = this.#outSlotPtr;
      } else {
        outPtr = this.#alloc(16, 4);
        tempAllocs.push([outPtr, 16, 4]);
      }
      (this.#exports["silk_wb_m_GfxScene_reserveInstances"] as Function)(h0Slot, h0Gen, p1, outPtr);
      const view = this.#memView();
      const tag = view.getUint32(outPtr, true);
      const resPtr = view.getUint32(outPtr + 4, true);
      const resLen = view.getUint32(outPtr + 8, true);
      const resCap = view.getUint32(outPtr + 12, true);
      let payload: Uint8Array = EMPTY_U8;
      if (resCap > 0) {
        try {
          payload = this.#memU8().slice(resPtr, resPtr + resLen);
        } finally {
          if (!this.#poisoned) this.#resultFree(resPtr, resCap);
        }
      }
      if (tag === 1) {
        const msg = payload.byteLength > 0 ? UTF8_DECODER.decode(payload) : "guest defect or out of memory";
        throw new SilkDefectError(msg);
      }
      if (tag !== 0) {
        return { ok: false, tag, payload };
      }
      return { ok: true, value: (resPtr >>> 0) };
    } catch (err) {
      if (err instanceof SilkDefectError) throw err;
      throw this.#markPoisoned(err);
    } finally {
      if (!this.#poisoned) {
        for (let i = tempAllocs.length - 1; i >= 0; i--) {
          const [p, s, a] = tempAllocs[i]!;
          this.#free(p, s, a);
        }
      }
      this.#depth--;
      if (this.#depth === 0 && this.#closing && !this.#disposed) {
        this.#finalizeDispose();
      }
    }
  }

  call_GfxScene_instanceTransforms(p0: HandleCell): { readonly ok: true; readonly value: number } | { readonly ok: false; readonly tag: number; readonly payload: Uint8Array } {
    this.assertHandle(p0, "GfxScene");
    this.assertAlive();
    const h0Slot = p0.slot;
    const h0Gen = p0.gen;
    const isTopLevel = this.#depth === 0;
    const tempAllocs: [number, number, number][] = [];
    this.#depth++;
    try {
      let outPtr = 0;
      if (isTopLevel) {
        outPtr = this.#outSlotPtr;
      } else {
        outPtr = this.#alloc(16, 4);
        tempAllocs.push([outPtr, 16, 4]);
      }
      (this.#exports["silk_wb_m_GfxScene_instanceTransforms"] as Function)(h0Slot, h0Gen, outPtr);
      const view = this.#memView();
      const tag = view.getUint32(outPtr, true);
      const resPtr = view.getUint32(outPtr + 4, true);
      const resLen = view.getUint32(outPtr + 8, true);
      const resCap = view.getUint32(outPtr + 12, true);
      let payload: Uint8Array = EMPTY_U8;
      if (resCap > 0) {
        try {
          payload = this.#memU8().slice(resPtr, resPtr + resLen);
        } finally {
          if (!this.#poisoned) this.#resultFree(resPtr, resCap);
        }
      }
      if (tag === 1) {
        const msg = payload.byteLength > 0 ? UTF8_DECODER.decode(payload) : "guest defect or out of memory";
        throw new SilkDefectError(msg);
      }
      if (tag !== 0) {
        return { ok: false, tag, payload };
      }
      return { ok: true, value: (resPtr >>> 0) };
    } catch (err) {
      if (err instanceof SilkDefectError) throw err;
      throw this.#markPoisoned(err);
    } finally {
      if (!this.#poisoned) {
        for (let i = tempAllocs.length - 1; i >= 0; i--) {
          const [p, s, a] = tempAllocs[i]!;
          this.#free(p, s, a);
        }
      }
      this.#depth--;
      if (this.#depth === 0 && this.#closing && !this.#disposed) {
        this.#finalizeDispose();
      }
    }
  }

  call_GfxScene_composeInstances(p0: HandleCell, p1: number): { readonly ok: true; readonly value: void } | { readonly ok: false; readonly tag: number; readonly payload: Uint8Array } {
    this.assertHandle(p0, "GfxScene");
    this.assertAlive();
    const h0Slot = p0.slot;
    const h0Gen = p0.gen;
    const isTopLevel = this.#depth === 0;
    const tempAllocs: [number, number, number][] = [];
    this.#depth++;
    try {
      let outPtr = 0;
      if (isTopLevel) {
        outPtr = this.#outSlotPtr;
      } else {
        outPtr = this.#alloc(16, 4);
        tempAllocs.push([outPtr, 16, 4]);
      }
      (this.#exports["silk_wb_m_GfxScene_composeInstances"] as Function)(h0Slot, h0Gen, p1, outPtr);
      const view = this.#memView();
      const tag = view.getUint32(outPtr, true);
      const resPtr = view.getUint32(outPtr + 4, true);
      const resLen = view.getUint32(outPtr + 8, true);
      const resCap = view.getUint32(outPtr + 12, true);
      let payload: Uint8Array = EMPTY_U8;
      if (resCap > 0) {
        try {
          payload = this.#memU8().slice(resPtr, resPtr + resLen);
        } finally {
          if (!this.#poisoned) this.#resultFree(resPtr, resCap);
        }
      }
      if (tag === 1) {
        const msg = payload.byteLength > 0 ? UTF8_DECODER.decode(payload) : "guest defect or out of memory";
        throw new SilkDefectError(msg);
      }
      if (tag !== 0) {
        return { ok: false, tag, payload };
      }
      return { ok: true, value: undefined };
    } catch (err) {
      if (err instanceof SilkDefectError) throw err;
      throw this.#markPoisoned(err);
    } finally {
      if (!this.#poisoned) {
        for (let i = tempAllocs.length - 1; i >= 0; i--) {
          const [p, s, a] = tempAllocs[i]!;
          this.#free(p, s, a);
        }
      }
      this.#depth--;
      if (this.#depth === 0 && this.#closing && !this.#disposed) {
        this.#finalizeDispose();
      }
    }
  }

  call_GfxScene_setInstance(p0: HandleCell, p1: number, p2: GeometryKind, p3: number | undefined, p4: boolean, p5: PhysicalMaterial): { readonly ok: true; readonly value: void } | { readonly ok: false; readonly tag: number; readonly payload: Uint8Array } {
    this.assertHandle(p0, "GfxScene");
    this.assertAlive();
    const h0Slot = p0.slot;
    const h0Gen = p0.gen;
    const enc2 = new BinaryWriter();
    encode_GeometryKind(enc2, p2); const buf2 = enc2.finish();
    const enc3 = new BinaryWriter();
    ((opt) => { if (opt === undefined) { enc3.writeU8(0); } else { enc3.writeU8(1); enc3.writeU32(opt); } })(p3); const buf3 = enc3.finish();
    const enc5 = new BinaryWriter();
    encode_PhysicalMaterial(enc5, p5); const buf5 = enc5.finish();
    const isTopLevel = this.#depth === 0;
    const tempAllocs: [number, number, number][] = [];
    this.#depth++;
    try {
      let outPtr = 0;
      if (isTopLevel) {
        outPtr = this.#outSlotPtr;
      } else {
        outPtr = this.#alloc(16, 4);
        tempAllocs.push([outPtr, 16, 4]);
      }
      let totalIn = 0;
      totalIn += buf2.byteLength;
      totalIn += buf3.byteLength;
      totalIn += buf5.byteLength;
      let basePtr = 0;
      if (isTopLevel) {
        basePtr = this.#reserveSlab(totalIn);
      } else if (totalIn > 0) {
        basePtr = this.#alloc(totalIn, 4);
        tempAllocs.push([basePtr, totalIn, 4]);
      }
      let cursor = basePtr;
      const ptr2 = cursor;
      if (buf2.byteLength > 0) { this.#memU8().set(buf2, ptr2); cursor += buf2.byteLength; }
      const ptr3 = cursor;
      if (buf3.byteLength > 0) { this.#memU8().set(buf3, ptr3); cursor += buf3.byteLength; }
      const ptr5 = cursor;
      if (buf5.byteLength > 0) { this.#memU8().set(buf5, ptr5); cursor += buf5.byteLength; }
      (this.#exports["silk_wb_m_GfxScene_setInstance"] as Function)(h0Slot, h0Gen, p1, ptr2, buf2.byteLength, ptr3, buf3.byteLength, (p4 ? 1 : 0), ptr5, buf5.byteLength, outPtr);
      const view = this.#memView();
      const tag = view.getUint32(outPtr, true);
      const resPtr = view.getUint32(outPtr + 4, true);
      const resLen = view.getUint32(outPtr + 8, true);
      const resCap = view.getUint32(outPtr + 12, true);
      let payload: Uint8Array = EMPTY_U8;
      if (resCap > 0) {
        try {
          payload = this.#memU8().slice(resPtr, resPtr + resLen);
        } finally {
          if (!this.#poisoned) this.#resultFree(resPtr, resCap);
        }
      }
      if (tag === 1) {
        const msg = payload.byteLength > 0 ? UTF8_DECODER.decode(payload) : "guest defect or out of memory";
        throw new SilkDefectError(msg);
      }
      if (tag !== 0) {
        return { ok: false, tag, payload };
      }
      return { ok: true, value: undefined };
    } catch (err) {
      if (err instanceof SilkDefectError) throw err;
      throw this.#markPoisoned(err);
    } finally {
      if (!this.#poisoned) {
        for (let i = tempAllocs.length - 1; i >= 0; i--) {
          const [p, s, a] = tempAllocs[i]!;
          this.#free(p, s, a);
        }
      }
      this.#depth--;
      if (this.#depth === 0 && this.#closing && !this.#disposed) {
        this.#finalizeDispose();
      }
    }
  }

  call_GfxScene_renderInstances(p0: HandleCell, p1: Uint8Array, p2: number): { readonly ok: true; readonly value: void } | { readonly ok: false; readonly tag: number; readonly payload: Uint8Array } {
    this.assertHandle(p0, "GfxScene");
    this.assertAlive();
    const h0Slot = p0.slot;
    const h0Gen = p0.gen;
    const buf1 = p1;
    const isTopLevel = this.#depth === 0;
    const tempAllocs: [number, number, number][] = [];
    this.#depth++;
    try {
      let outPtr = 0;
      if (isTopLevel) {
        outPtr = this.#outSlotPtr;
      } else {
        outPtr = this.#alloc(16, 4);
        tempAllocs.push([outPtr, 16, 4]);
      }
      let ptr1 = 0;
      if (buf1.byteLength > 0) {
        if (buf1.buffer === this.#memory.buffer) {
          ptr1 = buf1.byteOffset;
        } else {
          if (isTopLevel) {
            ptr1 = this.#reserveSlab(buf1.byteLength);
          } else {
            ptr1 = this.#alloc(buf1.byteLength, 4);
            tempAllocs.push([ptr1, buf1.byteLength, 4]);
          }
          this.#memU8().set(buf1, ptr1);
        }
      }
      (this.#exports["silk_wb_m_GfxScene_renderInstances"] as Function)(h0Slot, h0Gen, ptr1, buf1.byteLength, p2, outPtr);
      const view = this.#memView();
      const tag = view.getUint32(outPtr, true);
      const resPtr = view.getUint32(outPtr + 4, true);
      const resLen = view.getUint32(outPtr + 8, true);
      const resCap = view.getUint32(outPtr + 12, true);
      let payload: Uint8Array = EMPTY_U8;
      if (resCap > 0) {
        try {
          payload = this.#memU8().slice(resPtr, resPtr + resLen);
        } finally {
          if (!this.#poisoned) this.#resultFree(resPtr, resCap);
        }
      }
      if (tag === 1) {
        const msg = payload.byteLength > 0 ? UTF8_DECODER.decode(payload) : "guest defect or out of memory";
        throw new SilkDefectError(msg);
      }
      if (tag !== 0) {
        return { ok: false, tag, payload };
      }
      return { ok: true, value: undefined };
    } catch (err) {
      if (err instanceof SilkDefectError) throw err;
      throw this.#markPoisoned(err);
    } finally {
      if (!this.#poisoned) {
        for (let i = tempAllocs.length - 1; i >= 0; i--) {
          const [p, s, a] = tempAllocs[i]!;
          this.#free(p, s, a);
        }
      }
      this.#depth--;
      if (this.#depth === 0 && this.#closing && !this.#disposed) {
        this.#finalizeDispose();
      }
    }
  }

  call_GfxScene_renderFrame(p0: HandleCell, p1: TypedSceneFrame): { readonly ok: true; readonly value: void } | { readonly ok: false; readonly tag: number; readonly payload: Uint8Array } {
    this.assertHandle(p0, "GfxScene");
    this.assertAlive();
    const h0Slot = p0.slot;
    const h0Gen = p0.gen;
    const enc1 = this.#depth === 0 ? (this.#wireWriter.reset(), this.#wireWriter) : new BinaryWriter();
    encode_TypedSceneFrame(enc1, p1); const buf1 = enc1.finish();
    const isTopLevel = this.#depth === 0;
    const tempAllocs: [number, number, number][] = [];
    this.#depth++;
    try {
      let outPtr = 0;
      if (isTopLevel) {
        outPtr = this.#outSlotPtr;
      } else {
        outPtr = this.#alloc(16, 4);
        tempAllocs.push([outPtr, 16, 4]);
      }
      let totalIn = 0;
      totalIn += buf1.byteLength;
      let basePtr = 0;
      if (isTopLevel) {
        basePtr = this.#reserveSlab(totalIn);
      } else if (totalIn > 0) {
        basePtr = this.#alloc(totalIn, 4);
        tempAllocs.push([basePtr, totalIn, 4]);
      }
      let cursor = basePtr;
      const ptr1 = cursor;
      if (buf1.byteLength > 0) { this.#memU8().set(buf1, ptr1); cursor += buf1.byteLength; }
      (this.#exports["silk_wb_m_GfxScene_renderFrame"] as Function)(h0Slot, h0Gen, ptr1, buf1.byteLength, outPtr);
      const view = this.#memView();
      const tag = view.getUint32(outPtr, true);
      const resPtr = view.getUint32(outPtr + 4, true);
      const resLen = view.getUint32(outPtr + 8, true);
      const resCap = view.getUint32(outPtr + 12, true);
      let payload: Uint8Array = EMPTY_U8;
      if (resCap > 0) {
        try {
          payload = this.#memU8().slice(resPtr, resPtr + resLen);
        } finally {
          if (!this.#poisoned) this.#resultFree(resPtr, resCap);
        }
      }
      if (tag === 1) {
        const msg = payload.byteLength > 0 ? UTF8_DECODER.decode(payload) : "guest defect or out of memory";
        throw new SilkDefectError(msg);
      }
      if (tag !== 0) {
        return { ok: false, tag, payload };
      }
      return { ok: true, value: undefined };
    } catch (err) {
      if (err instanceof SilkDefectError) throw err;
      throw this.#markPoisoned(err);
    } finally {
      if (!this.#poisoned) {
        for (let i = tempAllocs.length - 1; i >= 0; i--) {
          const [p, s, a] = tempAllocs[i]!;
          this.#free(p, s, a);
        }
      }
      this.#depth--;
      if (this.#depth === 0 && this.#closing && !this.#disposed) {
        this.#finalizeDispose();
      }
    }
  }

  call_GfxScene_registerFont(p0: HandleCell, p1: Uint8Array): { readonly ok: true; readonly value: number } | { readonly ok: false; readonly tag: number; readonly payload: Uint8Array } {
    this.assertHandle(p0, "GfxScene");
    this.assertAlive();
    const h0Slot = p0.slot;
    const h0Gen = p0.gen;
    const buf1 = p1;
    const isTopLevel = this.#depth === 0;
    const tempAllocs: [number, number, number][] = [];
    this.#depth++;
    try {
      let outPtr = 0;
      if (isTopLevel) {
        outPtr = this.#outSlotPtr;
      } else {
        outPtr = this.#alloc(16, 4);
        tempAllocs.push([outPtr, 16, 4]);
      }
      let ptr1 = 0;
      if (buf1.byteLength > 0) {
        if (buf1.buffer === this.#memory.buffer) {
          ptr1 = buf1.byteOffset;
        } else {
          if (isTopLevel) {
            ptr1 = this.#reserveSlab(buf1.byteLength);
          } else {
            ptr1 = this.#alloc(buf1.byteLength, 4);
            tempAllocs.push([ptr1, buf1.byteLength, 4]);
          }
          this.#memU8().set(buf1, ptr1);
        }
      }
      (this.#exports["silk_wb_m_GfxScene_registerFont"] as Function)(h0Slot, h0Gen, ptr1, buf1.byteLength, outPtr);
      const view = this.#memView();
      const tag = view.getUint32(outPtr, true);
      const resPtr = view.getUint32(outPtr + 4, true);
      const resLen = view.getUint32(outPtr + 8, true);
      const resCap = view.getUint32(outPtr + 12, true);
      let payload: Uint8Array = EMPTY_U8;
      if (resCap > 0) {
        try {
          payload = this.#memU8().slice(resPtr, resPtr + resLen);
        } finally {
          if (!this.#poisoned) this.#resultFree(resPtr, resCap);
        }
      }
      if (tag === 1) {
        const msg = payload.byteLength > 0 ? UTF8_DECODER.decode(payload) : "guest defect or out of memory";
        throw new SilkDefectError(msg);
      }
      if (tag !== 0) {
        return { ok: false, tag, payload };
      }
      return { ok: true, value: (resPtr >>> 0) };
    } catch (err) {
      if (err instanceof SilkDefectError) throw err;
      throw this.#markPoisoned(err);
    } finally {
      if (!this.#poisoned) {
        for (let i = tempAllocs.length - 1; i >= 0; i--) {
          const [p, s, a] = tempAllocs[i]!;
          this.#free(p, s, a);
        }
      }
      this.#depth--;
      if (this.#depth === 0 && this.#closing && !this.#disposed) {
        this.#finalizeDispose();
      }
    }
  }

  call_GfxScene_createUiSurface(p0: HandleCell, p1: number, p2: number): { readonly ok: true; readonly value: SurfaceHandle } | { readonly ok: false; readonly tag: number; readonly payload: Uint8Array } {
    this.assertHandle(p0, "GfxScene");
    this.assertAlive();
    const h0Slot = p0.slot;
    const h0Gen = p0.gen;
    const isTopLevel = this.#depth === 0;
    const tempAllocs: [number, number, number][] = [];
    this.#depth++;
    try {
      let outPtr = 0;
      if (isTopLevel) {
        outPtr = this.#outSlotPtr;
      } else {
        outPtr = this.#alloc(16, 4);
        tempAllocs.push([outPtr, 16, 4]);
      }
      (this.#exports["silk_wb_m_GfxScene_createUiSurface"] as Function)(h0Slot, h0Gen, p1, p2, outPtr);
      const view = this.#memView();
      const tag = view.getUint32(outPtr, true);
      const resPtr = view.getUint32(outPtr + 4, true);
      const resLen = view.getUint32(outPtr + 8, true);
      const resCap = view.getUint32(outPtr + 12, true);
      let payload: Uint8Array = EMPTY_U8;
      if (resCap > 0) {
        try {
          payload = this.#memU8().slice(resPtr, resPtr + resLen);
        } finally {
          if (!this.#poisoned) this.#resultFree(resPtr, resCap);
        }
      }
      if (tag === 1) {
        const msg = payload.byteLength > 0 ? UTF8_DECODER.decode(payload) : "guest defect or out of memory";
        throw new SilkDefectError(msg);
      }
      if (tag !== 0) {
        return { ok: false, tag, payload };
      }
      return { ok: true, value: (() => { const dec = new BinaryReader(payload); const v = decode_SurfaceHandle(dec); dec.finish(); return v; })() };
    } catch (err) {
      if (err instanceof SilkDefectError) throw err;
      throw this.#markPoisoned(err);
    } finally {
      if (!this.#poisoned) {
        for (let i = tempAllocs.length - 1; i >= 0; i--) {
          const [p, s, a] = tempAllocs[i]!;
          this.#free(p, s, a);
        }
      }
      this.#depth--;
      if (this.#depth === 0 && this.#closing && !this.#disposed) {
        this.#finalizeDispose();
      }
    }
  }

  call_GfxScene_uiApplyMutations(p0: HandleCell, p1: SurfaceHandle, p2: Uint8Array): { readonly ok: true; readonly value: void } | { readonly ok: false; readonly tag: number; readonly payload: Uint8Array } {
    this.assertHandle(p0, "GfxScene");
    this.assertAlive();
    const h0Slot = p0.slot;
    const h0Gen = p0.gen;
    const enc1 = this.#depth === 0 ? (this.#wireWriter.reset(), this.#wireWriter) : new BinaryWriter();
    encode_SurfaceHandle(enc1, p1); const buf1 = enc1.finish();
    const buf2 = p2;
    const isTopLevel = this.#depth === 0;
    const tempAllocs: [number, number, number][] = [];
    this.#depth++;
    try {
      let outPtr = 0;
      if (isTopLevel) {
        outPtr = this.#outSlotPtr;
      } else {
        outPtr = this.#alloc(16, 4);
        tempAllocs.push([outPtr, 16, 4]);
      }
      const curMemBuf = this.#memory.buffer;
      let anyDirect = false;
      let totalIn = 0;
      let ptr1 = 0;
      totalIn += buf1.byteLength;
      let direct2 = false;
      let ptr2 = 0;
      if (buf2.byteLength > 0 && buf2.buffer === curMemBuf) {
        direct2 = true;
        anyDirect = true;
        ptr2 = buf2.byteOffset;
      } else {
        totalIn += buf2.byteLength;
      }
      let basePtr = 0;
      if (totalIn > 0) {
        if (isTopLevel && !anyDirect) {
          basePtr = this.#reserveSlab(totalIn);
        } else {
          basePtr = this.#alloc(totalIn, 4);
          tempAllocs.push([basePtr, totalIn, 4]);
        }
      }
      let cursor = basePtr;
      if (buf1.byteLength > 0) { ptr1 = cursor; this.#memU8().set(buf1, ptr1); cursor += buf1.byteLength; }
      if (!direct2 && buf2.byteLength > 0) { ptr2 = cursor; this.#memU8().set(buf2, ptr2); cursor += buf2.byteLength; }
      (this.#exports["silk_wb_m_GfxScene_uiApplyMutations"] as Function)(h0Slot, h0Gen, ptr1, buf1.byteLength, ptr2, buf2.byteLength, outPtr);
      const view = this.#memView();
      const tag = view.getUint32(outPtr, true);
      const resPtr = view.getUint32(outPtr + 4, true);
      const resLen = view.getUint32(outPtr + 8, true);
      const resCap = view.getUint32(outPtr + 12, true);
      let payload: Uint8Array = EMPTY_U8;
      if (resCap > 0) {
        try {
          payload = this.#memU8().slice(resPtr, resPtr + resLen);
        } finally {
          if (!this.#poisoned) this.#resultFree(resPtr, resCap);
        }
      }
      if (tag === 1) {
        const msg = payload.byteLength > 0 ? UTF8_DECODER.decode(payload) : "guest defect or out of memory";
        throw new SilkDefectError(msg);
      }
      if (tag !== 0) {
        return { ok: false, tag, payload };
      }
      return { ok: true, value: undefined };
    } catch (err) {
      if (err instanceof SilkDefectError) throw err;
      throw this.#markPoisoned(err);
    } finally {
      if (!this.#poisoned) {
        for (let i = tempAllocs.length - 1; i >= 0; i--) {
          const [p, s, a] = tempAllocs[i]!;
          this.#free(p, s, a);
        }
      }
      this.#depth--;
      if (this.#depth === 0 && this.#closing && !this.#disposed) {
        this.#finalizeDispose();
      }
    }
  }

  call_GfxScene_createSvgSurface(p0: HandleCell, p1: Uint8Array, p2: number, p3: number): { readonly ok: true; readonly value: SurfaceHandle } | { readonly ok: false; readonly tag: number; readonly payload: Uint8Array } {
    this.assertHandle(p0, "GfxScene");
    this.assertAlive();
    const h0Slot = p0.slot;
    const h0Gen = p0.gen;
    const buf1 = p1;
    const isTopLevel = this.#depth === 0;
    const tempAllocs: [number, number, number][] = [];
    this.#depth++;
    try {
      let outPtr = 0;
      if (isTopLevel) {
        outPtr = this.#outSlotPtr;
      } else {
        outPtr = this.#alloc(16, 4);
        tempAllocs.push([outPtr, 16, 4]);
      }
      let ptr1 = 0;
      if (buf1.byteLength > 0) {
        if (buf1.buffer === this.#memory.buffer) {
          ptr1 = buf1.byteOffset;
        } else {
          if (isTopLevel) {
            ptr1 = this.#reserveSlab(buf1.byteLength);
          } else {
            ptr1 = this.#alloc(buf1.byteLength, 4);
            tempAllocs.push([ptr1, buf1.byteLength, 4]);
          }
          this.#memU8().set(buf1, ptr1);
        }
      }
      (this.#exports["silk_wb_m_GfxScene_createSvgSurface"] as Function)(h0Slot, h0Gen, ptr1, buf1.byteLength, p2, p3, outPtr);
      const view = this.#memView();
      const tag = view.getUint32(outPtr, true);
      const resPtr = view.getUint32(outPtr + 4, true);
      const resLen = view.getUint32(outPtr + 8, true);
      const resCap = view.getUint32(outPtr + 12, true);
      let payload: Uint8Array = EMPTY_U8;
      if (resCap > 0) {
        try {
          payload = this.#memU8().slice(resPtr, resPtr + resLen);
        } finally {
          if (!this.#poisoned) this.#resultFree(resPtr, resCap);
        }
      }
      if (tag === 1) {
        const msg = payload.byteLength > 0 ? UTF8_DECODER.decode(payload) : "guest defect or out of memory";
        throw new SilkDefectError(msg);
      }
      if (tag !== 0) {
        return { ok: false, tag, payload };
      }
      return { ok: true, value: (() => { const dec = new BinaryReader(payload); const v = decode_SurfaceHandle(dec); dec.finish(); return v; })() };
    } catch (err) {
      if (err instanceof SilkDefectError) throw err;
      throw this.#markPoisoned(err);
    } finally {
      if (!this.#poisoned) {
        for (let i = tempAllocs.length - 1; i >= 0; i--) {
          const [p, s, a] = tempAllocs[i]!;
          this.#free(p, s, a);
        }
      }
      this.#depth--;
      if (this.#depth === 0 && this.#closing && !this.#disposed) {
        this.#finalizeDispose();
      }
    }
  }

  call_GfxScene_createSvgSurfaceWithMode(p0: HandleCell, p1: Uint8Array, p2: SvgSecurityMode, p3: number, p4: number): { readonly ok: true; readonly value: SurfaceHandle } | { readonly ok: false; readonly tag: number; readonly payload: Uint8Array } {
    this.assertHandle(p0, "GfxScene");
    this.assertAlive();
    const h0Slot = p0.slot;
    const h0Gen = p0.gen;
    const buf1 = p1;
    const enc2 = this.#depth === 0 ? (this.#wireWriter.reset(), this.#wireWriter) : new BinaryWriter();
    encode_SvgSecurityMode(enc2, p2); const buf2 = enc2.finish();
    const isTopLevel = this.#depth === 0;
    const tempAllocs: [number, number, number][] = [];
    this.#depth++;
    try {
      let outPtr = 0;
      if (isTopLevel) {
        outPtr = this.#outSlotPtr;
      } else {
        outPtr = this.#alloc(16, 4);
        tempAllocs.push([outPtr, 16, 4]);
      }
      const curMemBuf = this.#memory.buffer;
      let anyDirect = false;
      let totalIn = 0;
      let direct1 = false;
      let ptr1 = 0;
      if (buf1.byteLength > 0 && buf1.buffer === curMemBuf) {
        direct1 = true;
        anyDirect = true;
        ptr1 = buf1.byteOffset;
      } else {
        totalIn += buf1.byteLength;
      }
      let ptr2 = 0;
      totalIn += buf2.byteLength;
      let basePtr = 0;
      if (totalIn > 0) {
        if (isTopLevel && !anyDirect) {
          basePtr = this.#reserveSlab(totalIn);
        } else {
          basePtr = this.#alloc(totalIn, 4);
          tempAllocs.push([basePtr, totalIn, 4]);
        }
      }
      let cursor = basePtr;
      if (!direct1 && buf1.byteLength > 0) { ptr1 = cursor; this.#memU8().set(buf1, ptr1); cursor += buf1.byteLength; }
      if (buf2.byteLength > 0) { ptr2 = cursor; this.#memU8().set(buf2, ptr2); cursor += buf2.byteLength; }
      (this.#exports["silk_wb_m_GfxScene_createSvgSurfaceWithMode"] as Function)(h0Slot, h0Gen, ptr1, buf1.byteLength, ptr2, buf2.byteLength, p3, p4, outPtr);
      const view = this.#memView();
      const tag = view.getUint32(outPtr, true);
      const resPtr = view.getUint32(outPtr + 4, true);
      const resLen = view.getUint32(outPtr + 8, true);
      const resCap = view.getUint32(outPtr + 12, true);
      let payload: Uint8Array = EMPTY_U8;
      if (resCap > 0) {
        try {
          payload = this.#memU8().slice(resPtr, resPtr + resLen);
        } finally {
          if (!this.#poisoned) this.#resultFree(resPtr, resCap);
        }
      }
      if (tag === 1) {
        const msg = payload.byteLength > 0 ? UTF8_DECODER.decode(payload) : "guest defect or out of memory";
        throw new SilkDefectError(msg);
      }
      if (tag !== 0) {
        return { ok: false, tag, payload };
      }
      return { ok: true, value: (() => { const dec = new BinaryReader(payload); const v = decode_SurfaceHandle(dec); dec.finish(); return v; })() };
    } catch (err) {
      if (err instanceof SilkDefectError) throw err;
      throw this.#markPoisoned(err);
    } finally {
      if (!this.#poisoned) {
        for (let i = tempAllocs.length - 1; i >= 0; i--) {
          const [p, s, a] = tempAllocs[i]!;
          this.#free(p, s, a);
        }
      }
      this.#depth--;
      if (this.#depth === 0 && this.#closing && !this.#disposed) {
        this.#finalizeDispose();
      }
    }
  }

  call_GfxScene_resizeSurface(p0: HandleCell, p1: SurfaceHandle, p2: number, p3: number): { readonly ok: true; readonly value: void } | { readonly ok: false; readonly tag: number; readonly payload: Uint8Array } {
    this.assertHandle(p0, "GfxScene");
    this.assertAlive();
    const h0Slot = p0.slot;
    const h0Gen = p0.gen;
    const enc1 = this.#depth === 0 ? (this.#wireWriter.reset(), this.#wireWriter) : new BinaryWriter();
    encode_SurfaceHandle(enc1, p1); const buf1 = enc1.finish();
    const isTopLevel = this.#depth === 0;
    const tempAllocs: [number, number, number][] = [];
    this.#depth++;
    try {
      let outPtr = 0;
      if (isTopLevel) {
        outPtr = this.#outSlotPtr;
      } else {
        outPtr = this.#alloc(16, 4);
        tempAllocs.push([outPtr, 16, 4]);
      }
      let totalIn = 0;
      totalIn += buf1.byteLength;
      let basePtr = 0;
      if (isTopLevel) {
        basePtr = this.#reserveSlab(totalIn);
      } else if (totalIn > 0) {
        basePtr = this.#alloc(totalIn, 4);
        tempAllocs.push([basePtr, totalIn, 4]);
      }
      let cursor = basePtr;
      const ptr1 = cursor;
      if (buf1.byteLength > 0) { this.#memU8().set(buf1, ptr1); cursor += buf1.byteLength; }
      (this.#exports["silk_wb_m_GfxScene_resizeSurface"] as Function)(h0Slot, h0Gen, ptr1, buf1.byteLength, p2, p3, outPtr);
      const view = this.#memView();
      const tag = view.getUint32(outPtr, true);
      const resPtr = view.getUint32(outPtr + 4, true);
      const resLen = view.getUint32(outPtr + 8, true);
      const resCap = view.getUint32(outPtr + 12, true);
      let payload: Uint8Array = EMPTY_U8;
      if (resCap > 0) {
        try {
          payload = this.#memU8().slice(resPtr, resPtr + resLen);
        } finally {
          if (!this.#poisoned) this.#resultFree(resPtr, resCap);
        }
      }
      if (tag === 1) {
        const msg = payload.byteLength > 0 ? UTF8_DECODER.decode(payload) : "guest defect or out of memory";
        throw new SilkDefectError(msg);
      }
      if (tag !== 0) {
        return { ok: false, tag, payload };
      }
      return { ok: true, value: undefined };
    } catch (err) {
      if (err instanceof SilkDefectError) throw err;
      throw this.#markPoisoned(err);
    } finally {
      if (!this.#poisoned) {
        for (let i = tempAllocs.length - 1; i >= 0; i--) {
          const [p, s, a] = tempAllocs[i]!;
          this.#free(p, s, a);
        }
      }
      this.#depth--;
      if (this.#depth === 0 && this.#closing && !this.#disposed) {
        this.#finalizeDispose();
      }
    }
  }

  call_GfxScene_setSurfaceScale(p0: HandleCell, p1: SurfaceHandle, p2: number): { readonly ok: true; readonly value: void } | { readonly ok: false; readonly tag: number; readonly payload: Uint8Array } {
    this.assertHandle(p0, "GfxScene");
    this.assertAlive();
    const h0Slot = p0.slot;
    const h0Gen = p0.gen;
    const enc1 = this.#depth === 0 ? (this.#wireWriter.reset(), this.#wireWriter) : new BinaryWriter();
    encode_SurfaceHandle(enc1, p1); const buf1 = enc1.finish();
    const isTopLevel = this.#depth === 0;
    const tempAllocs: [number, number, number][] = [];
    this.#depth++;
    try {
      let outPtr = 0;
      if (isTopLevel) {
        outPtr = this.#outSlotPtr;
      } else {
        outPtr = this.#alloc(16, 4);
        tempAllocs.push([outPtr, 16, 4]);
      }
      let totalIn = 0;
      totalIn += buf1.byteLength;
      let basePtr = 0;
      if (isTopLevel) {
        basePtr = this.#reserveSlab(totalIn);
      } else if (totalIn > 0) {
        basePtr = this.#alloc(totalIn, 4);
        tempAllocs.push([basePtr, totalIn, 4]);
      }
      let cursor = basePtr;
      const ptr1 = cursor;
      if (buf1.byteLength > 0) { this.#memU8().set(buf1, ptr1); cursor += buf1.byteLength; }
      (this.#exports["silk_wb_m_GfxScene_setSurfaceScale"] as Function)(h0Slot, h0Gen, ptr1, buf1.byteLength, p2, outPtr);
      const view = this.#memView();
      const tag = view.getUint32(outPtr, true);
      const resPtr = view.getUint32(outPtr + 4, true);
      const resLen = view.getUint32(outPtr + 8, true);
      const resCap = view.getUint32(outPtr + 12, true);
      let payload: Uint8Array = EMPTY_U8;
      if (resCap > 0) {
        try {
          payload = this.#memU8().slice(resPtr, resPtr + resLen);
        } finally {
          if (!this.#poisoned) this.#resultFree(resPtr, resCap);
        }
      }
      if (tag === 1) {
        const msg = payload.byteLength > 0 ? UTF8_DECODER.decode(payload) : "guest defect or out of memory";
        throw new SilkDefectError(msg);
      }
      if (tag !== 0) {
        return { ok: false, tag, payload };
      }
      return { ok: true, value: undefined };
    } catch (err) {
      if (err instanceof SilkDefectError) throw err;
      throw this.#markPoisoned(err);
    } finally {
      if (!this.#poisoned) {
        for (let i = tempAllocs.length - 1; i >= 0; i--) {
          const [p, s, a] = tempAllocs[i]!;
          this.#free(p, s, a);
        }
      }
      this.#depth--;
      if (this.#depth === 0 && this.#closing && !this.#disposed) {
        this.#finalizeDispose();
      }
    }
  }

  call_GfxScene_uiFocusSurface(p0: HandleCell, p1: SurfaceHandle): { readonly ok: true; readonly value: void } | { readonly ok: false; readonly tag: number; readonly payload: Uint8Array } {
    this.assertHandle(p0, "GfxScene");
    this.assertAlive();
    const h0Slot = p0.slot;
    const h0Gen = p0.gen;
    const enc1 = this.#depth === 0 ? (this.#wireWriter.reset(), this.#wireWriter) : new BinaryWriter();
    encode_SurfaceHandle(enc1, p1); const buf1 = enc1.finish();
    const isTopLevel = this.#depth === 0;
    const tempAllocs: [number, number, number][] = [];
    this.#depth++;
    try {
      let outPtr = 0;
      if (isTopLevel) {
        outPtr = this.#outSlotPtr;
      } else {
        outPtr = this.#alloc(16, 4);
        tempAllocs.push([outPtr, 16, 4]);
      }
      let totalIn = 0;
      totalIn += buf1.byteLength;
      let basePtr = 0;
      if (isTopLevel) {
        basePtr = this.#reserveSlab(totalIn);
      } else if (totalIn > 0) {
        basePtr = this.#alloc(totalIn, 4);
        tempAllocs.push([basePtr, totalIn, 4]);
      }
      let cursor = basePtr;
      const ptr1 = cursor;
      if (buf1.byteLength > 0) { this.#memU8().set(buf1, ptr1); cursor += buf1.byteLength; }
      (this.#exports["silk_wb_m_GfxScene_uiFocusSurface"] as Function)(h0Slot, h0Gen, ptr1, buf1.byteLength, outPtr);
      const view = this.#memView();
      const tag = view.getUint32(outPtr, true);
      const resPtr = view.getUint32(outPtr + 4, true);
      const resLen = view.getUint32(outPtr + 8, true);
      const resCap = view.getUint32(outPtr + 12, true);
      let payload: Uint8Array = EMPTY_U8;
      if (resCap > 0) {
        try {
          payload = this.#memU8().slice(resPtr, resPtr + resLen);
        } finally {
          if (!this.#poisoned) this.#resultFree(resPtr, resCap);
        }
      }
      if (tag === 1) {
        const msg = payload.byteLength > 0 ? UTF8_DECODER.decode(payload) : "guest defect or out of memory";
        throw new SilkDefectError(msg);
      }
      if (tag !== 0) {
        return { ok: false, tag, payload };
      }
      return { ok: true, value: undefined };
    } catch (err) {
      if (err instanceof SilkDefectError) throw err;
      throw this.#markPoisoned(err);
    } finally {
      if (!this.#poisoned) {
        for (let i = tempAllocs.length - 1; i >= 0; i--) {
          const [p, s, a] = tempAllocs[i]!;
          this.#free(p, s, a);
        }
      }
      this.#depth--;
      if (this.#depth === 0 && this.#closing && !this.#disposed) {
        this.#finalizeDispose();
      }
    }
  }

  call_GfxScene_uiHitSnapshot(p0: HandleCell, p1: SurfaceHandle, p2: number): { readonly ok: true; readonly value: readonly (UiHitMirrorEntry)[] } | { readonly ok: false; readonly tag: number; readonly payload: Uint8Array } {
    this.assertHandle(p0, "GfxScene");
    this.assertAlive();
    const h0Slot = p0.slot;
    const h0Gen = p0.gen;
    const enc1 = this.#depth === 0 ? (this.#wireWriter.reset(), this.#wireWriter) : new BinaryWriter();
    encode_SurfaceHandle(enc1, p1); const buf1 = enc1.finish();
    const isTopLevel = this.#depth === 0;
    const tempAllocs: [number, number, number][] = [];
    this.#depth++;
    try {
      let outPtr = 0;
      if (isTopLevel) {
        outPtr = this.#outSlotPtr;
      } else {
        outPtr = this.#alloc(16, 4);
        tempAllocs.push([outPtr, 16, 4]);
      }
      let totalIn = 0;
      totalIn += buf1.byteLength;
      let basePtr = 0;
      if (isTopLevel) {
        basePtr = this.#reserveSlab(totalIn);
      } else if (totalIn > 0) {
        basePtr = this.#alloc(totalIn, 4);
        tempAllocs.push([basePtr, totalIn, 4]);
      }
      let cursor = basePtr;
      const ptr1 = cursor;
      if (buf1.byteLength > 0) { this.#memU8().set(buf1, ptr1); cursor += buf1.byteLength; }
      (this.#exports["silk_wb_m_GfxScene_uiHitSnapshot"] as Function)(h0Slot, h0Gen, ptr1, buf1.byteLength, p2, outPtr);
      const view = this.#memView();
      const tag = view.getUint32(outPtr, true);
      const resPtr = view.getUint32(outPtr + 4, true);
      const resLen = view.getUint32(outPtr + 8, true);
      const resCap = view.getUint32(outPtr + 12, true);
      let payload: Uint8Array = EMPTY_U8;
      if (resCap > 0) {
        try {
          payload = this.#memU8().slice(resPtr, resPtr + resLen);
        } finally {
          if (!this.#poisoned) this.#resultFree(resPtr, resCap);
        }
      }
      if (tag === 1) {
        const msg = payload.byteLength > 0 ? UTF8_DECODER.decode(payload) : "guest defect or out of memory";
        throw new SilkDefectError(msg);
      }
      if (tag !== 0) {
        return { ok: false, tag, payload };
      }
      return { ok: true, value: (() => { const dec = new BinaryReader(payload); const v = (() => { const n = dec.readU32(); const out = new Array<UiHitMirrorEntry>(n); for (let i = 0; i < n; i++) out[i] = decode_UiHitMirrorEntry(dec); return out; })(); dec.finish(); return v; })() };
    } catch (err) {
      if (err instanceof SilkDefectError) throw err;
      throw this.#markPoisoned(err);
    } finally {
      if (!this.#poisoned) {
        for (let i = tempAllocs.length - 1; i >= 0; i--) {
          const [p, s, a] = tempAllocs[i]!;
          this.#free(p, s, a);
        }
      }
      this.#depth--;
      if (this.#depth === 0 && this.#closing && !this.#disposed) {
        this.#finalizeDispose();
      }
    }
  }

  call_GfxScene_uiHitTest(p0: HandleCell, p1: SurfaceHandle, p2: number, p3: number, p4: number): { readonly ok: true; readonly value: number } | { readonly ok: false; readonly tag: number; readonly payload: Uint8Array } {
    this.assertHandle(p0, "GfxScene");
    this.assertAlive();
    const h0Slot = p0.slot;
    const h0Gen = p0.gen;
    const enc1 = this.#depth === 0 ? (this.#wireWriter.reset(), this.#wireWriter) : new BinaryWriter();
    encode_SurfaceHandle(enc1, p1); const buf1 = enc1.finish();
    const isTopLevel = this.#depth === 0;
    const tempAllocs: [number, number, number][] = [];
    this.#depth++;
    try {
      let outPtr = 0;
      if (isTopLevel) {
        outPtr = this.#outSlotPtr;
      } else {
        outPtr = this.#alloc(16, 4);
        tempAllocs.push([outPtr, 16, 4]);
      }
      let totalIn = 0;
      totalIn += buf1.byteLength;
      let basePtr = 0;
      if (isTopLevel) {
        basePtr = this.#reserveSlab(totalIn);
      } else if (totalIn > 0) {
        basePtr = this.#alloc(totalIn, 4);
        tempAllocs.push([basePtr, totalIn, 4]);
      }
      let cursor = basePtr;
      const ptr1 = cursor;
      if (buf1.byteLength > 0) { this.#memU8().set(buf1, ptr1); cursor += buf1.byteLength; }
      (this.#exports["silk_wb_m_GfxScene_uiHitTest"] as Function)(h0Slot, h0Gen, ptr1, buf1.byteLength, p2, p3, p4, outPtr);
      const view = this.#memView();
      const tag = view.getUint32(outPtr, true);
      const resPtr = view.getUint32(outPtr + 4, true);
      const resLen = view.getUint32(outPtr + 8, true);
      const resCap = view.getUint32(outPtr + 12, true);
      let payload: Uint8Array = EMPTY_U8;
      if (resCap > 0) {
        try {
          payload = this.#memU8().slice(resPtr, resPtr + resLen);
        } finally {
          if (!this.#poisoned) this.#resultFree(resPtr, resCap);
        }
      }
      if (tag === 1) {
        const msg = payload.byteLength > 0 ? UTF8_DECODER.decode(payload) : "guest defect or out of memory";
        throw new SilkDefectError(msg);
      }
      if (tag !== 0) {
        return { ok: false, tag, payload };
      }
      return { ok: true, value: (resPtr >>> 0) };
    } catch (err) {
      if (err instanceof SilkDefectError) throw err;
      throw this.#markPoisoned(err);
    } finally {
      if (!this.#poisoned) {
        for (let i = tempAllocs.length - 1; i >= 0; i--) {
          const [p, s, a] = tempAllocs[i]!;
          this.#free(p, s, a);
        }
      }
      this.#depth--;
      if (this.#depth === 0 && this.#closing && !this.#disposed) {
        this.#finalizeDispose();
      }
    }
  }

  call_GfxScene_registerSvgAsset(p0: HandleCell, p1: Uint8Array, p2: Uint8Array, p3: Uint8Array): { readonly ok: true; readonly value: void } | { readonly ok: false; readonly tag: number; readonly payload: Uint8Array } {
    this.assertHandle(p0, "GfxScene");
    this.assertAlive();
    const h0Slot = p0.slot;
    const h0Gen = p0.gen;
    const buf1 = p1;
    const buf2 = p2;
    const buf3 = p3;
    const isTopLevel = this.#depth === 0;
    const tempAllocs: [number, number, number][] = [];
    this.#depth++;
    try {
      let outPtr = 0;
      if (isTopLevel) {
        outPtr = this.#outSlotPtr;
      } else {
        outPtr = this.#alloc(16, 4);
        tempAllocs.push([outPtr, 16, 4]);
      }
      const curMemBuf = this.#memory.buffer;
      let anyDirect = false;
      let totalIn = 0;
      let direct1 = false;
      let ptr1 = 0;
      if (buf1.byteLength > 0 && buf1.buffer === curMemBuf) {
        direct1 = true;
        anyDirect = true;
        ptr1 = buf1.byteOffset;
      } else {
        totalIn += buf1.byteLength;
      }
      let direct2 = false;
      let ptr2 = 0;
      if (buf2.byteLength > 0 && buf2.buffer === curMemBuf) {
        direct2 = true;
        anyDirect = true;
        ptr2 = buf2.byteOffset;
      } else {
        totalIn += buf2.byteLength;
      }
      let direct3 = false;
      let ptr3 = 0;
      if (buf3.byteLength > 0 && buf3.buffer === curMemBuf) {
        direct3 = true;
        anyDirect = true;
        ptr3 = buf3.byteOffset;
      } else {
        totalIn += buf3.byteLength;
      }
      let basePtr = 0;
      if (totalIn > 0) {
        if (isTopLevel && !anyDirect) {
          basePtr = this.#reserveSlab(totalIn);
        } else {
          basePtr = this.#alloc(totalIn, 4);
          tempAllocs.push([basePtr, totalIn, 4]);
        }
      }
      let cursor = basePtr;
      if (!direct1 && buf1.byteLength > 0) { ptr1 = cursor; this.#memU8().set(buf1, ptr1); cursor += buf1.byteLength; }
      if (!direct2 && buf2.byteLength > 0) { ptr2 = cursor; this.#memU8().set(buf2, ptr2); cursor += buf2.byteLength; }
      if (!direct3 && buf3.byteLength > 0) { ptr3 = cursor; this.#memU8().set(buf3, ptr3); cursor += buf3.byteLength; }
      (this.#exports["silk_wb_m_GfxScene_registerSvgAsset"] as Function)(h0Slot, h0Gen, ptr1, buf1.byteLength, ptr2, buf2.byteLength, ptr3, buf3.byteLength, outPtr);
      const view = this.#memView();
      const tag = view.getUint32(outPtr, true);
      const resPtr = view.getUint32(outPtr + 4, true);
      const resLen = view.getUint32(outPtr + 8, true);
      const resCap = view.getUint32(outPtr + 12, true);
      let payload: Uint8Array = EMPTY_U8;
      if (resCap > 0) {
        try {
          payload = this.#memU8().slice(resPtr, resPtr + resLen);
        } finally {
          if (!this.#poisoned) this.#resultFree(resPtr, resCap);
        }
      }
      if (tag === 1) {
        const msg = payload.byteLength > 0 ? UTF8_DECODER.decode(payload) : "guest defect or out of memory";
        throw new SilkDefectError(msg);
      }
      if (tag !== 0) {
        return { ok: false, tag, payload };
      }
      return { ok: true, value: undefined };
    } catch (err) {
      if (err instanceof SilkDefectError) throw err;
      throw this.#markPoisoned(err);
    } finally {
      if (!this.#poisoned) {
        for (let i = tempAllocs.length - 1; i >= 0; i--) {
          const [p, s, a] = tempAllocs[i]!;
          this.#free(p, s, a);
        }
      }
      this.#depth--;
      if (this.#depth === 0 && this.#closing && !this.#disposed) {
        this.#finalizeDispose();
      }
    }
  }

  call_GfxScene_removeSvgAsset(p0: HandleCell, p1: Uint8Array): { readonly ok: true; readonly value: void } | { readonly ok: false; readonly tag: number; readonly payload: Uint8Array } {
    this.assertHandle(p0, "GfxScene");
    this.assertAlive();
    const h0Slot = p0.slot;
    const h0Gen = p0.gen;
    const buf1 = p1;
    const isTopLevel = this.#depth === 0;
    const tempAllocs: [number, number, number][] = [];
    this.#depth++;
    try {
      let outPtr = 0;
      if (isTopLevel) {
        outPtr = this.#outSlotPtr;
      } else {
        outPtr = this.#alloc(16, 4);
        tempAllocs.push([outPtr, 16, 4]);
      }
      let ptr1 = 0;
      if (buf1.byteLength > 0) {
        if (buf1.buffer === this.#memory.buffer) {
          ptr1 = buf1.byteOffset;
        } else {
          if (isTopLevel) {
            ptr1 = this.#reserveSlab(buf1.byteLength);
          } else {
            ptr1 = this.#alloc(buf1.byteLength, 4);
            tempAllocs.push([ptr1, buf1.byteLength, 4]);
          }
          this.#memU8().set(buf1, ptr1);
        }
      }
      (this.#exports["silk_wb_m_GfxScene_removeSvgAsset"] as Function)(h0Slot, h0Gen, ptr1, buf1.byteLength, outPtr);
      const view = this.#memView();
      const tag = view.getUint32(outPtr, true);
      const resPtr = view.getUint32(outPtr + 4, true);
      const resLen = view.getUint32(outPtr + 8, true);
      const resCap = view.getUint32(outPtr + 12, true);
      let payload: Uint8Array = EMPTY_U8;
      if (resCap > 0) {
        try {
          payload = this.#memU8().slice(resPtr, resPtr + resLen);
        } finally {
          if (!this.#poisoned) this.#resultFree(resPtr, resCap);
        }
      }
      if (tag === 1) {
        const msg = payload.byteLength > 0 ? UTF8_DECODER.decode(payload) : "guest defect or out of memory";
        throw new SilkDefectError(msg);
      }
      if (tag !== 0) {
        return { ok: false, tag, payload };
      }
      return { ok: true, value: undefined };
    } catch (err) {
      if (err instanceof SilkDefectError) throw err;
      throw this.#markPoisoned(err);
    } finally {
      if (!this.#poisoned) {
        for (let i = tempAllocs.length - 1; i >= 0; i--) {
          const [p, s, a] = tempAllocs[i]!;
          this.#free(p, s, a);
        }
      }
      this.#depth--;
      if (this.#depth === 0 && this.#closing && !this.#disposed) {
        this.#finalizeDispose();
      }
    }
  }

  call_GfxScene_svgHitTest(p0: HandleCell, p1: SurfaceHandle, p2: number, p3: number): { readonly ok: true; readonly value: SvgHitResult } | { readonly ok: false; readonly tag: number; readonly payload: Uint8Array } {
    this.assertHandle(p0, "GfxScene");
    this.assertAlive();
    const h0Slot = p0.slot;
    const h0Gen = p0.gen;
    const enc1 = this.#depth === 0 ? (this.#wireWriter.reset(), this.#wireWriter) : new BinaryWriter();
    encode_SurfaceHandle(enc1, p1); const buf1 = enc1.finish();
    const isTopLevel = this.#depth === 0;
    const tempAllocs: [number, number, number][] = [];
    this.#depth++;
    try {
      let outPtr = 0;
      if (isTopLevel) {
        outPtr = this.#outSlotPtr;
      } else {
        outPtr = this.#alloc(16, 4);
        tempAllocs.push([outPtr, 16, 4]);
      }
      let totalIn = 0;
      totalIn += buf1.byteLength;
      let basePtr = 0;
      if (isTopLevel) {
        basePtr = this.#reserveSlab(totalIn);
      } else if (totalIn > 0) {
        basePtr = this.#alloc(totalIn, 4);
        tempAllocs.push([basePtr, totalIn, 4]);
      }
      let cursor = basePtr;
      const ptr1 = cursor;
      if (buf1.byteLength > 0) { this.#memU8().set(buf1, ptr1); cursor += buf1.byteLength; }
      (this.#exports["silk_wb_m_GfxScene_svgHitTest"] as Function)(h0Slot, h0Gen, ptr1, buf1.byteLength, p2, p3, outPtr);
      const view = this.#memView();
      const tag = view.getUint32(outPtr, true);
      const resPtr = view.getUint32(outPtr + 4, true);
      const resLen = view.getUint32(outPtr + 8, true);
      const resCap = view.getUint32(outPtr + 12, true);
      let payload: Uint8Array = EMPTY_U8;
      if (resCap > 0) {
        try {
          payload = this.#memU8().slice(resPtr, resPtr + resLen);
        } finally {
          if (!this.#poisoned) this.#resultFree(resPtr, resCap);
        }
      }
      if (tag === 1) {
        const msg = payload.byteLength > 0 ? UTF8_DECODER.decode(payload) : "guest defect or out of memory";
        throw new SilkDefectError(msg);
      }
      if (tag !== 0) {
        return { ok: false, tag, payload };
      }
      return { ok: true, value: (() => { const dec = new BinaryReader(payload); const v = decode_SvgHitResult(dec); dec.finish(); return v; })() };
    } catch (err) {
      if (err instanceof SilkDefectError) throw err;
      throw this.#markPoisoned(err);
    } finally {
      if (!this.#poisoned) {
        for (let i = tempAllocs.length - 1; i >= 0; i--) {
          const [p, s, a] = tempAllocs[i]!;
          this.#free(p, s, a);
        }
      }
      this.#depth--;
      if (this.#depth === 0 && this.#closing && !this.#disposed) {
        this.#finalizeDispose();
      }
    }
  }

  call_GfxScene_destroySurface(p0: HandleCell, p1: SurfaceHandle): { readonly ok: true; readonly value: void } | { readonly ok: false; readonly tag: number; readonly payload: Uint8Array } {
    this.assertHandle(p0, "GfxScene");
    this.assertAlive();
    const h0Slot = p0.slot;
    const h0Gen = p0.gen;
    const enc1 = this.#depth === 0 ? (this.#wireWriter.reset(), this.#wireWriter) : new BinaryWriter();
    encode_SurfaceHandle(enc1, p1); const buf1 = enc1.finish();
    const isTopLevel = this.#depth === 0;
    const tempAllocs: [number, number, number][] = [];
    this.#depth++;
    try {
      let outPtr = 0;
      if (isTopLevel) {
        outPtr = this.#outSlotPtr;
      } else {
        outPtr = this.#alloc(16, 4);
        tempAllocs.push([outPtr, 16, 4]);
      }
      let totalIn = 0;
      totalIn += buf1.byteLength;
      let basePtr = 0;
      if (isTopLevel) {
        basePtr = this.#reserveSlab(totalIn);
      } else if (totalIn > 0) {
        basePtr = this.#alloc(totalIn, 4);
        tempAllocs.push([basePtr, totalIn, 4]);
      }
      let cursor = basePtr;
      const ptr1 = cursor;
      if (buf1.byteLength > 0) { this.#memU8().set(buf1, ptr1); cursor += buf1.byteLength; }
      (this.#exports["silk_wb_m_GfxScene_destroySurface"] as Function)(h0Slot, h0Gen, ptr1, buf1.byteLength, outPtr);
      const view = this.#memView();
      const tag = view.getUint32(outPtr, true);
      const resPtr = view.getUint32(outPtr + 4, true);
      const resLen = view.getUint32(outPtr + 8, true);
      const resCap = view.getUint32(outPtr + 12, true);
      let payload: Uint8Array = EMPTY_U8;
      if (resCap > 0) {
        try {
          payload = this.#memU8().slice(resPtr, resPtr + resLen);
        } finally {
          if (!this.#poisoned) this.#resultFree(resPtr, resCap);
        }
      }
      if (tag === 1) {
        const msg = payload.byteLength > 0 ? UTF8_DECODER.decode(payload) : "guest defect or out of memory";
        throw new SilkDefectError(msg);
      }
      if (tag !== 0) {
        return { ok: false, tag, payload };
      }
      return { ok: true, value: undefined };
    } catch (err) {
      if (err instanceof SilkDefectError) throw err;
      throw this.#markPoisoned(err);
    } finally {
      if (!this.#poisoned) {
        for (let i = tempAllocs.length - 1; i >= 0; i--) {
          const [p, s, a] = tempAllocs[i]!;
          this.#free(p, s, a);
        }
      }
      this.#depth--;
      if (this.#depth === 0 && this.#closing && !this.#disposed) {
        this.#finalizeDispose();
      }
    }
  }

  call_GfxScene_setOverlaySurfaces(p0: HandleCell, p1: readonly (SurfaceHandle)[]): { readonly ok: true; readonly value: void } | { readonly ok: false; readonly tag: number; readonly payload: Uint8Array } {
    this.assertHandle(p0, "GfxScene");
    this.assertAlive();
    const h0Slot = p0.slot;
    const h0Gen = p0.gen;
    const enc1 = this.#depth === 0 ? (this.#wireWriter.reset(), this.#wireWriter) : new BinaryWriter();
    ((arr) => { enc1.writeU32(arr.length); for (let i = 0; i < arr.length; i++) { encode_SurfaceHandle(enc1, arr[i]!); } })(p1); const buf1 = enc1.finish();
    const isTopLevel = this.#depth === 0;
    const tempAllocs: [number, number, number][] = [];
    this.#depth++;
    try {
      let outPtr = 0;
      if (isTopLevel) {
        outPtr = this.#outSlotPtr;
      } else {
        outPtr = this.#alloc(16, 4);
        tempAllocs.push([outPtr, 16, 4]);
      }
      let totalIn = 0;
      totalIn += buf1.byteLength;
      let basePtr = 0;
      if (isTopLevel) {
        basePtr = this.#reserveSlab(totalIn);
      } else if (totalIn > 0) {
        basePtr = this.#alloc(totalIn, 4);
        tempAllocs.push([basePtr, totalIn, 4]);
      }
      let cursor = basePtr;
      const ptr1 = cursor;
      if (buf1.byteLength > 0) { this.#memU8().set(buf1, ptr1); cursor += buf1.byteLength; }
      (this.#exports["silk_wb_m_GfxScene_setOverlaySurfaces"] as Function)(h0Slot, h0Gen, ptr1, buf1.byteLength, outPtr);
      const view = this.#memView();
      const tag = view.getUint32(outPtr, true);
      const resPtr = view.getUint32(outPtr + 4, true);
      const resLen = view.getUint32(outPtr + 8, true);
      const resCap = view.getUint32(outPtr + 12, true);
      let payload: Uint8Array = EMPTY_U8;
      if (resCap > 0) {
        try {
          payload = this.#memU8().slice(resPtr, resPtr + resLen);
        } finally {
          if (!this.#poisoned) this.#resultFree(resPtr, resCap);
        }
      }
      if (tag === 1) {
        const msg = payload.byteLength > 0 ? UTF8_DECODER.decode(payload) : "guest defect or out of memory";
        throw new SilkDefectError(msg);
      }
      if (tag !== 0) {
        return { ok: false, tag, payload };
      }
      return { ok: true, value: undefined };
    } catch (err) {
      if (err instanceof SilkDefectError) throw err;
      throw this.#markPoisoned(err);
    } finally {
      if (!this.#poisoned) {
        for (let i = tempAllocs.length - 1; i >= 0; i--) {
          const [p, s, a] = tempAllocs[i]!;
          this.#free(p, s, a);
        }
      }
      this.#depth--;
      if (this.#depth === 0 && this.#closing && !this.#disposed) {
        this.#finalizeDispose();
      }
    }
  }

  call_GfxScene_connectSurfaces(p0: HandleCell, p1: SurfaceHandle, p2: SurfaceHandle): { readonly ok: true; readonly value: void } | { readonly ok: false; readonly tag: number; readonly payload: Uint8Array } {
    this.assertHandle(p0, "GfxScene");
    this.assertAlive();
    const h0Slot = p0.slot;
    const h0Gen = p0.gen;
    const enc1 = new BinaryWriter();
    encode_SurfaceHandle(enc1, p1); const buf1 = enc1.finish();
    const enc2 = new BinaryWriter();
    encode_SurfaceHandle(enc2, p2); const buf2 = enc2.finish();
    const isTopLevel = this.#depth === 0;
    const tempAllocs: [number, number, number][] = [];
    this.#depth++;
    try {
      let outPtr = 0;
      if (isTopLevel) {
        outPtr = this.#outSlotPtr;
      } else {
        outPtr = this.#alloc(16, 4);
        tempAllocs.push([outPtr, 16, 4]);
      }
      let totalIn = 0;
      totalIn += buf1.byteLength;
      totalIn += buf2.byteLength;
      let basePtr = 0;
      if (isTopLevel) {
        basePtr = this.#reserveSlab(totalIn);
      } else if (totalIn > 0) {
        basePtr = this.#alloc(totalIn, 4);
        tempAllocs.push([basePtr, totalIn, 4]);
      }
      let cursor = basePtr;
      const ptr1 = cursor;
      if (buf1.byteLength > 0) { this.#memU8().set(buf1, ptr1); cursor += buf1.byteLength; }
      const ptr2 = cursor;
      if (buf2.byteLength > 0) { this.#memU8().set(buf2, ptr2); cursor += buf2.byteLength; }
      (this.#exports["silk_wb_m_GfxScene_connectSurfaces"] as Function)(h0Slot, h0Gen, ptr1, buf1.byteLength, ptr2, buf2.byteLength, outPtr);
      const view = this.#memView();
      const tag = view.getUint32(outPtr, true);
      const resPtr = view.getUint32(outPtr + 4, true);
      const resLen = view.getUint32(outPtr + 8, true);
      const resCap = view.getUint32(outPtr + 12, true);
      let payload: Uint8Array = EMPTY_U8;
      if (resCap > 0) {
        try {
          payload = this.#memU8().slice(resPtr, resPtr + resLen);
        } finally {
          if (!this.#poisoned) this.#resultFree(resPtr, resCap);
        }
      }
      if (tag === 1) {
        const msg = payload.byteLength > 0 ? UTF8_DECODER.decode(payload) : "guest defect or out of memory";
        throw new SilkDefectError(msg);
      }
      if (tag !== 0) {
        return { ok: false, tag, payload };
      }
      return { ok: true, value: undefined };
    } catch (err) {
      if (err instanceof SilkDefectError) throw err;
      throw this.#markPoisoned(err);
    } finally {
      if (!this.#poisoned) {
        for (let i = tempAllocs.length - 1; i >= 0; i--) {
          const [p, s, a] = tempAllocs[i]!;
          this.#free(p, s, a);
        }
      }
      this.#depth--;
      if (this.#depth === 0 && this.#closing && !this.#disposed) {
        this.#finalizeDispose();
      }
    }
  }

  call_GfxScene_disconnectSurfaces(p0: HandleCell, p1: SurfaceHandle, p2: SurfaceHandle): { readonly ok: true; readonly value: void } | { readonly ok: false; readonly tag: number; readonly payload: Uint8Array } {
    this.assertHandle(p0, "GfxScene");
    this.assertAlive();
    const h0Slot = p0.slot;
    const h0Gen = p0.gen;
    const enc1 = new BinaryWriter();
    encode_SurfaceHandle(enc1, p1); const buf1 = enc1.finish();
    const enc2 = new BinaryWriter();
    encode_SurfaceHandle(enc2, p2); const buf2 = enc2.finish();
    const isTopLevel = this.#depth === 0;
    const tempAllocs: [number, number, number][] = [];
    this.#depth++;
    try {
      let outPtr = 0;
      if (isTopLevel) {
        outPtr = this.#outSlotPtr;
      } else {
        outPtr = this.#alloc(16, 4);
        tempAllocs.push([outPtr, 16, 4]);
      }
      let totalIn = 0;
      totalIn += buf1.byteLength;
      totalIn += buf2.byteLength;
      let basePtr = 0;
      if (isTopLevel) {
        basePtr = this.#reserveSlab(totalIn);
      } else if (totalIn > 0) {
        basePtr = this.#alloc(totalIn, 4);
        tempAllocs.push([basePtr, totalIn, 4]);
      }
      let cursor = basePtr;
      const ptr1 = cursor;
      if (buf1.byteLength > 0) { this.#memU8().set(buf1, ptr1); cursor += buf1.byteLength; }
      const ptr2 = cursor;
      if (buf2.byteLength > 0) { this.#memU8().set(buf2, ptr2); cursor += buf2.byteLength; }
      (this.#exports["silk_wb_m_GfxScene_disconnectSurfaces"] as Function)(h0Slot, h0Gen, ptr1, buf1.byteLength, ptr2, buf2.byteLength, outPtr);
      const view = this.#memView();
      const tag = view.getUint32(outPtr, true);
      const resPtr = view.getUint32(outPtr + 4, true);
      const resLen = view.getUint32(outPtr + 8, true);
      const resCap = view.getUint32(outPtr + 12, true);
      let payload: Uint8Array = EMPTY_U8;
      if (resCap > 0) {
        try {
          payload = this.#memU8().slice(resPtr, resPtr + resLen);
        } finally {
          if (!this.#poisoned) this.#resultFree(resPtr, resCap);
        }
      }
      if (tag === 1) {
        const msg = payload.byteLength > 0 ? UTF8_DECODER.decode(payload) : "guest defect or out of memory";
        throw new SilkDefectError(msg);
      }
      if (tag !== 0) {
        return { ok: false, tag, payload };
      }
      return { ok: true, value: undefined };
    } catch (err) {
      if (err instanceof SilkDefectError) throw err;
      throw this.#markPoisoned(err);
    } finally {
      if (!this.#poisoned) {
        for (let i = tempAllocs.length - 1; i >= 0; i--) {
          const [p, s, a] = tempAllocs[i]!;
          this.#free(p, s, a);
        }
      }
      this.#depth--;
      if (this.#depth === 0 && this.#closing && !this.#disposed) {
        this.#finalizeDispose();
      }
    }
  }

  call_GfxScene_setWorldPlanes(p0: HandleCell, p1: readonly (WorldPlaneConfig)[]): { readonly ok: true; readonly value: void } | { readonly ok: false; readonly tag: number; readonly payload: Uint8Array } {
    this.assertHandle(p0, "GfxScene");
    this.assertAlive();
    const h0Slot = p0.slot;
    const h0Gen = p0.gen;
    const enc1 = this.#depth === 0 ? (this.#wireWriter.reset(), this.#wireWriter) : new BinaryWriter();
    ((arr) => { enc1.writeU32(arr.length); for (let i = 0; i < arr.length; i++) { encode_WorldPlaneConfig(enc1, arr[i]!); } })(p1); const buf1 = enc1.finish();
    const isTopLevel = this.#depth === 0;
    const tempAllocs: [number, number, number][] = [];
    this.#depth++;
    try {
      let outPtr = 0;
      if (isTopLevel) {
        outPtr = this.#outSlotPtr;
      } else {
        outPtr = this.#alloc(16, 4);
        tempAllocs.push([outPtr, 16, 4]);
      }
      let totalIn = 0;
      totalIn += buf1.byteLength;
      let basePtr = 0;
      if (isTopLevel) {
        basePtr = this.#reserveSlab(totalIn);
      } else if (totalIn > 0) {
        basePtr = this.#alloc(totalIn, 4);
        tempAllocs.push([basePtr, totalIn, 4]);
      }
      let cursor = basePtr;
      const ptr1 = cursor;
      if (buf1.byteLength > 0) { this.#memU8().set(buf1, ptr1); cursor += buf1.byteLength; }
      (this.#exports["silk_wb_m_GfxScene_setWorldPlanes"] as Function)(h0Slot, h0Gen, ptr1, buf1.byteLength, outPtr);
      const view = this.#memView();
      const tag = view.getUint32(outPtr, true);
      const resPtr = view.getUint32(outPtr + 4, true);
      const resLen = view.getUint32(outPtr + 8, true);
      const resCap = view.getUint32(outPtr + 12, true);
      let payload: Uint8Array = EMPTY_U8;
      if (resCap > 0) {
        try {
          payload = this.#memU8().slice(resPtr, resPtr + resLen);
        } finally {
          if (!this.#poisoned) this.#resultFree(resPtr, resCap);
        }
      }
      if (tag === 1) {
        const msg = payload.byteLength > 0 ? UTF8_DECODER.decode(payload) : "guest defect or out of memory";
        throw new SilkDefectError(msg);
      }
      if (tag !== 0) {
        return { ok: false, tag, payload };
      }
      return { ok: true, value: undefined };
    } catch (err) {
      if (err instanceof SilkDefectError) throw err;
      throw this.#markPoisoned(err);
    } finally {
      if (!this.#poisoned) {
        for (let i = tempAllocs.length - 1; i >= 0; i--) {
          const [p, s, a] = tempAllocs[i]!;
          this.#free(p, s, a);
        }
      }
      this.#depth--;
      if (this.#depth === 0 && this.#closing && !this.#disposed) {
        this.#finalizeDispose();
      }
    }
  }

  call_GfxScene_raycastWorldPlanes(p0: HandleCell, p1: Vec3, p2: Vec3): { readonly ok: true; readonly value: PlaneRaycastHit } | { readonly ok: false; readonly tag: number; readonly payload: Uint8Array } {
    this.assertHandle(p0, "GfxScene");
    this.assertAlive();
    const h0Slot = p0.slot;
    const h0Gen = p0.gen;
    const enc1 = new BinaryWriter();
    encode_Vec3(enc1, p1); const buf1 = enc1.finish();
    const enc2 = new BinaryWriter();
    encode_Vec3(enc2, p2); const buf2 = enc2.finish();
    const isTopLevel = this.#depth === 0;
    const tempAllocs: [number, number, number][] = [];
    this.#depth++;
    try {
      let outPtr = 0;
      if (isTopLevel) {
        outPtr = this.#outSlotPtr;
      } else {
        outPtr = this.#alloc(16, 4);
        tempAllocs.push([outPtr, 16, 4]);
      }
      let totalIn = 0;
      totalIn += buf1.byteLength;
      totalIn += buf2.byteLength;
      let basePtr = 0;
      if (isTopLevel) {
        basePtr = this.#reserveSlab(totalIn);
      } else if (totalIn > 0) {
        basePtr = this.#alloc(totalIn, 4);
        tempAllocs.push([basePtr, totalIn, 4]);
      }
      let cursor = basePtr;
      const ptr1 = cursor;
      if (buf1.byteLength > 0) { this.#memU8().set(buf1, ptr1); cursor += buf1.byteLength; }
      const ptr2 = cursor;
      if (buf2.byteLength > 0) { this.#memU8().set(buf2, ptr2); cursor += buf2.byteLength; }
      (this.#exports["silk_wb_m_GfxScene_raycastWorldPlanes"] as Function)(h0Slot, h0Gen, ptr1, buf1.byteLength, ptr2, buf2.byteLength, outPtr);
      const view = this.#memView();
      const tag = view.getUint32(outPtr, true);
      const resPtr = view.getUint32(outPtr + 4, true);
      const resLen = view.getUint32(outPtr + 8, true);
      const resCap = view.getUint32(outPtr + 12, true);
      let payload: Uint8Array = EMPTY_U8;
      if (resCap > 0) {
        try {
          payload = this.#memU8().slice(resPtr, resPtr + resLen);
        } finally {
          if (!this.#poisoned) this.#resultFree(resPtr, resCap);
        }
      }
      if (tag === 1) {
        const msg = payload.byteLength > 0 ? UTF8_DECODER.decode(payload) : "guest defect or out of memory";
        throw new SilkDefectError(msg);
      }
      if (tag !== 0) {
        return { ok: false, tag, payload };
      }
      return { ok: true, value: (() => { const dec = new BinaryReader(payload); const v = decode_PlaneRaycastHit(dec); dec.finish(); return v; })() };
    } catch (err) {
      if (err instanceof SilkDefectError) throw err;
      throw this.#markPoisoned(err);
    } finally {
      if (!this.#poisoned) {
        for (let i = tempAllocs.length - 1; i >= 0; i--) {
          const [p, s, a] = tempAllocs[i]!;
          this.#free(p, s, a);
        }
      }
      this.#depth--;
      if (this.#depth === 0 && this.#closing && !this.#disposed) {
        this.#finalizeDispose();
      }
    }
  }

  call_GfxScene_setMode2Root(p0: HandleCell, p1: SurfaceHandle | undefined, p2: number): { readonly ok: true; readonly value: void } | { readonly ok: false; readonly tag: number; readonly payload: Uint8Array } {
    this.assertHandle(p0, "GfxScene");
    this.assertAlive();
    const h0Slot = p0.slot;
    const h0Gen = p0.gen;
    const enc1 = this.#depth === 0 ? (this.#wireWriter.reset(), this.#wireWriter) : new BinaryWriter();
    ((opt) => { if (opt === undefined) { enc1.writeU8(0); } else { enc1.writeU8(1); encode_SurfaceHandle(enc1, opt); } })(p1); const buf1 = enc1.finish();
    const isTopLevel = this.#depth === 0;
    const tempAllocs: [number, number, number][] = [];
    this.#depth++;
    try {
      let outPtr = 0;
      if (isTopLevel) {
        outPtr = this.#outSlotPtr;
      } else {
        outPtr = this.#alloc(16, 4);
        tempAllocs.push([outPtr, 16, 4]);
      }
      let totalIn = 0;
      totalIn += buf1.byteLength;
      let basePtr = 0;
      if (isTopLevel) {
        basePtr = this.#reserveSlab(totalIn);
      } else if (totalIn > 0) {
        basePtr = this.#alloc(totalIn, 4);
        tempAllocs.push([basePtr, totalIn, 4]);
      }
      let cursor = basePtr;
      const ptr1 = cursor;
      if (buf1.byteLength > 0) { this.#memU8().set(buf1, ptr1); cursor += buf1.byteLength; }
      (this.#exports["silk_wb_m_GfxScene_setMode2Root"] as Function)(h0Slot, h0Gen, ptr1, buf1.byteLength, p2, outPtr);
      const view = this.#memView();
      const tag = view.getUint32(outPtr, true);
      const resPtr = view.getUint32(outPtr + 4, true);
      const resLen = view.getUint32(outPtr + 8, true);
      const resCap = view.getUint32(outPtr + 12, true);
      let payload: Uint8Array = EMPTY_U8;
      if (resCap > 0) {
        try {
          payload = this.#memU8().slice(resPtr, resPtr + resLen);
        } finally {
          if (!this.#poisoned) this.#resultFree(resPtr, resCap);
        }
      }
      if (tag === 1) {
        const msg = payload.byteLength > 0 ? UTF8_DECODER.decode(payload) : "guest defect or out of memory";
        throw new SilkDefectError(msg);
      }
      if (tag !== 0) {
        return { ok: false, tag, payload };
      }
      return { ok: true, value: undefined };
    } catch (err) {
      if (err instanceof SilkDefectError) throw err;
      throw this.#markPoisoned(err);
    } finally {
      if (!this.#poisoned) {
        for (let i = tempAllocs.length - 1; i >= 0; i--) {
          const [p, s, a] = tempAllocs[i]!;
          this.#free(p, s, a);
        }
      }
      this.#depth--;
      if (this.#depth === 0 && this.#closing && !this.#disposed) {
        this.#finalizeDispose();
      }
    }
  }

  call_GfxScene_createCustomMesh(p0: HandleCell, p1: Uint8Array, p2: Uint8Array): { readonly ok: true; readonly value: CustomMeshHandle } | { readonly ok: false; readonly tag: number; readonly payload: Uint8Array } {
    this.assertHandle(p0, "GfxScene");
    this.assertAlive();
    const h0Slot = p0.slot;
    const h0Gen = p0.gen;
    const buf1 = p1;
    const buf2 = p2;
    const isTopLevel = this.#depth === 0;
    const tempAllocs: [number, number, number][] = [];
    this.#depth++;
    try {
      let outPtr = 0;
      if (isTopLevel) {
        outPtr = this.#outSlotPtr;
      } else {
        outPtr = this.#alloc(16, 4);
        tempAllocs.push([outPtr, 16, 4]);
      }
      const curMemBuf = this.#memory.buffer;
      let anyDirect = false;
      let totalIn = 0;
      let direct1 = false;
      let ptr1 = 0;
      if (buf1.byteLength > 0 && buf1.buffer === curMemBuf) {
        direct1 = true;
        anyDirect = true;
        ptr1 = buf1.byteOffset;
      } else {
        totalIn += buf1.byteLength;
      }
      let direct2 = false;
      let ptr2 = 0;
      if (buf2.byteLength > 0 && buf2.buffer === curMemBuf) {
        direct2 = true;
        anyDirect = true;
        ptr2 = buf2.byteOffset;
      } else {
        totalIn += buf2.byteLength;
      }
      let basePtr = 0;
      if (totalIn > 0) {
        if (isTopLevel && !anyDirect) {
          basePtr = this.#reserveSlab(totalIn);
        } else {
          basePtr = this.#alloc(totalIn, 4);
          tempAllocs.push([basePtr, totalIn, 4]);
        }
      }
      let cursor = basePtr;
      if (!direct1 && buf1.byteLength > 0) { ptr1 = cursor; this.#memU8().set(buf1, ptr1); cursor += buf1.byteLength; }
      if (!direct2 && buf2.byteLength > 0) { ptr2 = cursor; this.#memU8().set(buf2, ptr2); cursor += buf2.byteLength; }
      (this.#exports["silk_wb_m_GfxScene_createCustomMesh"] as Function)(h0Slot, h0Gen, ptr1, buf1.byteLength, ptr2, buf2.byteLength, outPtr);
      const view = this.#memView();
      const tag = view.getUint32(outPtr, true);
      const resPtr = view.getUint32(outPtr + 4, true);
      const resLen = view.getUint32(outPtr + 8, true);
      const resCap = view.getUint32(outPtr + 12, true);
      let payload: Uint8Array = EMPTY_U8;
      if (resCap > 0) {
        try {
          payload = this.#memU8().slice(resPtr, resPtr + resLen);
        } finally {
          if (!this.#poisoned) this.#resultFree(resPtr, resCap);
        }
      }
      if (tag === 1) {
        const msg = payload.byteLength > 0 ? UTF8_DECODER.decode(payload) : "guest defect or out of memory";
        throw new SilkDefectError(msg);
      }
      if (tag !== 0) {
        return { ok: false, tag, payload };
      }
      return { ok: true, value: (() => { const dec = new BinaryReader(payload); const v = decode_CustomMeshHandle(dec); dec.finish(); return v; })() };
    } catch (err) {
      if (err instanceof SilkDefectError) throw err;
      throw this.#markPoisoned(err);
    } finally {
      if (!this.#poisoned) {
        for (let i = tempAllocs.length - 1; i >= 0; i--) {
          const [p, s, a] = tempAllocs[i]!;
          this.#free(p, s, a);
        }
      }
      this.#depth--;
      if (this.#depth === 0 && this.#closing && !this.#disposed) {
        this.#finalizeDispose();
      }
    }
  }

  call_GfxScene_destroyCustomMesh(p0: HandleCell, p1: CustomMeshHandle): { readonly ok: true; readonly value: void } | { readonly ok: false; readonly tag: number; readonly payload: Uint8Array } {
    this.assertHandle(p0, "GfxScene");
    this.assertAlive();
    const h0Slot = p0.slot;
    const h0Gen = p0.gen;
    const enc1 = this.#depth === 0 ? (this.#wireWriter.reset(), this.#wireWriter) : new BinaryWriter();
    encode_CustomMeshHandle(enc1, p1); const buf1 = enc1.finish();
    const isTopLevel = this.#depth === 0;
    const tempAllocs: [number, number, number][] = [];
    this.#depth++;
    try {
      let outPtr = 0;
      if (isTopLevel) {
        outPtr = this.#outSlotPtr;
      } else {
        outPtr = this.#alloc(16, 4);
        tempAllocs.push([outPtr, 16, 4]);
      }
      let totalIn = 0;
      totalIn += buf1.byteLength;
      let basePtr = 0;
      if (isTopLevel) {
        basePtr = this.#reserveSlab(totalIn);
      } else if (totalIn > 0) {
        basePtr = this.#alloc(totalIn, 4);
        tempAllocs.push([basePtr, totalIn, 4]);
      }
      let cursor = basePtr;
      const ptr1 = cursor;
      if (buf1.byteLength > 0) { this.#memU8().set(buf1, ptr1); cursor += buf1.byteLength; }
      (this.#exports["silk_wb_m_GfxScene_destroyCustomMesh"] as Function)(h0Slot, h0Gen, ptr1, buf1.byteLength, outPtr);
      const view = this.#memView();
      const tag = view.getUint32(outPtr, true);
      const resPtr = view.getUint32(outPtr + 4, true);
      const resLen = view.getUint32(outPtr + 8, true);
      const resCap = view.getUint32(outPtr + 12, true);
      let payload: Uint8Array = EMPTY_U8;
      if (resCap > 0) {
        try {
          payload = this.#memU8().slice(resPtr, resPtr + resLen);
        } finally {
          if (!this.#poisoned) this.#resultFree(resPtr, resCap);
        }
      }
      if (tag === 1) {
        const msg = payload.byteLength > 0 ? UTF8_DECODER.decode(payload) : "guest defect or out of memory";
        throw new SilkDefectError(msg);
      }
      if (tag !== 0) {
        return { ok: false, tag, payload };
      }
      return { ok: true, value: undefined };
    } catch (err) {
      if (err instanceof SilkDefectError) throw err;
      throw this.#markPoisoned(err);
    } finally {
      if (!this.#poisoned) {
        for (let i = tempAllocs.length - 1; i >= 0; i--) {
          const [p, s, a] = tempAllocs[i]!;
          this.#free(p, s, a);
        }
      }
      this.#depth--;
      if (this.#depth === 0 && this.#closing && !this.#disposed) {
        this.#finalizeDispose();
      }
    }
  }

  call_GfxScene_setSparseDraws(p0: HandleCell, p1: readonly (SparseMeshDraw)[]): { readonly ok: true; readonly value: void } | { readonly ok: false; readonly tag: number; readonly payload: Uint8Array } {
    this.assertHandle(p0, "GfxScene");
    this.assertAlive();
    const h0Slot = p0.slot;
    const h0Gen = p0.gen;
    const enc1 = this.#depth === 0 ? (this.#wireWriter.reset(), this.#wireWriter) : new BinaryWriter();
    ((arr) => { enc1.writeU32(arr.length); for (let i = 0; i < arr.length; i++) { encode_SparseMeshDraw(enc1, arr[i]!); } })(p1); const buf1 = enc1.finish();
    const isTopLevel = this.#depth === 0;
    const tempAllocs: [number, number, number][] = [];
    this.#depth++;
    try {
      let outPtr = 0;
      if (isTopLevel) {
        outPtr = this.#outSlotPtr;
      } else {
        outPtr = this.#alloc(16, 4);
        tempAllocs.push([outPtr, 16, 4]);
      }
      let totalIn = 0;
      totalIn += buf1.byteLength;
      let basePtr = 0;
      if (isTopLevel) {
        basePtr = this.#reserveSlab(totalIn);
      } else if (totalIn > 0) {
        basePtr = this.#alloc(totalIn, 4);
        tempAllocs.push([basePtr, totalIn, 4]);
      }
      let cursor = basePtr;
      const ptr1 = cursor;
      if (buf1.byteLength > 0) { this.#memU8().set(buf1, ptr1); cursor += buf1.byteLength; }
      (this.#exports["silk_wb_m_GfxScene_setSparseDraws"] as Function)(h0Slot, h0Gen, ptr1, buf1.byteLength, outPtr);
      const view = this.#memView();
      const tag = view.getUint32(outPtr, true);
      const resPtr = view.getUint32(outPtr + 4, true);
      const resLen = view.getUint32(outPtr + 8, true);
      const resCap = view.getUint32(outPtr + 12, true);
      let payload: Uint8Array = EMPTY_U8;
      if (resCap > 0) {
        try {
          payload = this.#memU8().slice(resPtr, resPtr + resLen);
        } finally {
          if (!this.#poisoned) this.#resultFree(resPtr, resCap);
        }
      }
      if (tag === 1) {
        const msg = payload.byteLength > 0 ? UTF8_DECODER.decode(payload) : "guest defect or out of memory";
        throw new SilkDefectError(msg);
      }
      if (tag !== 0) {
        return { ok: false, tag, payload };
      }
      return { ok: true, value: undefined };
    } catch (err) {
      if (err instanceof SilkDefectError) throw err;
      throw this.#markPoisoned(err);
    } finally {
      if (!this.#poisoned) {
        for (let i = tempAllocs.length - 1; i >= 0; i--) {
          const [p, s, a] = tempAllocs[i]!;
          this.#free(p, s, a);
        }
      }
      this.#depth--;
      if (this.#depth === 0 && this.#closing && !this.#disposed) {
        this.#finalizeDispose();
      }
    }
  }

  call_GfxScene_extrudeShapedText(p0: HandleCell, p1: string, p2: ShapedTextExtrudeOptions): { readonly ok: true; readonly value: ShapedTextMeshResult } | { readonly ok: false; readonly tag: number; readonly payload: Uint8Array } {
    this.assertHandle(p0, "GfxScene");
    this.assertAlive();
    const h0Slot = p0.slot;
    const h0Gen = p0.gen;
    const buf1 = UTF8_ENCODER.encode(p1);
    const enc2 = this.#depth === 0 ? (this.#wireWriter.reset(), this.#wireWriter) : new BinaryWriter();
    encode_ShapedTextExtrudeOptions(enc2, p2); const buf2 = enc2.finish();
    const isTopLevel = this.#depth === 0;
    const tempAllocs: [number, number, number][] = [];
    this.#depth++;
    try {
      let outPtr = 0;
      if (isTopLevel) {
        outPtr = this.#outSlotPtr;
      } else {
        outPtr = this.#alloc(16, 4);
        tempAllocs.push([outPtr, 16, 4]);
      }
      let totalIn = 0;
      totalIn += buf1.byteLength;
      totalIn += buf2.byteLength;
      let basePtr = 0;
      if (isTopLevel) {
        basePtr = this.#reserveSlab(totalIn);
      } else if (totalIn > 0) {
        basePtr = this.#alloc(totalIn, 4);
        tempAllocs.push([basePtr, totalIn, 4]);
      }
      let cursor = basePtr;
      const ptr1 = cursor;
      if (buf1.byteLength > 0) { this.#memU8().set(buf1, ptr1); cursor += buf1.byteLength; }
      const ptr2 = cursor;
      if (buf2.byteLength > 0) { this.#memU8().set(buf2, ptr2); cursor += buf2.byteLength; }
      (this.#exports["silk_wb_m_GfxScene_extrudeShapedText"] as Function)(h0Slot, h0Gen, ptr1, buf1.byteLength, ptr2, buf2.byteLength, outPtr);
      const view = this.#memView();
      const tag = view.getUint32(outPtr, true);
      const resPtr = view.getUint32(outPtr + 4, true);
      const resLen = view.getUint32(outPtr + 8, true);
      const resCap = view.getUint32(outPtr + 12, true);
      let payload: Uint8Array = EMPTY_U8;
      if (resCap > 0) {
        try {
          payload = this.#memU8().slice(resPtr, resPtr + resLen);
        } finally {
          if (!this.#poisoned) this.#resultFree(resPtr, resCap);
        }
      }
      if (tag === 1) {
        const msg = payload.byteLength > 0 ? UTF8_DECODER.decode(payload) : "guest defect or out of memory";
        throw new SilkDefectError(msg);
      }
      if (tag !== 0) {
        return { ok: false, tag, payload };
      }
      return { ok: true, value: (() => { const dec = new BinaryReader(payload); const v = decode_ShapedTextMeshResult(dec); dec.finish(); return v; })() };
    } catch (err) {
      if (err instanceof SilkDefectError) throw err;
      throw this.#markPoisoned(err);
    } finally {
      if (!this.#poisoned) {
        for (let i = tempAllocs.length - 1; i >= 0; i--) {
          const [p, s, a] = tempAllocs[i]!;
          this.#free(p, s, a);
        }
      }
      this.#depth--;
      if (this.#depth === 0 && this.#closing && !this.#disposed) {
        this.#finalizeDispose();
      }
    }
  }

  call_GfxScene_extrudeUiSurface(p0: HandleCell, p1: SurfaceHandle, p2: UiSurfaceExtrudeOptions): { readonly ok: true; readonly value: ShapedTextMeshResult } | { readonly ok: false; readonly tag: number; readonly payload: Uint8Array } {
    this.assertHandle(p0, "GfxScene");
    this.assertAlive();
    const h0Slot = p0.slot;
    const h0Gen = p0.gen;
    const enc1 = new BinaryWriter();
    encode_SurfaceHandle(enc1, p1); const buf1 = enc1.finish();
    const enc2 = new BinaryWriter();
    encode_UiSurfaceExtrudeOptions(enc2, p2); const buf2 = enc2.finish();
    const isTopLevel = this.#depth === 0;
    const tempAllocs: [number, number, number][] = [];
    this.#depth++;
    try {
      let outPtr = 0;
      if (isTopLevel) {
        outPtr = this.#outSlotPtr;
      } else {
        outPtr = this.#alloc(16, 4);
        tempAllocs.push([outPtr, 16, 4]);
      }
      let totalIn = 0;
      totalIn += buf1.byteLength;
      totalIn += buf2.byteLength;
      let basePtr = 0;
      if (isTopLevel) {
        basePtr = this.#reserveSlab(totalIn);
      } else if (totalIn > 0) {
        basePtr = this.#alloc(totalIn, 4);
        tempAllocs.push([basePtr, totalIn, 4]);
      }
      let cursor = basePtr;
      const ptr1 = cursor;
      if (buf1.byteLength > 0) { this.#memU8().set(buf1, ptr1); cursor += buf1.byteLength; }
      const ptr2 = cursor;
      if (buf2.byteLength > 0) { this.#memU8().set(buf2, ptr2); cursor += buf2.byteLength; }
      (this.#exports["silk_wb_m_GfxScene_extrudeUiSurface"] as Function)(h0Slot, h0Gen, ptr1, buf1.byteLength, ptr2, buf2.byteLength, outPtr);
      const view = this.#memView();
      const tag = view.getUint32(outPtr, true);
      const resPtr = view.getUint32(outPtr + 4, true);
      const resLen = view.getUint32(outPtr + 8, true);
      const resCap = view.getUint32(outPtr + 12, true);
      let payload: Uint8Array = EMPTY_U8;
      if (resCap > 0) {
        try {
          payload = this.#memU8().slice(resPtr, resPtr + resLen);
        } finally {
          if (!this.#poisoned) this.#resultFree(resPtr, resCap);
        }
      }
      if (tag === 1) {
        const msg = payload.byteLength > 0 ? UTF8_DECODER.decode(payload) : "guest defect or out of memory";
        throw new SilkDefectError(msg);
      }
      if (tag !== 0) {
        return { ok: false, tag, payload };
      }
      return { ok: true, value: (() => { const dec = new BinaryReader(payload); const v = decode_ShapedTextMeshResult(dec); dec.finish(); return v; })() };
    } catch (err) {
      if (err instanceof SilkDefectError) throw err;
      throw this.#markPoisoned(err);
    } finally {
      if (!this.#poisoned) {
        for (let i = tempAllocs.length - 1; i >= 0; i--) {
          const [p, s, a] = tempAllocs[i]!;
          this.#free(p, s, a);
        }
      }
      this.#depth--;
      if (this.#depth === 0 && this.#closing && !this.#disposed) {
        this.#finalizeDispose();
      }
    }
  }

  call_GfxScene_extrudeSvg(p0: HandleCell, p1: Uint8Array, p2: SvgExtrudeOptions): { readonly ok: true; readonly value: SvgExtrudeMeshResult } | { readonly ok: false; readonly tag: number; readonly payload: Uint8Array } {
    this.assertHandle(p0, "GfxScene");
    this.assertAlive();
    const h0Slot = p0.slot;
    const h0Gen = p0.gen;
    const buf1 = p1;
    const enc2 = this.#depth === 0 ? (this.#wireWriter.reset(), this.#wireWriter) : new BinaryWriter();
    encode_SvgExtrudeOptions(enc2, p2); const buf2 = enc2.finish();
    const isTopLevel = this.#depth === 0;
    const tempAllocs: [number, number, number][] = [];
    this.#depth++;
    try {
      let outPtr = 0;
      if (isTopLevel) {
        outPtr = this.#outSlotPtr;
      } else {
        outPtr = this.#alloc(16, 4);
        tempAllocs.push([outPtr, 16, 4]);
      }
      const curMemBuf = this.#memory.buffer;
      let anyDirect = false;
      let totalIn = 0;
      let direct1 = false;
      let ptr1 = 0;
      if (buf1.byteLength > 0 && buf1.buffer === curMemBuf) {
        direct1 = true;
        anyDirect = true;
        ptr1 = buf1.byteOffset;
      } else {
        totalIn += buf1.byteLength;
      }
      let ptr2 = 0;
      totalIn += buf2.byteLength;
      let basePtr = 0;
      if (totalIn > 0) {
        if (isTopLevel && !anyDirect) {
          basePtr = this.#reserveSlab(totalIn);
        } else {
          basePtr = this.#alloc(totalIn, 4);
          tempAllocs.push([basePtr, totalIn, 4]);
        }
      }
      let cursor = basePtr;
      if (!direct1 && buf1.byteLength > 0) { ptr1 = cursor; this.#memU8().set(buf1, ptr1); cursor += buf1.byteLength; }
      if (buf2.byteLength > 0) { ptr2 = cursor; this.#memU8().set(buf2, ptr2); cursor += buf2.byteLength; }
      (this.#exports["silk_wb_m_GfxScene_extrudeSvg"] as Function)(h0Slot, h0Gen, ptr1, buf1.byteLength, ptr2, buf2.byteLength, outPtr);
      const view = this.#memView();
      const tag = view.getUint32(outPtr, true);
      const resPtr = view.getUint32(outPtr + 4, true);
      const resLen = view.getUint32(outPtr + 8, true);
      const resCap = view.getUint32(outPtr + 12, true);
      let payload: Uint8Array = EMPTY_U8;
      if (resCap > 0) {
        try {
          payload = this.#memU8().slice(resPtr, resPtr + resLen);
        } finally {
          if (!this.#poisoned) this.#resultFree(resPtr, resCap);
        }
      }
      if (tag === 1) {
        const msg = payload.byteLength > 0 ? UTF8_DECODER.decode(payload) : "guest defect or out of memory";
        throw new SilkDefectError(msg);
      }
      if (tag !== 0) {
        return { ok: false, tag, payload };
      }
      return { ok: true, value: (() => { const dec = new BinaryReader(payload); const v = decode_SvgExtrudeMeshResult(dec); dec.finish(); return v; })() };
    } catch (err) {
      if (err instanceof SilkDefectError) throw err;
      throw this.#markPoisoned(err);
    } finally {
      if (!this.#poisoned) {
        for (let i = tempAllocs.length - 1; i >= 0; i--) {
          const [p, s, a] = tempAllocs[i]!;
          this.#free(p, s, a);
        }
      }
      this.#depth--;
      if (this.#depth === 0 && this.#closing && !this.#disposed) {
        this.#finalizeDispose();
      }
    }
  }
}
