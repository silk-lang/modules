@group(0) @binding(0) var uiTex: texture_2d<f32>;

struct VsOut {
  @builtin(position) clipPos: vec4<f32>,
}

@vertex
fn vs(@builtin(vertex_index) vid: u32) -> VsOut {
  let u = f32((vid << 1u) & 2u);
  let v = f32(vid & 2u);
  var out: VsOut;
  out.clipPos = vec4<f32>(u * 2.0 - 1.0, 1.0 - v * 2.0, 0.0, 1.0);
  return out;
}

fn srgbToLinearChannel(c: f32) -> f32 {
  let clamped = clamp(c, 0.0, 1.0);
  if clamped <= 0.04045 {
    return clamped / 12.92;
  }
  return pow((clamped + 0.055) / 1.055, 2.4);
}

@fragment
fn fs(input: VsOut) -> @location(0) vec4<f32> {
  let dims = vec2<i32>(textureDimensions(uiTex, 0));
  let coord = clamp(vec2<i32>(input.clipPos.xy), vec2<i32>(0, 0), max(dims - vec2<i32>(1, 1), vec2<i32>(0, 0)));
  let premulSrgb = textureLoad(uiTex, coord, 0);
  let a = clamp(premulSrgb.a, 0.0, 1.0);
  if a <= 0.00001 {
    return vec4<f32>(0.0, 0.0, 0.0, 0.0);
  }
  let straightSrgb = clamp(premulSrgb.rgb / a, vec3<f32>(0.0), vec3<f32>(1.0));
  let linearRgb = vec3<f32>(
    srgbToLinearChannel(straightSrgb.r),
    srgbToLinearChannel(straightSrgb.g),
    srgbToLinearChannel(straightSrgb.b),
  );
  return vec4<f32>(linearRgb * a, a);
}
