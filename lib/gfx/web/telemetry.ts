// This TypeScript module deliberately uses only ECMAScript syntax so browsers load it
// directly without a bundler.

/**
 * Instruments `WebGPUHost.invoke` to record total and per-frame WebGPU call counts and
 * queue upload bytes (`wgpuQueueWriteBuffer` + `wgpuQueueWriteTexture`).
 *
 * @param {{ invoke: Function }} host
 */
export function instrumentHost(host) {
  const originalInvoke = host.invoke.bind(host);
  let totalCalls = 0;
  let totalUploadBytes = 0;
  /** @type {Record<string, number>} */
  const totalByOp = Object.create(null);
  let frameActive = false;
  let frameCalls = 0;
  let frameUploadBytes = 0;
  /** @type {Record<string, number>} */
  let frameByOp = Object.create(null);

  host.invoke = (fn, incoming) => {
    const name = fn?.name ?? 'unknown';
    let upload = 0;
    if (name === 'wgpuQueueWriteBuffer') {
      upload = Number(incoming[4] ?? 0);
    } else if (name === 'wgpuQueueWriteTexture') {
      upload = Number(incoming[3] ?? 0);
    }
    totalCalls += 1;
    totalUploadBytes += upload;
    totalByOp[name] = (totalByOp[name] ?? 0) + 1;
    if (frameActive) {
      frameCalls += 1;
      frameUploadBytes += upload;
      frameByOp[name] = (frameByOp[name] ?? 0) + 1;
    }
    return originalInvoke(fn, incoming);
  };

  return {
    beginFrame() {
      frameActive = true;
      frameCalls = 0;
      frameUploadBytes = 0;
      frameByOp = Object.create(null);
    },
    endFrame() {
      frameActive = false;
      return {
        calls: frameCalls,
        uploadBytes: frameUploadBytes,
        byOp: { ...frameByOp },
      };
    },
    totals() {
      return {
        calls: totalCalls,
        uploadBytes: totalUploadBytes,
        byOp: { ...totalByOp },
      };
    },
  };
}

/**
 * Returns linear WebAssembly heap size in bytes.
 * @param {WebAssembly.Instance} instance
 * @returns {number}
 */
export function heapBytes(instance) {
  const mem = instance?.exports?.memory;
  return mem instanceof WebAssembly.Memory ? mem.buffer.byteLength : 0;
}
