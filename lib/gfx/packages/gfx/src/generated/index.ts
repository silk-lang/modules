
// Auto-generated TypeScript WASM bindings (silk.wasm.bindgen).
// Do not edit by hand.

import { ABI_HASH, BinaryReader, DisposedHandleError, ForeignHandleError, SilkAbiMismatchError, SilkCancelledError, SilkDefectError, SilkDisposedInstanceError, SilkTrapError, SilkWasmError, WasmRuntime, decode_DeviceLost, decode_FontExtrudeFailed, decode_FontInvalid, decode_FontNotLoaded, decode_InvalidScenePacket, decode_ShaderCompileFailed } from "./_core.ts";
import type { CanonicalCamera, DeviceLost, FontExtrudeFailed, FontInvalid, FontNotLoaded, GeometryKind, HandleCell, InstantiateOptions, InvalidScenePacket, MeshDraw, Mood, PhysicalMaterial, PointLight, PostFxConfig, PrismOrbConfig, Rgba, ShaderCompileFailed, SunLight, TextExtrudeOptions, TextMeshMetrics, TypedSceneFrame, Vec3, WasmSource } from "./_core.ts";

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
export type { InstantiateOptions, WasmSource, Vec3, CanonicalCamera, DeviceLost, FontExtrudeFailed, FontInvalid, FontNotLoaded, GeometryKind, InvalidScenePacket, Rgba, PhysicalMaterial, MeshDraw, Mood, PointLight, PostFxConfig, PrismOrbConfig, ShaderCompileFailed, SunLight, TextExtrudeOptions, TextMeshMetrics, TypedSceneFrame };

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
    create: (width: number, height: number, selector: string): GfxScene => {
      const res = this.#rt.call_GfxScene_create(width, height, selector);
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
