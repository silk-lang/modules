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
  let hdr = max(textureSample(srcTex, srcSampler, input.uv).rgb, vec3<f32>(0.0));
  let brightness = max(hdr.r, max(hdr.g, hdr.b));
  let knee = max(params.threshold * 0.25, 0.05);
  let soft = clamp(brightness - params.threshold + knee, 0.0, 2.0 * knee);
  let softContrib = (soft * soft) / max(4.0 * knee, 0.0001);
  let contrib = max(brightness - params.threshold, softContrib) / max(brightness, 0.0001);
  return vec4<f32>(hdr * max(contrib, 0.0), 1.0);
}
