// This TypeScript module deliberately uses only ECMAScript syntax so browsers load it
// directly without a bundler.

import { WebGPUHost } from '/webgpu/host.ts';
import { GuardedStagingSlab } from './slab.ts';
import { heapBytes, instrumentHost } from './telemetry.ts';

const decoder = new TextDecoder();

/**
 * Loads and instantiates `@silk/gfx` core (`ColumnList` -> `RenderView` -> `RenderGraph`,
 * zero UI/font/ICU dependencies).
 *
 * @param {{
 *   wasmUrl?: string,
 *   wasmBytes?: ArrayBuffer | Uint8Array,
 *   width?: number,
 *   height?: number,
 *   useCanvas?: boolean,
 *   timeoutMs?: number,
 *   onError?: (err: unknown) => void,
 * }} [options]
 */
export async function createGfx(options = {}) {
  const wasmUrl = options.wasmUrl ?? '/dist/gfx-core.wasm';
  let curWidth = options.width ?? 128;
  let curHeight = options.height ?? 128;
  const useCanvas = options.useCanvas ?? true;
  const timeoutMs = options.timeoutMs ?? 30000;

  const compileStart = performance.now();
  const module = options.wasmBytes
    ? await WebAssembly.compile(options.wasmBytes)
    : await WebAssembly.compileStreaming(fetch(wasmUrl));
  const compileMs = performance.now() - compileStart;
  const importsList = WebAssembly.Module.imports(module);

  const host = new WebGPUHost(options.onError ? { onError: options.onError } : {});
  const telemetry = instrumentHost(host);

  const instStart = performance.now();
  const instance = await WebAssembly.instantiate(module, {
    webgpu: host.imports,
  });
  const instantiateMs = performance.now() - instStart;
  host.attach(instance);

  let token = host.call('gfx_core_create', curWidth >>> 0, curHeight >>> 0, useCanvas ? 1 : 0);
  if (!token) throw new Error('gfx_core_create returned null');

  const slab = new GuardedStagingSlab({
    memory: host.exports.memory,
    getPtr: () => host.call('gfx_core_slab_ptr', token),
    getCap: () => host.call('gfx_core_slab_cap', token),
    getGen: () => host.call('gfx_core_slab_gen', token),
    reserve: minBytes => host.call('gfx_core_slab_reserve', token, minBytes),
  });

  const lastError = () => {
    if (!token) return '';
    const len = Number(host.call('gfx_core_copy_error_to_slab', token));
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
      () => finish(new Error(`@silk/gfx ${label} timed out after ${limitMs}ms`)),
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
        const status = host.call('gfx_core_poll', token);
        if (status === targetStatus) finish();
        else if (status < 0) finish(new Error(lastError() || `@silk/gfx ${label} failed (${status})`));
        else if (status !== 0 && status !== 1) finish(new Error(`Unexpected gfx_core_poll status ${status}`));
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
      host.call('gfx_core_dispose', token);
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

    resize(w, h) {
      const nextW = w >>> 0;
      const nextH = h >>> 0;
      const res = host.call('gfx_core_resize', token, nextW, nextH);
      if (res < 0) throw new Error(lastError() || `gfx_core_resize failed (${res})`);
      curWidth = nextW;
      curHeight = nextH;
    },

    renderFrame(timeSec = 0) {
      const t0 = performance.now();
      telemetry.beginFrame();
      const status = host.call('gfx_core_render', token, timeSec, 0);
      const frame = telemetry.endFrame();
      if (status < 0) {
        throw new Error(lastError() || `gfx_core_render failed (${status})`);
      }
      const elapsedMs = performance.now() - t0;
      if (firstFrameMs === null) firstFrameMs = elapsedMs;
      return { elapsedMs, ...frame };
    },

    async renderReadback(timeSec = 0) {
      const t0 = performance.now();
      telemetry.beginFrame();
      const status = host.call('gfx_core_render', token, timeSec, 1);
      if (status < 0) {
        telemetry.endFrame();
        throw new Error(lastError() || `gfx_core_render readback start failed (${status})`);
      }
      if (status === 0) {
        await pollUntil(2, 'readback', timeoutMs);
      } else if (status !== 2) {
        telemetry.endFrame();
        throw new Error(`Unexpected gfx_core_render readback status ${status}`);
      }
      const len = Number(host.call('gfx_core_readback_len', token));
      const pixels = slab.read(len, 0);
      const frame = telemetry.endFrame();
      const elapsedMs = performance.now() - t0;
      if (firstFrameMs === null) firstFrameMs = elapsedMs;
      return {
        width: curWidth,
        height: curHeight,
        pixels,
        elapsedMs,
        ...frame,
      };
    },

    triggerValidationError() {
      const res = host.call('gfx_core_trigger_validation_error', token);
      if (res < 0) throw new Error(lastError() || `gfx_core_trigger_validation_error failed (${res})`);
    },

    simulateLoss() {
      const res = host.call('gfx_core_simulate_loss', token);
      if (res < 0) throw new Error(lastError() || `gfx_core_simulate_loss failed (${res})`);
    },

    async recreate() {
      const res = host.call('gfx_core_recreate', token);
      if (res < 0) throw new Error(lastError() || `gfx_core_recreate failed (${res})`);
      await pollUntil(1, 'recreate', timeoutMs);
    },

    checkStaleHandle() {
      return host.call('gfx_core_check_stale_handle', token) === 1;
    },

    isLost() {
      return host.call('gfx_core_is_lost', token) !== 0;
    },

    deviceGen() {
      return BigInt(host.call('gfx_core_device_gen', token));
    },

    async dispose() {
      const disposed = token ? host.call('gfx_core_dispose', token) : 0;
      token = 0;
      const settled = Promise.withResolvers();
      setTimeout(settled.resolve, 0);
      await settled.promise;
      if (disposed !== 0) {
        throw new Error(`gfx_core_dispose returned ${disposed} (handle leak or unexpected loss)`);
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
