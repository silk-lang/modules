struct FxaaUniforms {
  invWidth: f32,
  invHeight: f32,
  edgeThreshold: f32,
  edgeThresholdMin: f32,
}

@group(0) @binding(0) var srgbTex: texture_2d<f32>;
@group(0) @binding(1) var texSampler: sampler;
@group(0) @binding(2) var<uniform> params: FxaaUniforms;

struct VsOut {
  @builtin(position) clipPos: vec4<f32>,
  @location(0) uv: vec2<f32>,
}

@vertex
fn vs(@builtin(vertex_index) vid: u32) -> VsOut {
  let u = f32((vid << 1u) & 2u);
  let v = f32(vid & 2u);
  var out: VsOut;
  out.clipPos = vec4<f32>(u * 2.0 - 1.0, 1.0 - v * 2.0, 0.0, 1.0);
  out.uv = vec2<f32>(u, v);
  return out;
}

fn luma(rgb: vec3<f32>) -> f32 {
  return dot(rgb, vec3<f32>(0.299, 0.587, 0.114));
}

@fragment
fn fs(input: VsOut) -> @location(0) vec4<f32> {
  let stepUv = vec2<f32>(params.invWidth, params.invHeight);
  let center = textureSampleLevel(srgbTex, texSampler, input.uv, 0.0);
  let rgbNW = textureSampleLevel(srgbTex, texSampler, input.uv + vec2<f32>(-1.0, -1.0) * stepUv, 0.0).rgb;
  let rgbNE = textureSampleLevel(srgbTex, texSampler, input.uv + vec2<f32>( 1.0, -1.0) * stepUv, 0.0).rgb;
  let rgbSW = textureSampleLevel(srgbTex, texSampler, input.uv + vec2<f32>(-1.0,  1.0) * stepUv, 0.0).rgb;
  let rgbSE = textureSampleLevel(srgbTex, texSampler, input.uv + vec2<f32>( 1.0,  1.0) * stepUv, 0.0).rgb;

  let lumaM = luma(center.rgb);
  let lumaNW = luma(rgbNW);
  let lumaNE = luma(rgbNE);
  let lumaSW = luma(rgbSW);
  let lumaSE = luma(rgbSE);

  let lumaMin = min(lumaM, min(min(lumaNW, lumaNE), min(lumaSW, lumaSE)));
  let lumaMax = max(lumaM, max(max(lumaNW, lumaNE), max(lumaSW, lumaSE)));
  let range = lumaMax - lumaMin;

  if range < max(params.edgeThresholdMin, lumaMax * params.edgeThreshold) {
    return center;
  }

  let dirRaw = vec2<f32>(
    -((lumaNW + lumaNE) - (lumaSW + lumaSE)),
    (lumaNW + lumaSW) - (lumaNE + lumaSE),
  );
  let dirReduce = max((lumaNW + lumaNE + lumaSW + lumaSE) * 0.03125, 0.0078125);
  let rcpDirMin = 1.0 / (min(abs(dirRaw.x), abs(dirRaw.y)) + dirReduce);
  let dir = clamp(dirRaw * rcpDirMin, vec2<f32>(-8.0), vec2<f32>(8.0)) * stepUv;

  let rgbA = 0.5 * (
    textureSampleLevel(srgbTex, texSampler, input.uv + dir * (1.0 / 3.0 - 0.5), 0.0).rgb +
    textureSampleLevel(srgbTex, texSampler, input.uv + dir * (2.0 / 3.0 - 0.5), 0.0).rgb
  );
  let rgbB = rgbA * 0.5 + 0.25 * (
    textureSampleLevel(srgbTex, texSampler, input.uv + dir * -0.5, 0.0).rgb +
    textureSampleLevel(srgbTex, texSampler, input.uv + dir *  0.5, 0.0).rgb
  );
  let lumaB = luma(rgbB);
  let finalRgb = select(rgbB, rgbA, lumaB < lumaMin || lumaB > lumaMax);
  return vec4<f32>(finalRgb, center.a);
}
