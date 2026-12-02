
// Auto-generated TypeScript WASM bindings (silk.wasm.bindgen).
// Do not edit by hand.

import { ABI_HASH, BinaryReader, DisposedHandleError, ForeignHandleError, SilkAbiMismatchError, SilkCancelledError, SilkDefectError, SilkDisposedInstanceError, SilkTrapError, SilkWasmError, WasmRuntime, decode_DeviceLost, decode_FontExtrudeFailed, decode_FontInvalid, decode_FontNotLoaded, decode_InvalidScenePacket, decode_InvalidSurfaceHandle, decode_InvalidSvg, decode_InvalidUiWire, decode_ShaderCompileFailed, decode_SurfaceCycle, decode_UiMutationFailed, decode_UnsupportedProfile, decode_UnsupportedSvgExtrusionFeature } from "./_core.ts";
import type { CanonicalCamera, CustomMeshHandle, DeviceLost, FontAxisSetting, FontExtrudeFailed, FontInvalid, FontNotLoaded, GeometryKind, HandleCell, InstantiateOptions, InvalidScenePacket, InvalidSurfaceHandle, InvalidSvg, InvalidUiWire, MeshDraw, Mood, PhysicalMaterial, PlaneRaycastHit, PointLight, PostFxConfig, PrismOrbConfig, Rgba, ShaderCompileFailed, ShapedTextExtrudeOptions, ShapedTextMeshResult, SparseMeshDraw, SunLight, SurfaceCycle, SurfaceHandle, SvgExtrudeMeshResult, SvgExtrudeOptions, SvgHitResult, SvgSecurityMode, TextExtrudeOptions, TextMeshMetrics, TypedSceneFrame, UiHitMirrorEntry, UiMutationFailed, UiSurfaceExtrudeOptions, UnsupportedProfile, UnsupportedSvgExtrusionFeature, Vec3, WasmSource, WorldPlaneConfig } from "./_core.ts";

export {
  ABI_HASH,
  DisposedHandleError,
  ForeignHandleError,
  SilkAbiMismatchError,
  SilkCancelledError,
  SilkDefectError,
  SilkDisposedInstanceError,
  SilkTrapError,
  SilkWasmError,
};
export type { InstantiateOptions, WasmSource, Vec3, CanonicalCamera, CustomMeshHandle, DeviceLost, FontAxisSetting, FontExtrudeFailed, FontInvalid, FontNotLoaded, GeometryKind, InvalidScenePacket, InvalidSurfaceHandle, InvalidSvg, InvalidUiWire, Rgba, PhysicalMaterial, MeshDraw, Mood, SurfaceHandle, PlaneRaycastHit, PointLight, PostFxConfig, PrismOrbConfig, ShaderCompileFailed, ShapedTextExtrudeOptions, ShapedTextMeshResult, SparseMeshDraw, SunLight, SurfaceCycle, SvgExtrudeMeshResult, SvgSecurityMode, SvgExtrudeOptions, SvgHitResult, TextExtrudeOptions, TextMeshMetrics, TypedSceneFrame, UiHitMirrorEntry, UiMutationFailed, UiSurfaceExtrudeOptions, UnsupportedProfile, UnsupportedSvgExtrusionFeature, WorldPlaneConfig };

export class InvalidScenePacketError extends SilkWasmError {
  readonly _tag = "InvalidScenePacket" as const;
  readonly data: InvalidScenePacket;
  constructor(data: InvalidScenePacket) { super("InvalidScenePacket"); this.data = data; }
}

export class OutOfMemoryErrorError extends SilkWasmError {
  readonly _tag = "OutOfMemoryError" as const;
  constructor() { super("OutOfMemoryError"); }
}

export class DeviceLostError extends SilkWasmError {
  readonly _tag = "DeviceLost" as const;
  readonly data: DeviceLost;
  constructor(data: DeviceLost) { super("DeviceLost"); this.data = data; }
}

export class FontNotLoadedError extends SilkWasmError {
  readonly _tag = "FontNotLoaded" as const;
  readonly data: FontNotLoaded;
  constructor(data: FontNotLoaded) { super("FontNotLoaded"); this.data = data; }
}

export class FontInvalidError extends SilkWasmError {
  readonly _tag = "FontInvalid" as const;
  readonly data: FontInvalid;
  constructor(data: FontInvalid) { super("FontInvalid"); this.data = data; }
}

export class FontExtrudeFailedError extends SilkWasmError {
  readonly _tag = "FontExtrudeFailed" as const;
  readonly data: FontExtrudeFailed;
  constructor(data: FontExtrudeFailed) { super("FontExtrudeFailed"); this.data = data; }
}

export class ShaderCompileFailedError extends SilkWasmError {
  readonly _tag = "ShaderCompileFailed" as const;
  readonly data: ShaderCompileFailed;
  constructor(data: ShaderCompileFailed) { super("ShaderCompileFailed"); this.data = data; }
}

export class UnsupportedProfileError extends SilkWasmError {
  readonly _tag = "UnsupportedProfile" as const;
  readonly data: UnsupportedProfile;
  constructor(data: UnsupportedProfile) { super("UnsupportedProfile"); this.data = data; }
}

export class InvalidUiWireError extends SilkWasmError {
  readonly _tag = "InvalidUiWire" as const;
  readonly data: InvalidUiWire;
  constructor(data: InvalidUiWire) { super("InvalidUiWire"); this.data = data; }
}

export class UiMutationFailedError extends SilkWasmError {
  readonly _tag = "UiMutationFailed" as const;
  readonly data: UiMutationFailed;
  constructor(data: UiMutationFailed) { super("UiMutationFailed"); this.data = data; }
}

export class InvalidSurfaceHandleError extends SilkWasmError {
  readonly _tag = "InvalidSurfaceHandle" as const;
  readonly data: InvalidSurfaceHandle;
  constructor(data: InvalidSurfaceHandle) { super("InvalidSurfaceHandle"); this.data = data; }
}

export class InvalidSvgError extends SilkWasmError {
  readonly _tag = "InvalidSvg" as const;
  readonly data: InvalidSvg;
  constructor(data: InvalidSvg) { super("InvalidSvg"); this.data = data; }
}

export class SurfaceCycleError extends SilkWasmError {
  readonly _tag = "SurfaceCycle" as const;
  readonly data: SurfaceCycle;
  constructor(data: SurfaceCycle) { super("SurfaceCycle"); this.data = data; }
}

