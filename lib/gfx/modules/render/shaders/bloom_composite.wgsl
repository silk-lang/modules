struct BloomUniforms {
  threshold: f32,
  intensity: f32,
  dirX: f32,
  dirY: f32,
}

@group(0) @binding(0) var hdrTex: texture_2d<f32>;
@group(0) @binding(1) var bloomTex: texture_2d<f32>;
@group(0) @binding(2) var texSampler: sampler;
@group(0) @binding(3) var<uniform> params: BloomUniforms;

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
  let hdr = textureSample(hdrTex, texSampler, input.uv);
  let bloom = textureSample(bloomTex, texSampler, input.uv).rgb;
  return vec4<f32>(hdr.rgb + bloom * params.intensity, hdr.a);
}
