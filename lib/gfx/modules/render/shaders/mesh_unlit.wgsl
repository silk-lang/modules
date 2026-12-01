struct FrameUniforms {
  viewProj: mat4x4<f32>,
  model: mat4x4<f32>,
  tint: vec4<f32>,
}

@group(0) @binding(0) var<uniform> frame: FrameUniforms;
@group(0) @binding(1) var colorTex: texture_2d<f32>;
@group(0) @binding(2) var colorSampler: sampler;

struct VsIn {
  @location(0) pos: vec3<f32>,
  @location(1) uv: vec2<f32>,
}

struct VsOut {
  @builtin(position) clipPos: vec4<f32>,
  @location(0) uv: vec2<f32>,
}

@vertex
fn vs(input: VsIn) -> VsOut {
  var out: VsOut;
  let worldPos = frame.model * vec4<f32>(input.pos, 1.0);
  out.clipPos = frame.viewProj * worldPos;
  out.uv = input.uv;
  return out;
}

@fragment
fn fs(input: VsOut) -> @location(0) vec4<f32> {
  let sampled = textureSample(colorTex, colorSampler, input.uv);
  return sampled * frame.tint;
}
