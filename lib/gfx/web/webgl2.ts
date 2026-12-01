// Standalone WebGL2 SDR compatibility mini-renderer in pure ECMAScript + JSDoc so
// browsers load it directly without a bundler. Implements hand-written GLSL ES 3.00
// pipelines for 2D sprites, atlas text, and basic 3D meshes, and throws
// `UnsupportedOnBackendError` for storage buffers, compute, `ui_renderer`,
// `gpu_scene`, HDR targets, PBR, and post-FX passes.

/**
 * Thrown whenever a feature requiring WebGPU (storage buffers, compute shaders,
 * `ui_renderer`, `gpu_scene`, HDR render targets, or PBR/post-FX) is invoked on
 * the WebGL2 SDR fallback backend.
 */
export class UnsupportedOnBackendError extends Error {
  /** @param {string} feature */
  constructor(feature) {
    super(`Feature '${feature}' is UnsupportedOnBackend for 'webgl2-sdr'`);
    this.name = 'UnsupportedOnBackendError';
    /** @type {'UnsupportedOnBackend'} */
    this.code = 'UnsupportedOnBackend';
    /** @type {'webgl2-sdr'} */
    this.backend = 'webgl2-sdr';
    /** @type {string} */
    this.feature = feature;
  }
}

const FONT_5X7 = {
  ' ': [0x00, 0x00, 0x00, 0x00, 0x00],
  '!': [0x00, 0x00, 0x5f, 0x00, 0x00],
  '-': [0x08, 0x08, 0x08, 0x08, 0x08],
  '.': [0x00, 0x60, 0x60, 0x00, 0x00],
  ':': [0x00, 0x36, 0x36, 0x00, 0x00],
  '/': [0x20, 0x10, 0x08, 0x04, 0x02],
  '0': [0x3e, 0x51, 0x49, 0x45, 0x3e],
  '1': [0x00, 0x42, 0x7f, 0x40, 0x00],
  '2': [0x42, 0x61, 0x51, 0x49, 0x46],
  '3': [0x21, 0x41, 0x45, 0x4b, 0x31],
  '4': [0x18, 0x14, 0x12, 0x7f, 0x10],
  '5': [0x27, 0x45, 0x45, 0x45, 0x39],
  '6': [0x3c, 0x4a, 0x49, 0x49, 0x30],
  '7': [0x01, 0x71, 0x09, 0x05, 0x03],
  '8': [0x36, 0x49, 0x49, 0x49, 0x36],
  '9': [0x06, 0x49, 0x49, 0x29, 0x1e],
  'A': [0x7e, 0x11, 0x11, 0x11, 0x7e],
  'B': [0x7f, 0x49, 0x49, 0x49, 0x36],
  'C': [0x3e, 0x41, 0x41, 0x41, 0x22],
  'D': [0x7f, 0x41, 0x41, 0x22, 0x1c],
  'E': [0x7f, 0x49, 0x49, 0x49, 0x41],
  'F': [0x7f, 0x09, 0x09, 0x09, 0x01],
  'G': [0x3e, 0x41, 0x49, 0x49, 0x7a],
  'H': [0x7f, 0x08, 0x08, 0x08, 0x7f],
  'I': [0x00, 0x41, 0x7f, 0x41, 0x00],
  'K': [0x7f, 0x08, 0x14, 0x22, 0x41],
  'L': [0x7f, 0x40, 0x40, 0x40, 0x40],
  'M': [0x7f, 0x02, 0x0c, 0x02, 0x7f],
  'N': [0x7f, 0x04, 0x08, 0x10, 0x7f],
  'O': [0x3e, 0x41, 0x41, 0x41, 0x3e],
  'P': [0x7f, 0x09, 0x09, 0x09, 0x06],
  'R': [0x7f, 0x09, 0x19, 0x29, 0x46],
  'S': [0x46, 0x49, 0x49, 0x49, 0x31],
  'T': [0x01, 0x01, 0x7f, 0x01, 0x01],
  'U': [0x3f, 0x40, 0x40, 0x40, 0x3f],
  'W': [0x3f, 0x40, 0x38, 0x40, 0x3f],
  'X': [0x63, 0x14, 0x08, 0x14, 0x63],
  'Y': [0x07, 0x08, 0x70, 0x08, 0x07],
};

