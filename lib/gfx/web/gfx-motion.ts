// This TypeScript module deliberately uses only ECMAScript syntax so browsers load it
// directly without a bundler.

import { WebGPUHost } from '/webgpu/host.ts';
import { GuardedStagingSlab } from './slab.ts';
import { heapBytes, instrumentHost } from './telemetry.ts';

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/**
 * Loads and instantiates `@silk/gfx-motion` (8 MiB stack, UI Grid + View3D + kinetic captions).
 *
 * @param {{
 *   wasmUrl?: string,
 *   wasmBytes?: ArrayBuffer | Uint8Array,
 *   canvas?: HTMLCanvasElement | OffscreenCanvas,
 *   width?: number,
 *   height?: number,
 *   useCanvas?: boolean,
 *   timeoutMs?: number,
 *   onError?: (err: unknown) => void,
 * }} [options]
 */
export async function createGfxMotion(options = {}) {
  const wasmUrl = options.wasmUrl ?? '/dist/gfx-motion.wasm';
  const width = options.width ?? 512;
  const height = options.height ?? 160;
  const useCanvas = options.useCanvas ?? true;
  const timeoutMs = options.timeoutMs ?? 30000;

  const compileStart = performance.now();
  const module = options.wasmBytes
    ? await WebAssembly.compile(options.wasmBytes)
    : await WebAssembly.compileStreaming(fetch(wasmUrl));
  const compileMs = performance.now() - compileStart;
  const importsList = WebAssembly.Module.imports(module);

  const host = new WebGPUHost(options.onError ? { onError: options.onError } : {});
  if (options.canvas) {
    host.registerCanvas('gfx-motion-canvas', options.canvas);
  }
  const telemetry = instrumentHost(host);

  const instStart = performance.now();
  const instance = await WebAssembly.instantiate(module, {
    webgpu: host.imports,
    math: {
      sin: Math.sin,
      cos: Math.cos,
      tan: Math.tan,
      hypot: Math.hypot,
    },
  });
  const instantiateMs = performance.now() - instStart;
  host.attach(instance);

  let token = host.call('gfx_motion_create', width, height, useCanvas ? 1 : 0);
  if (!token) throw new Error('gfx_motion_create returned null');

  const slab = new GuardedStagingSlab({
    memory: host.exports.memory,
    getPtr: () => host.call('gfx_motion_slab_ptr', token),
    getCap: () => host.call('gfx_motion_slab_cap', token),
    getGen: () => host.call('gfx_motion_slab_gen', token),
    reserve: minBytes => host.call('gfx_motion_slab_reserve', token, minBytes),
  });

  const lastError = () => {
    if (!token) return '';
    const len = Number(host.call('gfx_motion_copy_error_to_slab', token));
    if (!len) return '';
    return decoder.decode(slab.read(len, 0));
  };

  /**
   * Event-driven non-blocking poll using `host.onWake` + `requestAnimationFrame` fallback.
   * @param {number} targetStatus
   * @param {string} label
   * @param {number} limitMs
   */
  const pollUntil = async (targetStatus, label, limitMs = timeoutMs) => {
    const { promise, resolve, reject } = Promise.withResolvers();
    let stopped = false;
    let rafId = 0;
    const deadline = setTimeout(
      () => finish(new Error(`@silk/gfx-motion ${label} timed out after ${limitMs}ms`)),
      limitMs,
    );
    const finish = err => {
      if (stopped) return;
      stopped = true;
      clearTimeout(deadline);
      if (rafId) cancelAnimationFrame(rafId);
      host.onWake = undefined;
      err ? reject(err) : resolve();
    };
    const step = () => {
      if (stopped) return;
      try {
        const status = host.call('gfx_motion_poll', token);
        if (status === targetStatus) finish();
        else if (status < 0) finish(new Error(lastError() || `@silk/gfx-motion ${label} failed (${status})`));
        else if (status !== 0 && status !== 1) finish(new Error(`Unexpected gfx_motion_poll status ${status}`));
      } catch (err) {
        finish(err);
      }
    };
    const tick = () => {
      step();
      if (!stopped) rafId = requestAnimationFrame(tick);
    };
    host.onWake = step;
    tick();
    await promise;
  };

  const readyStart = performance.now();
  try {
    await pollUntil(1, 'init', timeoutMs);
  } catch (err) {
    if (token) {
      host.call('gfx_motion_dispose', token);
      token = 0;
    }
    throw err;
  }
  const readyMs = performance.now() - readyStart;
  let firstFrameMs = null;

  return {
    slab,
    telemetry,
    host,
    instance,
    imports: importsList,
    metrics: {
      compileMs,
      instantiateMs,
      readyMs,
      get firstFrameMs() { return firstFrameMs; },
      heapBytes: () => heapBytes(instance),
    },
    lastError,

    /**
     * Uploads font bytes + optional fallback family name through `GuardedStagingSlab`.
     * @param {Uint8Array | ArrayBuffer} fontData
     * @param {string} [fallbackName]
     */
    addFont(fontData, fallbackName = '') {
      const bytes = fontData instanceof Uint8Array ? fontData : new Uint8Array(fontData);
      const fb = fallbackName ? encoder.encode(fallbackName) : new Uint8Array(0);
      slab.reserve(bytes.byteLength + fb.byteLength);
      slab.write(bytes, 0);
      if (fb.byteLength > 0) slab.write(fb, bytes.byteLength);
      const res = host.call('gfx_motion_add_font', token, bytes.byteLength, bytes.byteLength, fb.byteLength);
      if (res < 0) throw new Error(lastError() || `gfx_motion_add_font failed (${res})`);
    },

    resize(w, h) {
      const res = host.call('gfx_motion_resize', token, w >>> 0, h >>> 0);
      if (res < 0) throw new Error(lastError() || `gfx_motion_resize failed (${res})`);
    },

    /**
     * Runs fixture 1 (A), 2 (B), 3 (C), or 4 (live canvas).
     * @param {number} fixtureId
     */
    async runFixture(fixtureId) {
      const t0 = performance.now();
      telemetry.beginFrame();
      const status = host.call('gfx_motion_run_fixture', token, fixtureId >>> 0);
      if (status < 0) {
        telemetry.endFrame();
        throw new Error(lastError() || `gfx_motion_run_fixture(${fixtureId}) failed (${status})`);
      }
      if (status === 0) {
        await pollUntil(2, `fixture-${fixtureId}`, timeoutMs);
      } else if (status !== 2) {
        telemetry.endFrame();
        throw new Error(`Unexpected gfx_motion_run_fixture(${fixtureId}) status ${status}`);
      }
      const frame = telemetry.endFrame();
      const elapsed = performance.now() - t0;
      if (firstFrameMs === null) firstFrameMs = elapsed;
      return { elapsedMs: elapsed, ...frame };
    },

    /**
     * Renders one live frame of the M3 3D PBR Studio + Shadows + Bloom + Animated glTF scene.
     * @param {number} timeSec
     * @param {{ shadows?: boolean, bloom?: boolean, agx?: boolean, fxaa?: boolean }} [opts]
     */
    renderPbrDemo(timeSec, opts = {}) {
      if (!token) throw new Error('Disposed @silk/gfx-motion instance');
      const shadows = opts.shadows ?? true;
      const bloom = opts.bloom ?? true;
      const agx = opts.agx ?? true;
      const fxaa = opts.fxaa ?? true;
      const flags = (shadows ? 1 : 0) | (bloom ? 2 : 0) | (agx ? 4 : 0) | (fxaa ? 8 : 0);
      const t0 = performance.now();
      telemetry.beginFrame();
      const status = host.call('gfx_motion_render_pbr_demo', token, Number(timeSec), flags >>> 0);
      const frame = telemetry.endFrame();
      if (status < 0) {
        throw new Error(lastError() || `gfx_motion_render_pbr_demo failed (${status})`);
      }
      const elapsed = performance.now() - t0;
      if (firstFrameMs === null) firstFrameMs = elapsed;
      return { elapsedMs: elapsed, ...frame };
    },

    isLost() {
      return host.call('gfx_motion_is_lost', token) !== 0;
    },

    deviceGen() {
      return BigInt(host.call('gfx_motion_device_gen', token));
    },

    async dispose() {
      const disposed = token ? host.call('gfx_motion_dispose', token) : 0;
      token = 0;
      const settled = Promise.withResolvers();
      setTimeout(settled.resolve, 0);
      await settled.promise;
      if (disposed !== 0) {
        throw new Error(`gfx_motion_dispose returned ${disposed} (handle leak or error)`);
      }
      host.assertClean();
      return {
        liveHandles: host.table.size,
        pendingCallbacks: host.pending.size,
        allocations: host.allocations.size,
      };
    },
  };
}
