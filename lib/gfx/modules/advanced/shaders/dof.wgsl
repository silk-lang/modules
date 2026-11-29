struct DofUniforms {
  projInfo: vec4<f32>,    // near, far, invWidth, invHeight
  focusParams: vec4<f32>, // focusDist, focusWidth, focalRange, maxBlurPx
  screenSize: vec4<f32>,  // width, height, 0, 0
}

@group(0) @binding(0) var hdrTex: texture_2d<f32>;
@group(0) @binding(1) var depthTex: texture_depth_2d;
@group(0) @binding(2) var linSamp: sampler;
@group(0) @binding(3) var<uniform> u: DofUniforms;

struct VsOut {
  @builtin(position) pos: vec4<f32>,
  @location(0) uv: vec2<f32>,
}

@vertex
fn vs(@builtin(vertex_index) vid: u32) -> VsOut {
  var out: VsOut;
  let x = f32((vid << 1u) & 2u) * 2.0 - 1.0;
  let y = 1.0 - f32(vid & 2u) * 2.0;
  out.pos = vec4<f32>(x, y, 0.0, 1.0);
  out.uv = vec2<f32>(x * 0.5 + 0.5, 0.5 - y * 0.5);
  return out;
}

fn linearDepth(d: f32) -> f32 {
  let zn = u.projInfo.x;
  let zf = u.projInfo.y;
  return (zn * zf) / max(zf - d * (zf - zn), 1e-4);
}

fn computeCoc(linZ: f32) -> f32 {
  let d = max(abs(linZ - u.focusParams.x) - u.focusParams.y, 0.0);
  return clamp(d / max(u.focusParams.z, 0.05), 0.0, 1.0);
}

const VOGEL_16: array<vec2<f32>, 16> = array<vec2<f32>, 16>(
  vec2<f32>( 0.1768,  0.0000),
  vec2<f32>(-0.2266,  0.2078),
  vec2<f32>( 0.0346, -0.3940),
  vec2<f32>( 0.2966,  0.3627),
  vec2<f32>(-0.5204, -0.0954),
  vec2<f32>( 0.4519, -0.3712),
  vec2<f32>(-0.1419,  0.6251),
  vec2<f32>(-0.2896, -0.6177),
  vec2<f32>( 0.6591,  0.2943),
  vec2<f32>(-0.7524,  0.1631),
  vec2<f32>( 0.4701, -0.6524),
  vec2<f32>( 0.0688,  0.8442),
  vec2<f32>(-0.6285, -0.6254),
  vec2<f32>( 0.8853, -0.2036),
  vec2<f32>(-0.7429,  0.5835),
  vec2<f32>( 0.2518,  0.9355),
);

@fragment
fn fs(input: VsOut) -> @location(0) vec4<f32> {
  let dims = vec2<i32>(i32(u.screenSize.x), i32(u.screenSize.y));
  let pix = clamp(vec2<i32>(input.uv * vec2<f32>(dims)), vec2<i32>(0), dims - vec2<i32>(1));
  let centerColor = textureLoad(hdrTex, pix, 0);
  let centerDepth = textureLoad(depthTex, pix, 0);
  let centerLinZ = linearDepth(centerDepth);
  let centerCoc = computeCoc(centerLinZ);

  if (centerCoc <= 0.01) {
    return centerColor;
  }

  let radiusUv = vec2<f32>(u.projInfo.z, u.projInfo.w) * (centerCoc * u.focusParams.w);
  var accum = centerColor.rgb;
  var wSum: f32 = 1.0;

  for (var i: u32 = 0u; i < 16u; i = i + 1u) {
    let sampleUv = clamp(input.uv + VOGEL_16[i] * radiusUv, vec2<f32>(0.001), vec2<f32>(0.999));
    let samplePix = clamp(vec2<i32>(sampleUv * vec2<f32>(dims)), vec2<i32>(0), dims - vec2<i32>(1));
    let sampleCol = textureSampleLevel(hdrTex, linSamp, sampleUv, 0.0).rgb;
    let sampleLinZ = linearDepth(textureLoad(depthTex, samplePix, 0));
    let sampleCoc = computeCoc(sampleLinZ);
    // Avoid bleeding sharply in-focus foreground across far background silhouette edges.
    let weight = select(clamp(sampleCoc + 0.15, 0.0, 1.0), 1.0, sampleLinZ >= centerLinZ - 0.15);
    accum = accum + sampleCol * weight;
    wSum = wSum + weight;
  }

  return vec4<f32>(accum / max(wSum, 1e-4), centerColor.a);
}
