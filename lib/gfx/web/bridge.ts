// This TypeScript module deliberately uses only ECMAScript syntax so browsers load it
// directly without a bundler.

/**
 * Copies a rendered HTMLCanvasElement or OffscreenCanvas frame into a destination WebGPU texture
 * (which must include `GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT`).
 *
 * @param {GPUQueue} queue
 * @param {HTMLCanvasElement | OffscreenCanvas} source
 * @param {GPUTexture} destination
 * @param {number} [width]
 * @param {number} [height]
 */
export function copyExternalCanvasToTexture(queue, source, destination, width = undefined, height = undefined) {
  const copyWidth = width ?? source.width;
  const copyHeight = height ?? source.height;
  queue.copyExternalImageToTexture(
    { source, flipY: false },
    { texture: destination, premultipliedAlpha: true },
    { width: copyWidth, height: copyHeight },
  );
}

/**
 * Browser compositor bridge mirroring native `gfx-ui-bridge` transport selection:
 * copies rendered canvas frames across WebGPU devices via `queue.copyExternalImageToTexture`,
 * or blits into a 2D canvas context when no target GPUDevice/queue is provided.
 */
export class GfxBrowserBridge {
  /**
   * @param {HTMLCanvasElement | OffscreenCanvas} sourceCanvas
   * @param {GPUDevice} [targetDevice]
   */
  constructor(sourceCanvas, targetDevice = undefined) {
    /** @type {HTMLCanvasElement | OffscreenCanvas} */
    this.sourceCanvas = sourceCanvas;
    /** @type {GPUDevice | undefined} */
    this.targetDevice = targetDevice;
    /** @type {'copyExternalImageToTexture' | 'canvas2d-fallback'} */
    this.transport = targetDevice ? 'copyExternalImageToTexture' : 'canvas2d-fallback';
  }

  /**
   * Presents `this.sourceCanvas` into `destination` on `this.targetDevice.queue`.
   *
   * @param {GPUTexture} destination
   */
  presentToTexture(destination) {
    if (!this.targetDevice) {
      throw new Error('GfxBrowserBridge has no target GPUDevice for presentToTexture()');
    }
    copyExternalCanvasToTexture(this.targetDevice.queue, this.sourceCanvas, destination);
  }

  /**
   * Fallback 2D presentation path blitting `this.sourceCanvas` onto a 2D canvas context.
   *
   * @param {CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D} ctx
   */
  presentTo2D(ctx) {
    const w = this.sourceCanvas.width;
    const h = this.sourceCanvas.height;
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(this.sourceCanvas, 0, 0);
  }
}
