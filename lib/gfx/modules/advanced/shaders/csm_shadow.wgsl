struct CsmShadowUniforms {
  lightViewProj: mat4x4<f32>,
  model: mat4x4<f32>,
}

@group(0) @binding(0) var<uniform> uShadow: CsmShadowUniforms;

struct VsIn {
  @location(0) pos: vec3<f32>,
}

@vertex
fn vs(@location(0) pos: vec3<f32>) -> @builtin(position) vec4<f32> {
  return uShadow.lightViewProj * (uShadow.model * vec4<f32>(pos, 1.0));
}