/**
 * Generates an R8 bitmap glyph atlas from a compact 5x7 ASCII glyph table and
 * provides `layoutText(text, x, y, scale, color)` producing instanced glyph quads.
 */
export function createAsciiBitmapAtlas() {
  const keys = Object.keys(FONT_5X7);
  const cols = 16;
  const rows = Math.ceil(keys.length / cols);
  const cellW = 8;
  const cellH = 8;
  const width = cols * cellW;
  const height = rows * cellH;
  const data = new Uint8Array(width * height);
  /** @type {Map<string, [number, number, number, number]>} */
  const uvs = new Map();

  for (let gi = 0; gi < keys.length; gi += 1) {
    const ch = keys[gi];
    const col = gi % cols;
    const row = Math.floor(gi / cols);
    const ox = col * cellW + 1;
    const oy = row * cellH;
    const bitmap = FONT_5X7[ch];
    for (let cx = 0; cx < 5; cx += 1) {
      const colBits = bitmap[cx];
      for (let cy = 0; cy < 7; cy += 1) {
        if ((colBits >> cy) & 1) {
          data[(oy + cy) * width + (ox + cx)] = 255;
        }
      }
    }
    uvs.set(ch, [
      ox / width,
      oy / height,
      (ox + 5) / width,
      (oy + 7) / height,
    ]);
  }

  return {
    width,
    height,
    data,
    format: /** @type {'r8'} */ ('r8'),
    glyphWidth: 5,
    glyphHeight: 7,
    /**
     * @param {string} text
     * @param {number} x
     * @param {number} y
     * @param {number} [scale]
     * @param {[number, number, number, number]} [color]
     */
    layoutText(text, x, y, scale = 1, color = [1, 1, 1, 1]) {
      const upper = text.toUpperCase();
      const glyphs = [];
      let penX = x;
      const w = 5 * scale;
      const h = 7 * scale;
      const advance = 6 * scale;
      for (let i = 0; i < upper.length; i += 1) {
        const ch = upper[i];
        const uvRect = uvs.get(ch) ?? uvs.get(' ') ?? [0, 0, 0, 0];
        if (ch !== ' ') {
          glyphs.push({
            rect: [penX, y, w, h],
            uvRect,
            color,
          });
        }
        penX += advance;
      }
      return glyphs;
    },
  };
}

const MESH_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec2 aUv;
uniform mat4 uViewProj;
uniform mat4 uModel;
out vec2 vUv;
void main() {
  vec4 worldPos = uModel * vec4(aPos, 1.0);
  vec4 clip = uViewProj * worldPos;
  // Remap WebGPU [0, 1] clip depth into WebGL [-1, 1] NDC depth.
  gl_Position = vec4(clip.x, clip.y, clip.z * 2.0 - clip.w, clip.w);
  vUv = aUv;
}
`;

const MESH_FS = `#version 300 es
precision highp float;
in vec2 vUv;
uniform vec4 uTint;
uniform sampler2D uTex;
out vec4 outColor;
void main() {
  vec4 texel = texture(uTex, vUv);
  outColor = texel * uTint;
}
`;

const SPRITE_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec2 aCorner;
layout(location = 1) in vec4 iRect;
layout(location = 2) in vec4 iUvRect;
layout(location = 3) in vec4 iColor;
uniform vec2 uViewport;
out vec2 vUv;
out vec4 vColor;
void main() {
  vec2 px = vec2(iRect.x + aCorner.x * iRect.z, iRect.y + aCorner.y * iRect.w);
  vec2 ndc = vec2(
    (px.x / max(uViewport.x, 1.0)) * 2.0 - 1.0,
    1.0 - (px.y / max(uViewport.y, 1.0)) * 2.0
  );
  gl_Position = vec4(ndc, 0.0, 1.0);
  vUv = vec2(mix(iUvRect.x, iUvRect.z, aCorner.x), mix(iUvRect.y, iUvRect.w, aCorner.y));
  vColor = iColor;
}
`;

const SPRITE_FS = `#version 300 es
precision highp float;
in vec2 vUv;
in vec4 vColor;
uniform sampler2D uTex;
out vec4 outColor;
void main() {
  vec4 texel = texture(uTex, vUv);
  vec4 tint = vec4(vColor.rgb * vColor.a, vColor.a);
  outColor = texel * tint;
}
`;

