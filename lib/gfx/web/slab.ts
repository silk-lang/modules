// This TypeScript module deliberately uses only ECMAScript syntax so browsers load it
// directly without a bundler.

/**
 * Guarded WASM linear-memory staging slab view.
 *
 * Re-acquires the backing `Uint8Array` view whenever `WebAssembly.Memory.grow`
 * detaches the previous `ArrayBuffer` or when the Silk `StagingSlab` grows or
 * relocates (bumped `generation()` or changed base pointer).
 */
export class GuardedStagingSlab {
  /**
   * @param {{
   *   memory: WebAssembly.Memory,
   *   getPtr: () => number,
   *   getCap: () => number,
   *   getGen: () => number | bigint,
   *   reserve: (minBytes: number) => number | bigint,
   * }} hooks
   */
  constructor(hooks) {
    this.memory = hooks.memory;
    this.getPtr = hooks.getPtr;
    this.getCap = hooks.getCap;
    this.getGen = hooks.getGen;
    this.reserveFn = hooks.reserve;
    /** @type {ArrayBuffer | null} */
    this.cachedBuffer = null;
    this.cachedPtr = 0;
    this.cachedCap = 0;
    /** @type {bigint | null} */
    this.cachedGen = null;
    /** @type {Uint8Array | null} */
    this.cachedView = null;
    this.reacquisitions = 0;
  }

  /**
   * Ensures a non-detached, generation-matching view over the current slab.
   * @returns {Uint8Array}
   */
  ensure() {
    const buffer = this.memory.buffer;
    const ptr = Number(this.getPtr());
    const cap = Number(this.getCap());
    const gen = BigInt(this.getGen());
    const bufferChanged = this.cachedBuffer !== buffer;
    const genChanged = this.cachedGen !== gen;
    const ptrChanged = this.cachedPtr !== ptr;
    const capChanged = this.cachedCap !== cap;

    if (!this.cachedView || bufferChanged || genChanged || ptrChanged || capChanged) {
      if (this.cachedView !== null) {
        this.reacquisitions += 1;
      }
      this.cachedBuffer = buffer;
      this.cachedPtr = ptr;
      this.cachedCap = cap;
      this.cachedGen = gen;
      this.cachedView = ptr && cap > 0 ? new Uint8Array(buffer, ptr, cap) : new Uint8Array(buffer, 0, 0);
    }
    return this.cachedView;
  }

  /**
   * Reserves at least `minBytes` in the WASM slab and refreshes the JS view.
   * @param {number} minBytes
   * @returns {Uint8Array}
   */
  reserve(minBytes) {
    const target = Number(minBytes) >>> 0;
    this.reserveFn(target);
    return this.ensure();
  }

  /**
   * Ensures capacity for `offset + bytes.byteLength` and copies `bytes` into the slab.
   * @param {Uint8Array | ArrayBufferView} bytes
   * @param {number} [offset]
   * @returns {{ ptr: number, byteLength: number, gen: bigint }}
   */
  write(bytes, offset = 0) {
    const src = bytes instanceof Uint8Array
      ? bytes
      : new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const needed = offset + src.byteLength;
    const view = this.reserve(needed);
    if (view.byteLength < needed) {
      throw new Error(`StagingSlab reservation failed: wanted ${needed}, got ${view.byteLength}`);
    }
    view.set(src, offset);
    return {
      ptr: this.cachedPtr,
      byteLength: src.byteLength,
      gen: this.cachedGen ?? 0n,
    };
  }

  /**
   * Copies `length` bytes starting at `offset` from the current slab generation.
   * @param {number} length
   * @param {number} [offset]
   * @returns {Uint8Array}
   */
  read(length, offset = 0) {
    const view = this.ensure();
    const end = offset + length;
    if (offset < 0 || end > view.byteLength) {
      throw new RangeError(`StagingSlab read out of bounds: [${offset}, ${end}) on cap ${view.byteLength}`);
    }
    return view.slice(offset, end);
  }
}
