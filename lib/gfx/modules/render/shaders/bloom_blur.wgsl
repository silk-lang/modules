struct BloomUniforms {
  threshold: f32,
  intensity: f32,
  dirX: f32,
  dirY: f32,
}

@group(0) @binding(0) var srcTex: texture_2d<f32>;
@group(0) @binding(1) var srcSampler: sampler;
@group(0) @binding(2) var<uniform> params: BloomUniforms;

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

@fragment
fn fs(input: VsOut) -> @location(0) vec4<f32> {
  let stepUv = vec2<f32>(params.dirX, params.dirY);
  var sum = textureSample(srcTex, srcSampler, input.uv).rgb * 0.2270270;
  sum = sum + textureSample(srcTex, srcSampler, input.uv + stepUv * 1.0).rgb * 0.1945946;
  sum = sum + textureSample(srcTex, srcSampler, input.uv - stepUv * 1.0).rgb * 0.1945946;
  sum = sum + textureSample(srcTex, srcSampler, input.uv + stepUv * 2.0).rgb * 0.1216216;
  sum = sum + textureSample(srcTex, srcSampler, input.uv - stepUv * 2.0).rgb * 0.1216216;
  sum = sum + textureSample(srcTex, srcSampler, input.uv + stepUv * 3.0).rgb * 0.0540541;
  sum = sum + textureSample(srcTex, srcSampler, input.uv - stepUv * 3.0).rgb * 0.0540541;
  sum = sum + textureSample(srcTex, srcSampler, input.uv + stepUv * 4.0).rgb * 0.0162162;
  sum = sum + textureSample(srcTex, srcSampler, input.uv - stepUv * 4.0).rgb * 0.0162162;
  return vec4<f32>(sum, 1.0);
}