const ATLAS_TEXT_FS = `#version 300 es
precision highp float;
in vec2 vUv;
in vec4 vColor;
uniform sampler2D uAtlas;
uniform float uAlphaOnly;
out vec4 outColor;
void main() {
  vec4 sampleVal = texture(uAtlas, vUv);
  vec4 glyph = mix(sampleVal, vec4(1.0, 1.0, 1.0, sampleVal.r), uAlphaOnly);
  vec4 tint = vec4(vColor.rgb * vColor.a, vColor.a);
  outColor = glyph * tint;
}
`;

/**
 * @param {WebGL2RenderingContext} gl
 * @param {number} type
 * @param {string} source
 */
function compileShader(gl, type, source) {
  const shader = gl.createShader(type);
  if (!shader) throw new Error('WebGL2 createShader returned null');
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const info = gl.getShaderInfoLog(shader) || 'Unknown GLSL compile error';
    gl.deleteShader(shader);
    throw new Error(`WebGL2 shader compile failed: ${info}`);
  }
  return shader;
}

/**
 * @param {WebGL2RenderingContext} gl
 * @param {string} vsSrc
 * @param {string} fsSrc
 */
function linkProgram(gl, vsSrc, fsSrc) {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc);
  const prog = gl.createProgram();
  if (!prog) throw new Error('WebGL2 createProgram returned null');
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    const info = gl.getProgramInfoLog(prog) || 'Unknown GLSL link error';
    gl.deleteProgram(prog);
    throw new Error(`WebGL2 program link failed: ${info}`);
  }
  return prog;
}

const UNSUPPORTED_PASSES = new Set([
  'ShadowDepth',
  'CascadeShadowDepth',
  'Pbr3D',
  'PhysicalPbr3D',
  'Bloom',
  'ToneMap',
  'ToneMapToPremulSrgb',
  'ToneMapAgxToPremulSrgb',
  'Fxaa',
  'Gtao',
  'Dof',
  'Smaa',
  'LinearizePremulSrgbUi',
  'UiEncode',
  'GpuSceneEncode',
  'Compute',
  'ClusterCull',
  'IndirectCull',
]);

/**
 * Creates a standalone WebGL2 SDR compatibility mini-renderer implementing 3D
 * basic meshes, 2D premultiplied sprites, and atlas text with explicit
 * `UnsupportedOnBackendError` guards on WebGPU-only capabilities.
 *
 * @param {HTMLCanvasElement | OffscreenCanvas} canvas
 * @param {{ preserveDrawingBuffer?: boolean }} [options]
 */
