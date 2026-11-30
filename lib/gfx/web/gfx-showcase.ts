// This TypeScript module deliberately uses only ECMAScript syntax so browsers load it
// directly without a bundler.

import { WebGPUHost } from '/webgpu/host.ts';
import { GuardedStagingSlab } from './slab.ts';
import { heapBytes, instrumentHost } from './telemetry.ts';

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/**
 * Loads and instantiates the flagship `@silk/gfx-showcase` WebGPU WASM reactor (`SILK // LUMINA`).
 *
 * @param {{
 *   wasmUrl?: string,
 *   canvas: HTMLCanvasElement | OffscreenCanvas,
 *   width?: number,
 *   height?: number,
 *   timeoutMs?: number,
 *   onError?: (err: unknown) => void,
 * }} options
 */
export async function createGfxShowcase(options) {
  const wasmUrl = options.wasmUrl ?? '/dist/gfx-showcase.wasm';
  const width = options.width ?? 1280;
  const height = options.height ?? 720;
  const timeoutMs = options.timeoutMs ?? 30000;

  const compileStart = performance.now();
  const res = await fetch(wasmUrl);
  if (!res.ok) throw new Error(`Failed to fetch ${wasmUrl} (${res.status})`);
  const wasmBytes = await res.arrayBuffer();
  const rawBytes = wasmBytes.byteLength;
  const module = await WebAssembly.compile(wasmBytes);
  const compileMs = performance.now() - compileStart;
  const importsList = WebAssembly.Module.imports(module);

  const host = new WebGPUHost(options.onError ? { onError: options.onError } : {});
  host.registerCanvas('gfx-showcase-canvas', options.canvas);
  const telemetry = instrumentHost(host);

  const instStart = performance.now();
  const instance = await WebAssembly.instantiate(module, {
    webgpu: host.imports,
    math: {
      sin: Math.sin,
      cos: Math.cos,
      tan: Math.tan,
      hypot: Math.hypot,
      pow: Math.pow,
      exp: Math.exp,
      log: Math.log,
      atan2: Math.atan2,
      acos: Math.acos,
      asin: Math.asin,
    },
  });
  const instantiateMs = performance.now() - instStart;
  host.attach(instance);

  let token = host.call('gfx_showcase_create', width >>> 0, height >>> 0);
  if (!token) throw new Error('gfx_showcase_create returned null');

  const slab = new GuardedStagingSlab({
    memory: host.exports.memory,
    getPtr: () => host.call('gfx_showcase_slab_ptr', token),
    getCap: () => host.call('gfx_showcase_slab_cap', token),
    getGen: () => host.call('gfx_showcase_slab_gen', token),
    reserve: minBytes => host.call('gfx_showcase_slab_reserve', token, minBytes),
  });

  const lastError = () => {
    if (!token) return '';
    const len = Number(host.call('gfx_showcase_copy_error_to_slab', token));
    if (!len) return '';
    return decoder.decode(slab.read(len, 0));
  };

  const pollUntil = async (targetStatus, label, limitMs = timeoutMs) => {
    const { promise, resolve, reject } = Promise.withResolvers();
    let stopped = false;
    let rafId = 0;
    const deadline = setTimeout(
      () => finish(new Error(`@silk/gfx-showcase ${label} timed out after ${limitMs}ms`)),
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
        const status = host.call('gfx_showcase_poll', token);
        if (status === targetStatus) finish();
        else if (status < 0) finish(new Error(lastError() || `@silk/gfx-showcase ${label} failed (${status})`));
        else if (status !== 0 && status !== 1) finish(new Error(`Unexpected gfx_showcase_poll status ${status}`));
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
      host.call('gfx_showcase_dispose', token);
      token = 0;
    }
    throw err;
  }
  const readyMs = performance.now() - readyStart;

  return {
    slab,
    host,
    telemetry,
    imports: importsList,
    metrics: {
      rawBytes,
      compileMs,
      instantiateMs,
      readyMs,
      heapBytes: () => heapBytes(instance),
    },
    lastError,

    /**
     * Uploads variable font bytes into WASM and builds the initial beveled `"SILK"` 3D sculpture.
     * @param {Uint8Array | ArrayBuffer} fontData
     */
    setFont(fontData) {
      if (!token) throw new Error('Disposed @silk/gfx-showcase');
      const bytes = fontData instanceof Uint8Array ? fontData : new Uint8Array(fontData);
      slab.reserve(bytes.byteLength);
      slab.write(bytes, 0);
      const triCount = host.call('gfx_showcase_set_font', token, bytes.byteLength);
      if (triCount < 0) throw new Error(lastError() || `gfx_showcase_set_font failed (${triCount})`);
      return Number(triCount);
    },

    /**
     * Live-extrudes `text` using variable font axis `wght` plus beveled 3D depth/chamfer parameters.
     * @param {string} text
     * @param {number} [weight]
     * @param {number} [depth]
     * @param {number} [bevel]
     */
    setText(text, weight = 740, depth = 0.24, bevel = 0.024) {
      if (!token) throw new Error('Disposed @silk/gfx-showcase');
      const clean = (text || 'SILK').slice(0, 18);
      const bytes = encoder.encode(clean);
      slab.reserve(bytes.byteLength);
      slab.write(bytes, 0);
      const triCount = host.call(
        'gfx_showcase_set_text',
        token,
        bytes.byteLength,
        Number(weight),
        Number(depth),
        Number(bevel),
      );
      if (triCount < 0) throw new Error(lastError() || `gfx_showcase_set_text failed (${triCount})`);
      return Number(triCount);
    },

    /**
     * Recompiles the live `gfx-shader-graph` Prism Orb WGSL pipeline and returns generated WGSL source.
     * @param {number} fresnelPow
     * @param {number} pulseSpeed
     * @param {number} moodId
     */
    updateShaderGraph(fresnelPow, pulseSpeed, moodId) {
      if (!token) throw new Error('Disposed @silk/gfx-showcase');
      const byteLen = host.call(
        'gfx_showcase_update_shader_graph',
        token,
        Number(fresnelPow),
        Number(pulseSpeed),
        moodId >>> 0,
      );
      if (byteLen < 0) throw new Error(lastError() || `gfx_showcase_update_shader_graph failed (${byteLen})`);
      return {
        wgslBytes: Number(byteLen),
        wgsl: this.getGeneratedWgsl(),
      };
    },

    getGeneratedWgsl() {
      if (!token) return '';
      const len = Number(host.call('gfx_showcase_copy_wgsl_to_slab', token));
      if (!len) return '';
      return decoder.decode(slab.read(len, 0));
    },

    resize(w, h) {
      if (!token) return;
      const resCode = host.call('gfx_showcase_resize', token, w >>> 0, h >>> 0);
      if (resCode < 0) throw new Error(lastError() || `gfx_showcase_resize failed (${resCode})`);
    },

    /**
     * Renders one full-frame pass graph (`PhysicalRenderer` -> `SkyDome` + `ShaderGraph` -> `GTAO` -> `DoF` -> `Bloom` -> `ToneMap` -> `SMAA` -> `Present`).
     * @param {{
     *   timeSec: number,
     *   camYaw: number,
     *   camPitch: number,
     *   camDist: number,
     *   camTargetY?: number,
     *   moodId?: number,
     *   shadows?: boolean,
     *   clustered?: boolean,
     *   gtao?: boolean,
     *   dof?: boolean,
     *   bloom?: boolean,
     *   smaa?: boolean,
     *   agx?: boolean,
     *   exposure?: number,
     *   bloomIntensity?: number,
     *   focusDist?: number,
     *   dofBlur?: number,
     * }} opts
     */
    render(opts) {
      if (!token) throw new Error('Disposed @silk/gfx-showcase');
      const flags =
        ((opts.shadows ?? true) ? 1 : 0) |
        ((opts.clustered ?? true) ? 2 : 0) |
        ((opts.gtao ?? true) ? 4 : 0) |
        ((opts.dof ?? true) ? 8 : 0) |
        ((opts.bloom ?? true) ? 16 : 0) |
        ((opts.smaa ?? true) ? 32 : 0) |
        ((opts.agx ?? true) ? 64 : 0);
      const t0 = performance.now();
      telemetry.beginFrame();
      const status = host.call(
        'gfx_showcase_render',
        token,
        Number(opts.timeSec ?? 0),
        Number(opts.camYaw ?? 0.35),
        Number(opts.camPitch ?? 0.28),
        Number(opts.camDist ?? 5.4),
        Number(opts.camTargetY ?? 1.05),
        (opts.moodId ?? 0) >>> 0,
        flags >>> 0,
        Number(opts.exposure ?? 1.08),
        Number(opts.bloomIntensity ?? 0.52),
        Number(opts.focusDist ?? 5.3),
        Number(opts.dofBlur ?? 8.5),
      );
      const frame = telemetry.endFrame();
      if (status < 0) {
        throw new Error(lastError() || `gfx_showcase_render failed (${status})`);
      }
      return { elapsedMs: performance.now() - t0, ...frame };
    },

    async dispose() {
      const disposed = token ? host.call('gfx_showcase_dispose', token) : 0;
      token = 0;
      const settled = Promise.withResolvers();
      setTimeout(settled.resolve, 0);
      await settled.promise;
      if (disposed !== 0) {
        throw new Error(`gfx_showcase_dispose returned ${disposed} (handle leak or error)`);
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
