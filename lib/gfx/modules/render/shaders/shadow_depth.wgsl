struct ShadowUniforms {
  lightViewProj: mat4x4<f32>,
  model: mat4x4<f32>,
}

@group(0) @binding(0) var<uniform> u: ShadowUniforms;

struct VsIn {
  @location(0) pos: vec3<f32>,
}

@vertex
fn vs(input: VsIn) -> @builtin(position) vec4<f32> {
  return u.lightViewProj * (u.model * vec4<f32>(input.pos, 1.0));
}

@fragment
fn fs() {
}