export class UnsupportedSvgExtrusionFeatureError extends SilkWasmError {
  readonly _tag = "UnsupportedSvgExtrusionFeature" as const;
  readonly data: UnsupportedSvgExtrusionFeature;
  constructor(data: UnsupportedSvgExtrusionFeature) { super("UnsupportedSvgExtrusionFeature"); this.data = data; }
}

export class GfxScene {
  readonly #cell: HandleCell;
  private constructor(cell: HandleCell) { this.#cell = cell; }
  /** @internal */
  get _cell(): HandleCell { return this.#cell; }
  /** @internal */
  static _fromRaw(rt: WasmRuntime, slot: number, gen: number): GfxScene {
    return new GfxScene({ rt, typeName: "GfxScene", slot, gen });
  }
  dispose(): void {
    this.#cell.rt.dropHandle("silk_wb_drop_GfxScene", this.#cell);
  }
  [Symbol.dispose](): void {
    this.dispose();
  }
  engineId(): bigint {
    return this.#cell.rt.call_GfxScene_engineId(this.#cell);
  }
  poll(): number {
    const res = this.#cell.rt.call_GfxScene_poll(this.#cell);
    if (!res.ok) {
      let err: unknown;
      switch (res.tag) {
        case 2: err = (() => { const r = new BinaryReader(res.payload); const v = decode_DeviceLost(r); r.finish(); return new DeviceLostError(v); })(); break;
        case 3: err = (() => { const r = new BinaryReader(res.payload); const v = decode_InvalidScenePacket(r); r.finish(); return new InvalidScenePacketError(v); })(); break;
        case 4: err = new OutOfMemoryErrorError(); break;
        default: throw new SilkDefectError("unknown error tag: " + String(res.tag));
      }
      throw err;
    }
    return res.value;
  }
  resize(width: number, height: number): void {
    const res = this.#cell.rt.call_GfxScene_resize(this.#cell, width, height);
    if (!res.ok) {
      let err: unknown;
      switch (res.tag) {
        case 2: err = (() => { const r = new BinaryReader(res.payload); const v = decode_DeviceLost(r); r.finish(); return new DeviceLostError(v); })(); break;
        case 3: err = (() => { const r = new BinaryReader(res.payload); const v = decode_InvalidScenePacket(r); r.finish(); return new InvalidScenePacketError(v); })(); break;
        case 4: err = new OutOfMemoryErrorError(); break;
        default: throw new SilkDefectError("unknown error tag: " + String(res.tag));
      }
      throw err;
    }
    return res.value;
  }
  loadFont(bytes: Uint8Array): void {
    const res = this.#cell.rt.call_GfxScene_loadFont(this.#cell, bytes);
    if (!res.ok) {
      let err: unknown;
      switch (res.tag) {
        case 2: err = (() => { const r = new BinaryReader(res.payload); const v = decode_DeviceLost(r); r.finish(); return new DeviceLostError(v); })(); break;
        case 3: err = (() => { const r = new BinaryReader(res.payload); const v = decode_InvalidScenePacket(r); r.finish(); return new InvalidScenePacketError(v); })(); break;
        case 4: err = (() => { const r = new BinaryReader(res.payload); const v = decode_FontNotLoaded(r); r.finish(); return new FontNotLoadedError(v); })(); break;
        case 5: err = (() => { const r = new BinaryReader(res.payload); const v = decode_FontInvalid(r); r.finish(); return new FontInvalidError(v); })(); break;
        case 6: err = (() => { const r = new BinaryReader(res.payload); const v = decode_FontExtrudeFailed(r); r.finish(); return new FontExtrudeFailedError(v); })(); break;
        case 7: err = new OutOfMemoryErrorError(); break;
        default: throw new SilkDefectError("unknown error tag: " + String(res.tag));
      }
      throw err;
    }
    return res.value;
  }
  setText(slot: number, text: string, options: TextExtrudeOptions): TextMeshMetrics {
    const res = this.#cell.rt.call_GfxScene_setText(this.#cell, slot, text, options);
    if (!res.ok) {
      let err: unknown;
      switch (res.tag) {
        case 2: err = (() => { const r = new BinaryReader(res.payload); const v = decode_DeviceLost(r); r.finish(); return new DeviceLostError(v); })(); break;
        case 3: err = (() => { const r = new BinaryReader(res.payload); const v = decode_InvalidScenePacket(r); r.finish(); return new InvalidScenePacketError(v); })(); break;
        case 4: err = (() => { const r = new BinaryReader(res.payload); const v = decode_FontNotLoaded(r); r.finish(); return new FontNotLoadedError(v); })(); break;
        case 5: err = (() => { const r = new BinaryReader(res.payload); const v = decode_FontInvalid(r); r.finish(); return new FontInvalidError(v); })(); break;
        case 6: err = (() => { const r = new BinaryReader(res.payload); const v = decode_FontExtrudeFailed(r); r.finish(); return new FontExtrudeFailedError(v); })(); break;
        case 7: err = new OutOfMemoryErrorError(); break;
        default: throw new SilkDefectError("unknown error tag: " + String(res.tag));
      }
      throw err;
    }
    return res.value;
  }
  clearText(slot: number): void {
    const res = this.#cell.rt.call_GfxScene_clearText(this.#cell, slot);
    if (!res.ok) {
      let err: unknown;
      switch (res.tag) {
        case 2: err = (() => { const r = new BinaryReader(res.payload); const v = decode_DeviceLost(r); r.finish(); return new DeviceLostError(v); })(); break;
        case 3: err = (() => { const r = new BinaryReader(res.payload); const v = decode_InvalidScenePacket(r); r.finish(); return new InvalidScenePacketError(v); })(); break;
        case 4: err = new OutOfMemoryErrorError(); break;
        default: throw new SilkDefectError("unknown error tag: " + String(res.tag));
      }
      throw err;
    }
    return res.value;
  }
  startShaderGraph(spec: Uint8Array): number {
    const res = this.#cell.rt.call_GfxScene_startShaderGraph(this.#cell, spec);
    if (!res.ok) {
      let err: unknown;
      switch (res.tag) {
        case 2: err = (() => { const r = new BinaryReader(res.payload); const v = decode_DeviceLost(r); r.finish(); return new DeviceLostError(v); })(); break;
        case 3: err = (() => { const r = new BinaryReader(res.payload); const v = decode_InvalidScenePacket(r); r.finish(); return new InvalidScenePacketError(v); })(); break;
        case 4: err = (() => { const r = new BinaryReader(res.payload); const v = decode_ShaderCompileFailed(r); r.finish(); return new ShaderCompileFailedError(v); })(); break;
        case 5: err = new OutOfMemoryErrorError(); break;
        default: throw new SilkDefectError("unknown error tag: " + String(res.tag));
      }
      throw err;
    }
    return res.value;
  }
  pollShaderGraph(compileId: number): number {
    const res = this.#cell.rt.call_GfxScene_pollShaderGraph(this.#cell, compileId);
    if (!res.ok) {
      let err: unknown;
      switch (res.tag) {
        case 2: err = (() => { const r = new BinaryReader(res.payload); const v = decode_DeviceLost(r); r.finish(); return new DeviceLostError(v); })(); break;
        case 3: err = (() => { const r = new BinaryReader(res.payload); const v = decode_InvalidScenePacket(r); r.finish(); return new InvalidScenePacketError(v); })(); break;
        case 4: err = (() => { const r = new BinaryReader(res.payload); const v = decode_ShaderCompileFailed(r); r.finish(); return new ShaderCompileFailedError(v); })(); break;
        case 5: err = new OutOfMemoryErrorError(); break;
        default: throw new SilkDefectError("unknown error tag: " + String(res.tag));
      }
      throw err;
    }
    return res.value;
  }
  renderPacket(packet: Uint8Array): void {
    const res = this.#cell.rt.call_GfxScene_renderPacket(this.#cell, packet);
    if (!res.ok) {
      let err: unknown;
      switch (res.tag) {
        case 2: err = (() => { const r = new BinaryReader(res.payload); const v = decode_DeviceLost(r); r.finish(); return new DeviceLostError(v); })(); break;
        case 3: err = (() => { const r = new BinaryReader(res.payload); const v = decode_InvalidScenePacket(r); r.finish(); return new InvalidScenePacketError(v); })(); break;
        case 4: err = new OutOfMemoryErrorError(); break;
        default: throw new SilkDefectError("unknown error tag: " + String(res.tag));
      }
      throw err;
    }
    return res.value;
  }
  reserveInstances(count: number): number {
    const res = this.#cell.rt.call_GfxScene_reserveInstances(this.#cell, count);
    if (!res.ok) {
      let err: unknown;
      switch (res.tag) {
        case 2: err = (() => { const r = new BinaryReader(res.payload); const v = decode_DeviceLost(r); r.finish(); return new DeviceLostError(v); })(); break;
        case 3: err = (() => { const r = new BinaryReader(res.payload); const v = decode_InvalidScenePacket(r); r.finish(); return new InvalidScenePacketError(v); })(); break;
        case 4: err = new OutOfMemoryErrorError(); break;
        default: throw new SilkDefectError("unknown error tag: " + String(res.tag));
      }
      throw err;
    }
    return res.value;
  }
  instanceTransforms(): number {
    const res = this.#cell.rt.call_GfxScene_instanceTransforms(this.#cell);
    if (!res.ok) {
      let err: unknown;
      switch (res.tag) {
        case 2: err = (() => { const r = new BinaryReader(res.payload); const v = decode_DeviceLost(r); r.finish(); return new DeviceLostError(v); })(); break;
        case 3: err = (() => { const r = new BinaryReader(res.payload); const v = decode_InvalidScenePacket(r); r.finish(); return new InvalidScenePacketError(v); })(); break;
        case 4: err = new OutOfMemoryErrorError(); break;
        default: throw new SilkDefectError("unknown error tag: " + String(res.tag));
      }
      throw err;
    }
    return res.value;
  }
  composeInstances(count: number): void {
    const res = this.#cell.rt.call_GfxScene_composeInstances(this.#cell, count);
    if (!res.ok) {
      let err: unknown;
      switch (res.tag) {
        case 2: err = (() => { const r = new BinaryReader(res.payload); const v = decode_DeviceLost(r); r.finish(); return new DeviceLostError(v); })(); break;
        case 3: err = (() => { const r = new BinaryReader(res.payload); const v = decode_InvalidScenePacket(r); r.finish(); return new InvalidScenePacketError(v); })(); break;
        case 4: err = new OutOfMemoryErrorError(); break;
        default: throw new SilkDefectError("unknown error tag: " + String(res.tag));
      }
      throw err;
    }
    return res.value;
  }
  setInstance(index: number, geometry: GeometryKind, textSlot: number | undefined, unlit: boolean, material: PhysicalMaterial): void {
    const res = this.#cell.rt.call_GfxScene_setInstance(this.#cell, index, geometry, textSlot, unlit, material);
    if (!res.ok) {
      let err: unknown;
      switch (res.tag) {
        case 2: err = (() => { const r = new BinaryReader(res.payload); const v = decode_DeviceLost(r); r.finish(); return new DeviceLostError(v); })(); break;
        case 3: err = (() => { const r = new BinaryReader(res.payload); const v = decode_InvalidScenePacket(r); r.finish(); return new InvalidScenePacketError(v); })(); break;
        case 4: err = new OutOfMemoryErrorError(); break;
        default: throw new SilkDefectError("unknown error tag: " + String(res.tag));
      }
      throw err;
    }
    return res.value;
  }
  renderInstances(packet: Uint8Array, count: number): void {
    const res = this.#cell.rt.call_GfxScene_renderInstances(this.#cell, packet, count);
    if (!res.ok) {
      let err: unknown;
      switch (res.tag) {
        case 2: err = (() => { const r = new BinaryReader(res.payload); const v = decode_DeviceLost(r); r.finish(); return new DeviceLostError(v); })(); break;
        case 3: err = (() => { const r = new BinaryReader(res.payload); const v = decode_InvalidScenePacket(r); r.finish(); return new InvalidScenePacketError(v); })(); break;
        case 4: err = new OutOfMemoryErrorError(); break;
        default: throw new SilkDefectError("unknown error tag: " + String(res.tag));
      }
      throw err;
    }
    return res.value;
  }
  renderFrame(frame: TypedSceneFrame): void {
    const res = this.#cell.rt.call_GfxScene_renderFrame(this.#cell, frame);
    if (!res.ok) {
      let err: unknown;
      switch (res.tag) {
        case 2: err = (() => { const r = new BinaryReader(res.payload); const v = decode_DeviceLost(r); r.finish(); return new DeviceLostError(v); })(); break;
        case 3: err = (() => { const r = new BinaryReader(res.payload); const v = decode_InvalidScenePacket(r); r.finish(); return new InvalidScenePacketError(v); })(); break;
        case 4: err = new OutOfMemoryErrorError(); break;
        default: throw new SilkDefectError("unknown error tag: " + String(res.tag));
      }
      throw err;
    }
    return res.value;
  }
  registerFont(bytes: Uint8Array): number {
    const res = this.#cell.rt.call_GfxScene_registerFont(this.#cell, bytes);
    if (!res.ok) {
      let err: unknown;
      switch (res.tag) {
        case 2: err = (() => { const r = new BinaryReader(res.payload); const v = decode_DeviceLost(r); r.finish(); return new DeviceLostError(v); })(); break;
        case 3: err = (() => { const r = new BinaryReader(res.payload); const v = decode_InvalidScenePacket(r); r.finish(); return new InvalidScenePacketError(v); })(); break;
        case 4: err = (() => { const r = new BinaryReader(res.payload); const v = decode_FontInvalid(r); r.finish(); return new FontInvalidError(v); })(); break;
        case 5: err = (() => { const r = new BinaryReader(res.payload); const v = decode_UnsupportedProfile(r); r.finish(); return new UnsupportedProfileError(v); })(); break;
        case 6: err = new OutOfMemoryErrorError(); break;
        default: throw new SilkDefectError("unknown error tag: " + String(res.tag));
      }
      throw err;
    }
    return res.value;
  }
  createUiSurface(width: number, height: number): SurfaceHandle {
    const res = this.#cell.rt.call_GfxScene_createUiSurface(this.#cell, width, height);
    if (!res.ok) {
      let err: unknown;
      switch (res.tag) {
        case 2: err = (() => { const r = new BinaryReader(res.payload); const v = decode_DeviceLost(r); r.finish(); return new DeviceLostError(v); })(); break;
        case 3: err = (() => { const r = new BinaryReader(res.payload); const v = decode_InvalidScenePacket(r); r.finish(); return new InvalidScenePacketError(v); })(); break;
        case 4: err = (() => { const r = new BinaryReader(res.payload); const v = decode_UnsupportedProfile(r); r.finish(); return new UnsupportedProfileError(v); })(); break;
        case 5: err = new OutOfMemoryErrorError(); break;
        default: throw new SilkDefectError("unknown error tag: " + String(res.tag));
      }
      throw err;
    }
    return res.value;
  }
  uiApplyMutations(surface: SurfaceHandle, wire: Uint8Array): void {
    const res = this.#cell.rt.call_GfxScene_uiApplyMutations(this.#cell, surface, wire);
    if (!res.ok) {
      let err: unknown;
      switch (res.tag) {
        case 2: err = (() => { const r = new BinaryReader(res.payload); const v = decode_DeviceLost(r); r.finish(); return new DeviceLostError(v); })(); break;
        case 3: err = (() => { const r = new BinaryReader(res.payload); const v = decode_InvalidScenePacket(r); r.finish(); return new InvalidScenePacketError(v); })(); break;
        case 4: err = (() => { const r = new BinaryReader(res.payload); const v = decode_InvalidUiWire(r); r.finish(); return new InvalidUiWireError(v); })(); break;
        case 5: err = (() => { const r = new BinaryReader(res.payload); const v = decode_UiMutationFailed(r); r.finish(); return new UiMutationFailedError(v); })(); break;
        case 6: err = (() => { const r = new BinaryReader(res.payload); const v = decode_InvalidSurfaceHandle(r); r.finish(); return new InvalidSurfaceHandleError(v); })(); break;
        case 7: err = (() => { const r = new BinaryReader(res.payload); const v = decode_UnsupportedProfile(r); r.finish(); return new UnsupportedProfileError(v); })(); break;
        case 8: err = new OutOfMemoryErrorError(); break;
        default: throw new SilkDefectError("unknown error tag: " + String(res.tag));
      }
      throw err;
    }
    return res.value;
  }
  createSvgSurface(markup: Uint8Array, width: number, height: number): SurfaceHandle {
    const res = this.#cell.rt.call_GfxScene_createSvgSurface(this.#cell, markup, width, height);
    if (!res.ok) {
      let err: unknown;
      switch (res.tag) {
        case 2: err = (() => { const r = new BinaryReader(res.payload); const v = decode_DeviceLost(r); r.finish(); return new DeviceLostError(v); })(); break;
        case 3: err = (() => { const r = new BinaryReader(res.payload); const v = decode_InvalidScenePacket(r); r.finish(); return new InvalidScenePacketError(v); })(); break;
        case 4: err = (() => { const r = new BinaryReader(res.payload); const v = decode_InvalidSvg(r); r.finish(); return new InvalidSvgError(v); })(); break;
        case 5: err = (() => { const r = new BinaryReader(res.payload); const v = decode_UnsupportedProfile(r); r.finish(); return new UnsupportedProfileError(v); })(); break;
        case 6: err = new OutOfMemoryErrorError(); break;
        default: throw new SilkDefectError("unknown error tag: " + String(res.tag));
      }
      throw err;
    }
    return res.value;
  }
  createSvgSurfaceWithMode(markup: Uint8Array, mode: SvgSecurityMode, width: number, height: number): SurfaceHandle {
    const res = this.#cell.rt.call_GfxScene_createSvgSurfaceWithMode(this.#cell, markup, mode, width, height);
    if (!res.ok) {
      let err: unknown;
      switch (res.tag) {
        case 2: err = (() => { const r = new BinaryReader(res.payload); const v = decode_DeviceLost(r); r.finish(); return new DeviceLostError(v); })(); break;
        case 3: err = (() => { const r = new BinaryReader(res.payload); const v = decode_InvalidScenePacket(r); r.finish(); return new InvalidScenePacketError(v); })(); break;
        case 4: err = (() => { const r = new BinaryReader(res.payload); const v = decode_InvalidSvg(r); r.finish(); return new InvalidSvgError(v); })(); break;
        case 5: err = (() => { const r = new BinaryReader(res.payload); const v = decode_UnsupportedProfile(r); r.finish(); return new UnsupportedProfileError(v); })(); break;
        case 6: err = new OutOfMemoryErrorError(); break;
        default: throw new SilkDefectError("unknown error tag: " + String(res.tag));
      }
      throw err;
    }
    return res.value;
  }
  resizeSurface(surface: SurfaceHandle, width: number, height: number): void {
    const res = this.#cell.rt.call_GfxScene_resizeSurface(this.#cell, surface, width, height);
    if (!res.ok) {
      let err: unknown;
      switch (res.tag) {
        case 2: err = (() => { const r = new BinaryReader(res.payload); const v = decode_DeviceLost(r); r.finish(); return new DeviceLostError(v); })(); break;
        case 3: err = (() => { const r = new BinaryReader(res.payload); const v = decode_InvalidScenePacket(r); r.finish(); return new InvalidScenePacketError(v); })(); break;
        case 4: err = (() => { const r = new BinaryReader(res.payload); const v = decode_InvalidSvg(r); r.finish(); return new InvalidSvgError(v); })(); break;
        case 5: err = (() => { const r = new BinaryReader(res.payload); const v = decode_InvalidSurfaceHandle(r); r.finish(); return new InvalidSurfaceHandleError(v); })(); break;
        case 6: err = (() => { const r = new BinaryReader(res.payload); const v = decode_UnsupportedProfile(r); r.finish(); return new UnsupportedProfileError(v); })(); break;
        case 7: err = new OutOfMemoryErrorError(); break;
        default: throw new SilkDefectError("unknown error tag: " + String(res.tag));
      }
      throw err;
    }
    return res.value;
  }
  setSurfaceScale(surface: SurfaceHandle, scale: number): void {
    const res = this.#cell.rt.call_GfxScene_setSurfaceScale(this.#cell, surface, scale);
    if (!res.ok) {
      let err: unknown;
      switch (res.tag) {
        case 2: err = (() => { const r = new BinaryReader(res.payload); const v = decode_DeviceLost(r); r.finish(); return new DeviceLostError(v); })(); break;
        case 3: err = (() => { const r = new BinaryReader(res.payload); const v = decode_InvalidScenePacket(r); r.finish(); return new InvalidScenePacketError(v); })(); break;
        case 4: err = (() => { const r = new BinaryReader(res.payload); const v = decode_InvalidSurfaceHandle(r); r.finish(); return new InvalidSurfaceHandleError(v); })(); break;
        case 5: err = (() => { const r = new BinaryReader(res.payload); const v = decode_UnsupportedProfile(r); r.finish(); return new UnsupportedProfileError(v); })(); break;
        case 6: err = new OutOfMemoryErrorError(); break;
        default: throw new SilkDefectError("unknown error tag: " + String(res.tag));
      }
      throw err;
    }
    return res.value;
  }
  uiFocusSurface(surface: SurfaceHandle): void {
    const res = this.#cell.rt.call_GfxScene_uiFocusSurface(this.#cell, surface);
    if (!res.ok) {
      let err: unknown;
      switch (res.tag) {
        case 2: err = (() => { const r = new BinaryReader(res.payload); const v = decode_DeviceLost(r); r.finish(); return new DeviceLostError(v); })(); break;
        case 3: err = (() => { const r = new BinaryReader(res.payload); const v = decode_InvalidScenePacket(r); r.finish(); return new InvalidScenePacketError(v); })(); break;
        case 4: err = (() => { const r = new BinaryReader(res.payload); const v = decode_InvalidSurfaceHandle(r); r.finish(); return new InvalidSurfaceHandleError(v); })(); break;
        case 5: err = (() => { const r = new BinaryReader(res.payload); const v = decode_UnsupportedProfile(r); r.finish(); return new UnsupportedProfileError(v); })(); break;
        case 6: err = new OutOfMemoryErrorError(); break;
        default: throw new SilkDefectError("unknown error tag: " + String(res.tag));
      }
      throw err;
    }
    return res.value;
  }
  uiHitSnapshot(surface: SurfaceHandle, timeSec: number): readonly (UiHitMirrorEntry)[] {
    const res = this.#cell.rt.call_GfxScene_uiHitSnapshot(this.#cell, surface, timeSec);
    if (!res.ok) {
      let err: unknown;
      switch (res.tag) {
        case 2: err = (() => { const r = new BinaryReader(res.payload); const v = decode_DeviceLost(r); r.finish(); return new DeviceLostError(v); })(); break;
        case 3: err = (() => { const r = new BinaryReader(res.payload); const v = decode_InvalidScenePacket(r); r.finish(); return new InvalidScenePacketError(v); })(); break;
        case 4: err = (() => { const r = new BinaryReader(res.payload); const v = decode_InvalidSurfaceHandle(r); r.finish(); return new InvalidSurfaceHandleError(v); })(); break;
        case 5: err = (() => { const r = new BinaryReader(res.payload); const v = decode_UnsupportedProfile(r); r.finish(); return new UnsupportedProfileError(v); })(); break;
        case 6: err = new OutOfMemoryErrorError(); break;
        default: throw new SilkDefectError("unknown error tag: " + String(res.tag));
      }
      throw err;
    }
    return res.value;
  }
  uiHitTest(surface: SurfaceHandle, x: number, y: number, timeSec: number): number {
    const res = this.#cell.rt.call_GfxScene_uiHitTest(this.#cell, surface, x, y, timeSec);
    if (!res.ok) {
      let err: unknown;
      switch (res.tag) {
        case 2: err = (() => { const r = new BinaryReader(res.payload); const v = decode_DeviceLost(r); r.finish(); return new DeviceLostError(v); })(); break;
        case 3: err = (() => { const r = new BinaryReader(res.payload); const v = decode_InvalidScenePacket(r); r.finish(); return new InvalidScenePacketError(v); })(); break;
        case 4: err = (() => { const r = new BinaryReader(res.payload); const v = decode_InvalidSurfaceHandle(r); r.finish(); return new InvalidSurfaceHandleError(v); })(); break;
        case 5: err = (() => { const r = new BinaryReader(res.payload); const v = decode_UnsupportedProfile(r); r.finish(); return new UnsupportedProfileError(v); })(); break;
        case 6: err = new OutOfMemoryErrorError(); break;
        default: throw new SilkDefectError("unknown error tag: " + String(res.tag));
      }
      throw err;
    }
    return res.value;
  }
  registerSvgAsset(url: Uint8Array, bytes: Uint8Array, mediaType: Uint8Array): void {
    const res = this.#cell.rt.call_GfxScene_registerSvgAsset(this.#cell, url, bytes, mediaType);
    if (!res.ok) {
      let err: unknown;
      switch (res.tag) {
        case 2: err = (() => { const r = new BinaryReader(res.payload); const v = decode_DeviceLost(r); r.finish(); return new DeviceLostError(v); })(); break;
        case 3: err = (() => { const r = new BinaryReader(res.payload); const v = decode_InvalidScenePacket(r); r.finish(); return new InvalidScenePacketError(v); })(); break;
        case 4: err = (() => { const r = new BinaryReader(res.payload); const v = decode_UnsupportedProfile(r); r.finish(); return new UnsupportedProfileError(v); })(); break;
        case 5: err = new OutOfMemoryErrorError(); break;
        default: throw new SilkDefectError("unknown error tag: " + String(res.tag));
      }
      throw err;
    }
    return res.value;
  }
  removeSvgAsset(url: Uint8Array): void {
    const res = this.#cell.rt.call_GfxScene_removeSvgAsset(this.#cell, url);
    if (!res.ok) {
      let err: unknown;
      switch (res.tag) {
        case 2: err = (() => { const r = new BinaryReader(res.payload); const v = decode_DeviceLost(r); r.finish(); return new DeviceLostError(v); })(); break;
        case 3: err = (() => { const r = new BinaryReader(res.payload); const v = decode_InvalidScenePacket(r); r.finish(); return new InvalidScenePacketError(v); })(); break;
        case 4: err = (() => { const r = new BinaryReader(res.payload); const v = decode_UnsupportedProfile(r); r.finish(); return new UnsupportedProfileError(v); })(); break;
        case 5: err = new OutOfMemoryErrorError(); break;
        default: throw new SilkDefectError("unknown error tag: " + String(res.tag));
      }
      throw err;
    }
    return res.value;
  }
  svgHitTest(surface: SurfaceHandle, x: number, y: number): SvgHitResult {
    const res = this.#cell.rt.call_GfxScene_svgHitTest(this.#cell, surface, x, y);
    if (!res.ok) {
      let err: unknown;
      switch (res.tag) {
        case 2: err = (() => { const r = new BinaryReader(res.payload); const v = decode_DeviceLost(r); r.finish(); return new DeviceLostError(v); })(); break;
        case 3: err = (() => { const r = new BinaryReader(res.payload); const v = decode_InvalidScenePacket(r); r.finish(); return new InvalidScenePacketError(v); })(); break;
        case 4: err = (() => { const r = new BinaryReader(res.payload); const v = decode_InvalidSvg(r); r.finish(); return new InvalidSvgError(v); })(); break;
        case 5: err = (() => { const r = new BinaryReader(res.payload); const v = decode_InvalidSurfaceHandle(r); r.finish(); return new InvalidSurfaceHandleError(v); })(); break;
        case 6: err = (() => { const r = new BinaryReader(res.payload); const v = decode_UnsupportedProfile(r); r.finish(); return new UnsupportedProfileError(v); })(); break;
        case 7: err = new OutOfMemoryErrorError(); break;
        default: throw new SilkDefectError("unknown error tag: " + String(res.tag));
      }
      throw err;
    }
    return res.value;
  }
  destroySurface(surface: SurfaceHandle): void {
    const res = this.#cell.rt.call_GfxScene_destroySurface(this.#cell, surface);
    if (!res.ok) {
      let err: unknown;
      switch (res.tag) {
        case 2: err = (() => { const r = new BinaryReader(res.payload); const v = decode_DeviceLost(r); r.finish(); return new DeviceLostError(v); })(); break;
        case 3: err = (() => { const r = new BinaryReader(res.payload); const v = decode_InvalidScenePacket(r); r.finish(); return new InvalidScenePacketError(v); })(); break;
        case 4: err = (() => { const r = new BinaryReader(res.payload); const v = decode_InvalidSurfaceHandle(r); r.finish(); return new InvalidSurfaceHandleError(v); })(); break;
        case 5: err = (() => { const r = new BinaryReader(res.payload); const v = decode_UnsupportedProfile(r); r.finish(); return new UnsupportedProfileError(v); })(); break;
        case 6: err = new OutOfMemoryErrorError(); break;
        default: throw new SilkDefectError("unknown error tag: " + String(res.tag));
      }
      throw err;
    }
    return res.value;
  }
  setOverlaySurfaces(surfaces: readonly (SurfaceHandle)[]): void {
    const res = this.#cell.rt.call_GfxScene_setOverlaySurfaces(this.#cell, surfaces);
    if (!res.ok) {
      let err: unknown;
      switch (res.tag) {
        case 2: err = (() => { const r = new BinaryReader(res.payload); const v = decode_DeviceLost(r); r.finish(); return new DeviceLostError(v); })(); break;
        case 3: err = (() => { const r = new BinaryReader(res.payload); const v = decode_InvalidScenePacket(r); r.finish(); return new InvalidScenePacketError(v); })(); break;
        case 4: err = (() => { const r = new BinaryReader(res.payload); const v = decode_InvalidSurfaceHandle(r); r.finish(); return new InvalidSurfaceHandleError(v); })(); break;
        case 5: err = (() => { const r = new BinaryReader(res.payload); const v = decode_UnsupportedProfile(r); r.finish(); return new UnsupportedProfileError(v); })(); break;
        case 6: err = new OutOfMemoryErrorError(); break;
        default: throw new SilkDefectError("unknown error tag: " + String(res.tag));
      }
      throw err;
    }
    return res.value;
  }
  connectSurfaces(producer: SurfaceHandle, consumer: SurfaceHandle): void {
    const res = this.#cell.rt.call_GfxScene_connectSurfaces(this.#cell, producer, consumer);
    if (!res.ok) {
      let err: unknown;
      switch (res.tag) {
        case 2: err = (() => { const r = new BinaryReader(res.payload); const v = decode_DeviceLost(r); r.finish(); return new DeviceLostError(v); })(); break;
        case 3: err = (() => { const r = new BinaryReader(res.payload); const v = decode_InvalidScenePacket(r); r.finish(); return new InvalidScenePacketError(v); })(); break;
        case 4: err = (() => { const r = new BinaryReader(res.payload); const v = decode_InvalidSurfaceHandle(r); r.finish(); return new InvalidSurfaceHandleError(v); })(); break;
        case 5: err = (() => { const r = new BinaryReader(res.payload); const v = decode_SurfaceCycle(r); r.finish(); return new SurfaceCycleError(v); })(); break;
        case 6: err = (() => { const r = new BinaryReader(res.payload); const v = decode_UnsupportedProfile(r); r.finish(); return new UnsupportedProfileError(v); })(); break;
        case 7: err = new OutOfMemoryErrorError(); break;
        default: throw new SilkDefectError("unknown error tag: " + String(res.tag));
      }
      throw err;
    }
    return res.value;
  }
  disconnectSurfaces(producer: SurfaceHandle, consumer: SurfaceHandle): void {
    const res = this.#cell.rt.call_GfxScene_disconnectSurfaces(this.#cell, producer, consumer);
    if (!res.ok) {
      let err: unknown;
      switch (res.tag) {
        case 2: err = (() => { const r = new BinaryReader(res.payload); const v = decode_DeviceLost(r); r.finish(); return new DeviceLostError(v); })(); break;
        case 3: err = (() => { const r = new BinaryReader(res.payload); const v = decode_InvalidScenePacket(r); r.finish(); return new InvalidScenePacketError(v); })(); break;
        case 4: err = (() => { const r = new BinaryReader(res.payload); const v = decode_InvalidSurfaceHandle(r); r.finish(); return new InvalidSurfaceHandleError(v); })(); break;
        case 5: err = (() => { const r = new BinaryReader(res.payload); const v = decode_UnsupportedProfile(r); r.finish(); return new UnsupportedProfileError(v); })(); break;
        case 6: err = new OutOfMemoryErrorError(); break;
        default: throw new SilkDefectError("unknown error tag: " + String(res.tag));
      }
      throw err;
    }
    return res.value;
  }
  setWorldPlanes(planes: readonly (WorldPlaneConfig)[]): void {
    const res = this.#cell.rt.call_GfxScene_setWorldPlanes(this.#cell, planes);
    if (!res.ok) {
      let err: unknown;
      switch (res.tag) {
        case 2: err = (() => { const r = new BinaryReader(res.payload); const v = decode_DeviceLost(r); r.finish(); return new DeviceLostError(v); })(); break;
        case 3: err = (() => { const r = new BinaryReader(res.payload); const v = decode_InvalidScenePacket(r); r.finish(); return new InvalidScenePacketError(v); })(); break;
        case 4: err = (() => { const r = new BinaryReader(res.payload); const v = decode_InvalidSurfaceHandle(r); r.finish(); return new InvalidSurfaceHandleError(v); })(); break;
        case 5: err = (() => { const r = new BinaryReader(res.payload); const v = decode_UnsupportedProfile(r); r.finish(); return new UnsupportedProfileError(v); })(); break;
        case 6: err = new OutOfMemoryErrorError(); break;
        default: throw new SilkDefectError("unknown error tag: " + String(res.tag));
      }
      throw err;
    }
    return res.value;
  }
  raycastWorldPlanes(origin: Vec3, dir: Vec3): PlaneRaycastHit {
    const res = this.#cell.rt.call_GfxScene_raycastWorldPlanes(this.#cell, origin, dir);
    if (!res.ok) {
      let err: unknown;
      switch (res.tag) {
        case 2: err = (() => { const r = new BinaryReader(res.payload); const v = decode_DeviceLost(r); r.finish(); return new DeviceLostError(v); })(); break;
        case 3: err = (() => { const r = new BinaryReader(res.payload); const v = decode_InvalidScenePacket(r); r.finish(); return new InvalidScenePacketError(v); })(); break;
        case 4: err = (() => { const r = new BinaryReader(res.payload); const v = decode_UnsupportedProfile(r); r.finish(); return new UnsupportedProfileError(v); })(); break;
        case 5: err = new OutOfMemoryErrorError(); break;
        default: throw new SilkDefectError("unknown error tag: " + String(res.tag));
      }
      throw err;
    }
    return res.value;
  }
  setMode2Root(root: SurfaceHandle | undefined, canvasSurfaceId: number): void {
    const res = this.#cell.rt.call_GfxScene_setMode2Root(this.#cell, root, canvasSurfaceId);
    if (!res.ok) {
      let err: unknown;
      switch (res.tag) {
        case 2: err = (() => { const r = new BinaryReader(res.payload); const v = decode_DeviceLost(r); r.finish(); return new DeviceLostError(v); })(); break;
        case 3: err = (() => { const r = new BinaryReader(res.payload); const v = decode_InvalidScenePacket(r); r.finish(); return new InvalidScenePacketError(v); })(); break;
        case 4: err = (() => { const r = new BinaryReader(res.payload); const v = decode_InvalidSurfaceHandle(r); r.finish(); return new InvalidSurfaceHandleError(v); })(); break;
        case 5: err = (() => { const r = new BinaryReader(res.payload); const v = decode_UnsupportedProfile(r); r.finish(); return new UnsupportedProfileError(v); })(); break;
        case 6: err = new OutOfMemoryErrorError(); break;
        default: throw new SilkDefectError("unknown error tag: " + String(res.tag));
      }
      throw err;
    }
    return res.value;
  }
  createCustomMesh(vertexBytes: Uint8Array, indexBytes: Uint8Array): CustomMeshHandle {
    const res = this.#cell.rt.call_GfxScene_createCustomMesh(this.#cell, vertexBytes, indexBytes);
    if (!res.ok) {
      let err: unknown;
      switch (res.tag) {
        case 2: err = (() => { const r = new BinaryReader(res.payload); const v = decode_DeviceLost(r); r.finish(); return new DeviceLostError(v); })(); break;
        case 3: err = (() => { const r = new BinaryReader(res.payload); const v = decode_InvalidScenePacket(r); r.finish(); return new InvalidScenePacketError(v); })(); break;
        case 4: err = new OutOfMemoryErrorError(); break;
        default: throw new SilkDefectError("unknown error tag: " + String(res.tag));
      }
      throw err;
    }
    return res.value;
  }
  destroyCustomMesh(mesh: CustomMeshHandle): void {
    const res = this.#cell.rt.call_GfxScene_destroyCustomMesh(this.#cell, mesh);
    if (!res.ok) {
      let err: unknown;
      switch (res.tag) {
        case 2: err = (() => { const r = new BinaryReader(res.payload); const v = decode_DeviceLost(r); r.finish(); return new DeviceLostError(v); })(); break;
        case 3: err = (() => { const r = new BinaryReader(res.payload); const v = decode_InvalidScenePacket(r); r.finish(); return new InvalidScenePacketError(v); })(); break;
        case 4: err = new OutOfMemoryErrorError(); break;
        default: throw new SilkDefectError("unknown error tag: " + String(res.tag));
      }
      throw err;
    }
    return res.value;
  }
  setSparseDraws(draws: readonly (SparseMeshDraw)[]): void {
    const res = this.#cell.rt.call_GfxScene_setSparseDraws(this.#cell, draws);
    if (!res.ok) {
      let err: unknown;
      switch (res.tag) {
        case 2: err = (() => { const r = new BinaryReader(res.payload); const v = decode_DeviceLost(r); r.finish(); return new DeviceLostError(v); })(); break;
        case 3: err = (() => { const r = new BinaryReader(res.payload); const v = decode_InvalidScenePacket(r); r.finish(); return new InvalidScenePacketError(v); })(); break;
        case 4: err = (() => { const r = new BinaryReader(res.payload); const v = decode_InvalidSurfaceHandle(r); r.finish(); return new InvalidSurfaceHandleError(v); })(); break;
        case 5: err = (() => { const r = new BinaryReader(res.payload); const v = decode_UnsupportedProfile(r); r.finish(); return new UnsupportedProfileError(v); })(); break;
        case 6: err = new OutOfMemoryErrorError(); break;
        default: throw new SilkDefectError("unknown error tag: " + String(res.tag));
      }
      throw err;
    }
    return res.value;
  }
  extrudeShapedText(text: string, options: ShapedTextExtrudeOptions): ShapedTextMeshResult {
    const res = this.#cell.rt.call_GfxScene_extrudeShapedText(this.#cell, text, options);
    if (!res.ok) {
      let err: unknown;
      switch (res.tag) {
        case 2: err = (() => { const r = new BinaryReader(res.payload); const v = decode_DeviceLost(r); r.finish(); return new DeviceLostError(v); })(); break;
        case 3: err = (() => { const r = new BinaryReader(res.payload); const v = decode_InvalidScenePacket(r); r.finish(); return new InvalidScenePacketError(v); })(); break;
        case 4: err = (() => { const r = new BinaryReader(res.payload); const v = decode_FontNotLoaded(r); r.finish(); return new FontNotLoadedError(v); })(); break;
        case 5: err = (() => { const r = new BinaryReader(res.payload); const v = decode_FontInvalid(r); r.finish(); return new FontInvalidError(v); })(); break;
        case 6: err = (() => { const r = new BinaryReader(res.payload); const v = decode_FontExtrudeFailed(r); r.finish(); return new FontExtrudeFailedError(v); })(); break;
        case 7: err = (() => { const r = new BinaryReader(res.payload); const v = decode_UnsupportedProfile(r); r.finish(); return new UnsupportedProfileError(v); })(); break;
        case 8: err = new OutOfMemoryErrorError(); break;
        default: throw new SilkDefectError("unknown error tag: " + String(res.tag));
      }
      throw err;
    }
    return res.value;
  }
  extrudeUiSurface(surface: SurfaceHandle, options: UiSurfaceExtrudeOptions): ShapedTextMeshResult {
    const res = this.#cell.rt.call_GfxScene_extrudeUiSurface(this.#cell, surface, options);
    if (!res.ok) {
      let err: unknown;
      switch (res.tag) {
        case 2: err = (() => { const r = new BinaryReader(res.payload); const v = decode_DeviceLost(r); r.finish(); return new DeviceLostError(v); })(); break;
        case 3: err = (() => { const r = new BinaryReader(res.payload); const v = decode_InvalidScenePacket(r); r.finish(); return new InvalidScenePacketError(v); })(); break;
        case 4: err = (() => { const r = new BinaryReader(res.payload); const v = decode_InvalidSurfaceHandle(r); r.finish(); return new InvalidSurfaceHandleError(v); })(); break;
        case 5: err = (() => { const r = new BinaryReader(res.payload); const v = decode_FontNotLoaded(r); r.finish(); return new FontNotLoadedError(v); })(); break;
        case 6: err = (() => { const r = new BinaryReader(res.payload); const v = decode_FontInvalid(r); r.finish(); return new FontInvalidError(v); })(); break;
        case 7: err = (() => { const r = new BinaryReader(res.payload); const v = decode_FontExtrudeFailed(r); r.finish(); return new FontExtrudeFailedError(v); })(); break;
        case 8: err = (() => { const r = new BinaryReader(res.payload); const v = decode_UnsupportedProfile(r); r.finish(); return new UnsupportedProfileError(v); })(); break;
        case 9: err = new OutOfMemoryErrorError(); break;
        default: throw new SilkDefectError("unknown error tag: " + String(res.tag));
      }
      throw err;
    }
    return res.value;
  }
  extrudeSvg(markup: Uint8Array, options: SvgExtrudeOptions): SvgExtrudeMeshResult {
    const res = this.#cell.rt.call_GfxScene_extrudeSvg(this.#cell, markup, options);
    if (!res.ok) {
      let err: unknown;
      switch (res.tag) {
        case 2: err = (() => { const r = new BinaryReader(res.payload); const v = decode_DeviceLost(r); r.finish(); return new DeviceLostError(v); })(); break;
        case 3: err = (() => { const r = new BinaryReader(res.payload); const v = decode_InvalidScenePacket(r); r.finish(); return new InvalidScenePacketError(v); })(); break;
        case 4: err = (() => { const r = new BinaryReader(res.payload); const v = decode_InvalidSvg(r); r.finish(); return new InvalidSvgError(v); })(); break;
        case 5: err = (() => { const r = new BinaryReader(res.payload); const v = decode_UnsupportedSvgExtrusionFeature(r); r.finish(); return new UnsupportedSvgExtrusionFeatureError(v); })(); break;
        case 6: err = (() => { const r = new BinaryReader(res.payload); const v = decode_UnsupportedProfile(r); r.finish(); return new UnsupportedProfileError(v); })(); break;
        case 7: err = new OutOfMemoryErrorError(); break;
        default: throw new SilkDefectError("unknown error tag: " + String(res.tag));
      }
      throw err;
    }
    return res.value;
  }
}

export class BindgenApiModule {
  readonly #rt: WasmRuntime;
  private constructor(rt: WasmRuntime) { this.#rt = rt; }
  static async instantiate(source: WasmSource, options?: InstantiateOptions): Promise<BindgenApiModule> {
    const rt = await WasmRuntime.instantiate(source, options);
    return new BindgenApiModule(rt);
  }
  get instance(): WebAssembly.Instance { return this.#rt.instance; }
  get memory(): WebAssembly.Memory { return this.#rt.memory; }
  get exports(): WebAssembly.Exports { return this.#rt.exports; }
  get isPoisoned(): boolean { return this.#rt.isPoisoned; }
  get isDisposed(): boolean { return this.#rt.isDisposed; }
  slabView(byteLength: number): Uint8Array { return this.#rt.slabView(byteLength); }
  dispose(): void { this.#rt.dispose(); }
  [Symbol.dispose](): void { this.#rt.dispose(); }
  readonly GfxScene = {
    create: (width: number, height: number, selector: string, engineId: bigint): GfxScene => {
      const res = this.#rt.call_GfxScene_create(width, height, selector, engineId);
      if (!res.ok) {
        let err: unknown;
        switch (res.tag) {
          case 2: err = (() => { const r = new BinaryReader(res.payload); const v = decode_InvalidScenePacket(r); r.finish(); return new InvalidScenePacketError(v); })(); break;
          case 3: err = new OutOfMemoryErrorError(); break;
          default: throw new SilkDefectError("unknown error tag: " + String(res.tag));
        }
        throw err;
      }
      return GfxScene._fromRaw(this.#rt, res.value.slot, res.value.gen);
    },
  };
}

export function instantiate(source: WasmSource, options?: InstantiateOptions): Promise<BindgenApiModule> {
  return BindgenApiModule.instantiate(source, options);
}
