struct ToneMapUniforms {
  strength: f32,
  exposure: f32,
  mode: f32,
  pad1: f32,
}

@group(0) @binding(0) var hdrTex: texture_2d<f32>;
@group(0) @binding(1) var hdrSampler: sampler;
@group(0) @binding(2) var<uniform> params: ToneMapUniforms;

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

fn acesFilmic(x: vec3<f32>) -> vec3<f32> {
  let a = 2.51;
  let b = 0.03;
  let c = 2.43;
  let d = 0.59;
  let e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), vec3<f32>(0.0), vec3<f32>(1.0));
}

fn agxDefaultContrastApprox(x: vec3<f32>) -> vec3<f32> {
  let x2 = x * x;
  let x4 = x2 * x2;
  return 15.5 * x4 * x2
    - 40.14 * x4 * x
    + 31.96 * x4
    - 6.868 * x2 * x
    + 0.4298 * x2
    + 0.1191 * x
    - vec3<f32>(0.00232);
}

fn agxToneMapLinear(linearRgb: vec3<f32>) -> vec3<f32> {
  let agxMat = mat3x3<f32>(
    vec3<f32>(0.84247906, 0.04232824, 0.04237565),
    vec3<f32>(0.07843360, 0.87846864, 0.07843360),
    vec3<f32>(0.07922375, 0.07916613, 0.87914297),
  );
  let agxInvMat = mat3x3<f32>(
    vec3<f32>(1.19687901, -0.05289685, -0.05297164),
    vec3<f32>(-0.09802088, 1.15190313, -0.09804345),
    vec3<f32>(-0.09902974, -0.09896118, 1.15107367),
  );
  let minEv: f32 = -12.47393;
  let maxEv: f32 = 4.026069;
  var val = agxMat * max(linearRgb, vec3<f32>(0.000001));
  val = clamp(log2(val), vec3<f32>(minEv), vec3<f32>(maxEv));
  val = (val - vec3<f32>(minEv)) / (maxEv - minEv);
  val = agxDefaultContrastApprox(val);
  val = clamp(agxInvMat * val, vec3<f32>(0.0), vec3<f32>(1.0));
  return pow(val, vec3<f32>(2.2));
}

fn linearToSrgbChannel(c: f32) -> f32 {
  let clamped = clamp(c, 0.0, 1.0);
  if clamped <= 0.0031308 {
    return clamped * 12.92;
  }
  return 1.055 * pow(clamped, 1.0 / 2.4) - 0.055;
}

@fragment
fn fs(input: VsOut) -> @location(0) vec4<f32> {
  let hdr = textureSample(hdrTex, hdrSampler, input.uv);
  let a = clamp(hdr.a, 0.0, 1.0);
  if a <= 0.00001 {
    return vec4<f32>(0.0, 0.0, 0.0, 0.0);
  }
  let linearRgb = max(hdr.rgb / a, vec3<f32>(0.0)) * params.exposure;
  let aces = acesFilmic(linearRgb);
  let agx = agxToneMapLinear(linearRgb);
  let mapped = select(aces, agx, params.mode >= 0.5);
  let toned = mix(clamp(linearRgb, vec3<f32>(0.0), vec3<f32>(1.0)), mapped, clamp(params.strength, 0.0, 1.0));
  let srgb = vec3<f32>(
    linearToSrgbChannel(toned.r),
    linearToSrgbChannel(toned.g),
    linearToSrgbChannel(toned.b),
  );
  return vec4<f32>(srgb * a, a);
}