export function createWebGl2SdrRenderer(canvas, options = {}) {
  const gl = canvas.getContext('webgl2', {
    alpha: true,
    antialias: false,
    depth: true,
    premultipliedAlpha: true,
    preserveDrawingBuffer: options.preserveDrawingBuffer ?? true,
  });
  if (!gl) {
    throw new Error('WebGL2 context unavailable on target canvas');
  }

  let width = Math.max(1, canvas.width | 0);
  let height = Math.max(1, canvas.height | 0);
  let disposed = false;

  const meshProg = linkProgram(gl, MESH_VS, MESH_FS);
  const spriteProg = linkProgram(gl, SPRITE_VS, SPRITE_FS);
  const textProg = linkProgram(gl, SPRITE_VS, ATLAS_TEXT_FS);

  const meshLoc = {
    viewProj: gl.getUniformLocation(meshProg, 'uViewProj'),
    model: gl.getUniformLocation(meshProg, 'uModel'),
    tint: gl.getUniformLocation(meshProg, 'uTint'),
    tex: gl.getUniformLocation(meshProg, 'uTex'),
  };
  const spriteLoc = {
    viewport: gl.getUniformLocation(spriteProg, 'uViewport'),
    tex: gl.getUniformLocation(spriteProg, 'uTex'),
  };
  const textLoc = {
    viewport: gl.getUniformLocation(textProg, 'uViewport'),
    atlas: gl.getUniformLocation(textProg, 'uAtlas'),
    alphaOnly: gl.getUniformLocation(textProg, 'uAlphaOnly'),
  };

  // Shared unit-quad + dynamic instance VAO for both 2D sprites and atlas text.
  const quadCorners = new Float32Array([
    0, 0,
    1, 0,
    1, 1,
    0, 0,
    1, 1,
    0, 1,
  ]);
  const quadVbo = gl.createBuffer();
  const instVbo = gl.createBuffer();
  const quadVao = gl.createVertexArray();
  gl.bindVertexArray(quadVao);
  gl.bindBuffer(gl.ARRAY_BUFFER, quadVbo);
  gl.bufferData(gl.ARRAY_BUFFER, quadCorners, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 8, 0);
  gl.bindBuffer(gl.ARRAY_BUFFER, instVbo);
  gl.bufferData(gl.ARRAY_BUFFER, 48 * 64, gl.DYNAMIC_DRAW);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 48, 0);
  gl.vertexAttribDivisor(1, 1);
  gl.enableVertexAttribArray(2);
  gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 48, 16);
  gl.vertexAttribDivisor(2, 1);
  gl.enableVertexAttribArray(3);
  gl.vertexAttribPointer(3, 4, gl.FLOAT, false, 48, 32);
  gl.vertexAttribDivisor(3, 1);
  gl.bindVertexArray(null);

  let nextId = 1;
  /** @type {Map<number, { vao: WebGLVertexArrayObject, vbo: WebGLBuffer, ibo: WebGLBuffer, indexCount: number }>} */
  const meshes = new Map();
  /** @type {Map<number, { tex: WebGLTexture, width: number, height: number, alphaOnly: boolean }>} */
  const textures = new Map();

  // Default 1x1 white fallback texture.
  const whiteTex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, whiteTex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([255, 255, 255, 255]));
  gl.bindTexture(gl.TEXTURE_2D, null);

  let frameStats = {
    drawCalls: 0,
    meshDraws: 0,
    spriteInstances: 0,
    glyphInstances: 0,
  };

  function assertAlive() {
    if (disposed) throw new Error('WebGL2 renderer has already been disposed');
  }

  /** @param {Array<{ rect: number[], uvRect: number[], color: number[] }>} items */
  function uploadInstances(items) {
    const packed = new Float32Array(items.length * 12);
    for (let i = 0; i < items.length; i += 1) {
      const it = items[i];
      const o = i * 12;
      packed[o + 0] = it.rect[0];
      packed[o + 1] = it.rect[1];
      packed[o + 2] = it.rect[2];
      packed[o + 3] = it.rect[3];
      packed[o + 4] = it.uvRect[0];
      packed[o + 5] = it.uvRect[1];
      packed[o + 6] = it.uvRect[2];
      packed[o + 7] = it.uvRect[3];
      packed[o + 8] = it.color[0];
      packed[o + 9] = it.color[1];
      packed[o + 10] = it.color[2];
      packed[o + 11] = it.color[3];
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, instVbo);
    gl.bufferData(gl.ARRAY_BUFFER, packed, gl.DYNAMIC_DRAW);
  }

  return {
    backend: /** @type {'webgl2-sdr'} */ ('webgl2-sdr'),
    capabilities: {
      compute: false,
      storageBuffers: false,
      hdrFloatTargets: false,
      uiRenderer: false,
      gpuScene: false,
      pbr: false,
      postFx: false,
    },

    /**
     * @param {number} nextW
     * @param {number} nextH
     */
    resize(nextW, nextH) {
      assertAlive();
      width = Math.max(1, nextW | 0);
      height = Math.max(1, nextH | 0);
      canvas.width = width;
      canvas.height = height;
      gl.viewport(0, 0, width, height);
    },

    /**
     * Uploads an indexed mesh with `[x, y, z, u, v]` 20-byte vertex stride.
     * @param {Float32Array | number[]} vertices
     * @param {Uint32Array | number[]} indices
     */
    createMesh(vertices, indices) {
      assertAlive();
      const vArr = vertices instanceof Float32Array ? vertices : new Float32Array(vertices);
      const iArr = indices instanceof Uint32Array ? indices : new Uint32Array(indices);
      const vao = gl.createVertexArray();
      const vbo = gl.createBuffer();
      const ibo = gl.createBuffer();
      if (!vao || !vbo || !ibo) throw new Error('WebGL2 buffer/VAO allocation failed');
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      gl.bufferData(gl.ARRAY_BUFFER, vArr, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 20, 0);
      gl.enableVertexAttribArray(1);
      gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 20, 12);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, iArr, gl.STATIC_DRAW);
      gl.bindVertexArray(null);
      const id = nextId++;
      meshes.set(id, { vao, vbo, ibo, indexCount: iArr.length });
      return id;
    },

    /**
     * @param {number} texW
     * @param {number} texH
     * @param {Uint8Array} rgbaBytes
     */
    createTexture(texW, texH, rgbaBytes) {
      assertAlive();
      const tex = gl.createTexture();
      if (!tex) throw new Error('WebGL2 createTexture returned null');
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, texW, texH, 0, gl.RGBA, gl.UNSIGNED_BYTE, rgbaBytes);
      gl.bindTexture(gl.TEXTURE_2D, null);
      const id = nextId++;
      textures.set(id, { tex, width: texW, height: texH, alphaOnly: false });
      return id;
    },

    /**
     * @param {number} atlasW
     * @param {number} atlasH
     * @param {Uint8Array} dataBytes
     * @param {'r8' | 'rgba8'} [format]
     */
    createGlyphAtlas(atlasW, atlasH, dataBytes, format = 'r8') {
      assertAlive();
      const tex = gl.createTexture();
      if (!tex) throw new Error('WebGL2 createGlyphAtlas returned null');
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      const alphaOnly = format === 'r8';
      if (alphaOnly) {
        gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, atlasW, atlasH, 0, gl.RED, gl.UNSIGNED_BYTE, dataBytes);
      } else {
        gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, atlasW, atlasH, 0, gl.RGBA, gl.UNSIGNED_BYTE, dataBytes);
      }
      gl.bindTexture(gl.TEXTURE_2D, null);
      const id = nextId++;
      textures.set(id, { tex, width: atlasW, height: atlasH, alphaOnly });
      return id;
    },

    /** @param {[number, number, number, number]} [clearColor] */
    beginFrame(clearColor = [0, 0, 0, 1]) {
      assertAlive();
      frameStats = { drawCalls: 0, meshDraws: 0, spriteInstances: 0, glyphInstances: 0 };
      gl.viewport(0, 0, width, height);
      gl.clearColor(clearColor[0], clearColor[1], clearColor[2], clearColor[3]);
      gl.clearDepth(1.0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    },

    /**
     * @param {{
     *   mesh: number,
     *   texture?: number,
     *   viewProj: Float32Array | number[],
     *   model: Float32Array | number[],
     *   tint?: [number, number, number, number],
     * }} draw
     */
    drawMesh3D(draw) {
      assertAlive();
      const meshRec = meshes.get(draw.mesh);
      if (!meshRec) throw new Error(`Unknown WebGL2 mesh id ${draw.mesh}`);
      const texRec = draw.texture ? textures.get(draw.texture) : null;
      const tint = draw.tint ?? [1, 1, 1, 1];

      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LEQUAL);
      gl.depthMask(true);
      gl.disable(gl.BLEND);

      gl.useProgram(meshProg);
      gl.uniformMatrix4fv(meshLoc.viewProj, false, draw.viewProj);
      gl.uniformMatrix4fv(meshLoc.model, false, draw.model);
      gl.uniform4f(meshLoc.tint, tint[0], tint[1], tint[2], tint[3]);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, texRec ? texRec.tex : whiteTex);
      gl.uniform1i(meshLoc.tex, 0);

      gl.bindVertexArray(meshRec.vao);
      gl.drawElements(gl.TRIANGLES, meshRec.indexCount, gl.UNSIGNED_INT, 0);
      gl.bindVertexArray(null);

      frameStats.drawCalls += 1;
      frameStats.meshDraws += 1;
    },

    /**
     * @param {Array<{ rect: number[], uvRect: number[], color: number[] }>} instances
     * @param {number} [textureId]
     */
    drawSprites2D(instances, textureId = 0) {
      assertAlive();
      if (!instances || instances.length === 0) return;
      const texRec = textureId ? textures.get(textureId) : null;

      gl.disable(gl.DEPTH_TEST);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

      gl.useProgram(spriteProg);
      gl.uniform2f(spriteLoc.viewport, width, height);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, texRec ? texRec.tex : whiteTex);
      gl.uniform1i(spriteLoc.tex, 0);

      uploadInstances(instances);
      gl.bindVertexArray(quadVao);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, instances.length);
      gl.bindVertexArray(null);

      frameStats.drawCalls += 1;
      frameStats.spriteInstances += instances.length;
    },

    /**
     * @param {Array<{ rect: number[], uvRect: number[], color: number[] }>} glyphs
     * @param {number} atlasId
     */
    drawAtlasText(glyphs, atlasId) {
      assertAlive();
      if (!glyphs || glyphs.length === 0) return;
      const atlasRec = textures.get(atlasId);
      if (!atlasRec) throw new Error(`Unknown WebGL2 atlas texture id ${atlasId}`);

      gl.disable(gl.DEPTH_TEST);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

      gl.useProgram(textProg);
      gl.uniform2f(textLoc.viewport, width, height);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, atlasRec.tex);
      gl.uniform1i(textLoc.atlas, 0);
      gl.uniform1f(textLoc.alphaOnly, atlasRec.alphaOnly ? 1.0 : 0.0);

      uploadInstances(glyphs);
      gl.bindVertexArray(quadVao);
      gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, glyphs.length);
      gl.bindVertexArray(null);

      frameStats.drawCalls += 1;
      frameStats.glyphInstances += glyphs.length;
    },

    endFrame() {
      assertAlive();
      const err = gl.getError();
      if (err !== gl.NO_ERROR) {
        throw new Error(`WebGL2 gl.getError() reported 0x${err.toString(16)}`);
      }
    },

    /**
     * Reads back the SDR framebuffer in top-down RGBA8 layout matching WebGPU readback.
     */
    readPixels() {
      assertAlive();
      const raw = new Uint8Array(width * height * 4);
      gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, raw);
      const flipped = new Uint8Array(width * height * 4);
      const rowBytes = width * 4;
      for (let y = 0; y < height; y += 1) {
        const srcOff = (height - 1 - y) * rowBytes;
        const dstOff = y * rowBytes;
        flipped.set(raw.subarray(srcOff, srcOff + rowBytes), dstOff);
      }
      return flipped;
    },

    stats() {
      const liveResources = disposed ? 0 : (meshes.size + textures.size + 4);
      return {
        backend: 'webgl2-sdr',
        width,
        height,
        drawCalls: frameStats.drawCalls,
        meshDraws: frameStats.meshDraws,
        spriteInstances: frameStats.spriteInstances,
        glyphInstances: frameStats.glyphInstances,
        liveResources,
      };
    },

    // Explicit UnsupportedOnBackend guards for non-SDR WebGPU capabilities:
    createStorageBuffer() {
      throw new UnsupportedOnBackendError('storage-buffer');
    },
    dispatchCompute() {
      throw new UnsupportedOnBackendError('compute-shader');
    },
    encodeUiRenderer() {
      throw new UnsupportedOnBackendError('ui_renderer');
    },
    encodeGpuScene() {
      throw new UnsupportedOnBackendError('gpu_scene');
    },
    beginHdrPass() {
      throw new UnsupportedOnBackendError('hdr-render-target');
    },
    /** @param {string} passKind */
    executePass(passKind) {
      if (UNSUPPORTED_PASSES.has(passKind)) {
        throw new UnsupportedOnBackendError(`pass:${passKind}`);
      }
      if (passKind !== 'Opaque3D' && passKind !== 'Sprites2D' && passKind !== 'AtlasText') {
        throw new UnsupportedOnBackendError(`pass:${passKind}`);
      }
    },

    dispose() {
      if (disposed) return;
      for (const m of meshes.values()) {
        gl.deleteVertexArray(m.vao);
        gl.deleteBuffer(m.vbo);
        gl.deleteBuffer(m.ibo);
      }
      meshes.clear();
      for (const t of textures.values()) {
        gl.deleteTexture(t.tex);
      }
      textures.clear();
      gl.deleteTexture(whiteTex);
      gl.deleteVertexArray(quadVao);
      gl.deleteBuffer(quadVbo);
      gl.deleteBuffer(instVbo);
      gl.deleteProgram(meshProg);
      gl.deleteProgram(spriteProg);
      gl.deleteProgram(textProg);
      disposed = true;
    },
  };
}
