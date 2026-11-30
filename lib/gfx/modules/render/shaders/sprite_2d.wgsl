struct SpriteUniforms {
  orthoProj: mat4x4<f32>,
}

struct SpriteInstance {
  rect: vec4<f32>,
  uvRect: vec4<f32>,
  color: vec4<f32>,
}

@group(0) @binding(0) var<uniform> uniforms: SpriteUniforms;
@group(0) @binding(1) var<storage, read> instances: array<SpriteInstance>;
@group(0) @binding(2) var spriteTex: texture_2d<f32>;
@group(0) @binding(3) var spriteSampler: sampler;

struct VsOut {
  @builtin(position) clipPos: vec4<f32>,
  @location(0) uv: vec2<f32>,
  @location(1) color: vec4<f32>,
}

@vertex
fn vs(@builtin(vertex_index) vid: u32, @builtin(instance_index) iid: u32) -> VsOut {
  let inst = instances[iid];
  var corner = vec2<f32>(0.0, 0.0);
  switch (vid) {
    case 0u: { corner = vec2<f32>(0.0, 0.0); }
    case 1u: { corner = vec2<f32>(1.0, 0.0); }
    case 2u: { corner = vec2<f32>(1.0, 1.0); }
    case 3u: { corner = vec2<f32>(0.0, 0.0); }
    case 4u: { corner = vec2<f32>(1.0, 1.0); }
    default: { corner = vec2<f32>(0.0, 1.0); }
  }
  let pos = vec2<f32>(inst.rect.x + corner.x * inst.rect.z, inst.rect.y + corner.y * inst.rect.w);
  let uv = vec2<f32>(
    mix(inst.uvRect.x, inst.uvRect.z, corner.x),
    mix(inst.uvRect.y, inst.uvRect.w, corner.y),
  );
  var out: VsOut;
  out.clipPos = uniforms.orthoProj * vec4<f32>(pos, 0.0, 1.0);
  out.uv = uv;
  out.color = inst.color;
  return out;
}

@fragment
fn fs(input: VsOut) -> @location(0) vec4<f32> {
  let texel = textureSample(spriteTex, spriteSampler, input.uv);
  let tint = vec4<f32>(input.color.rgb * input.color.a, input.color.a);
  return texel * tint;
}
