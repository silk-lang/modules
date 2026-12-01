struct GtaoUniforms {
  invProj: mat4x4<f32>,
  params: vec4<f32>, // width, height, radius, strength
  extra: vec4<f32>,  // bias, falloff, 0, 0
}

@group(0) @binding(0) var hdrTex: texture_2d<f32>;
@group(0) @binding(1) var depthTex: texture_depth_2d;
@group(0) @binding(2) var linSamp: sampler;
@group(0) @binding(3) var<uniform> u: GtaoUniforms;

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

fn viewPosFromPix(pix: vec2<i32>, dims: vec2<i32>) -> vec3<f32> {
  let clamped = clamp(pix, vec2<i32>(0), dims - vec2<i32>(1));
  let d = textureLoad(depthTex, clamped, 0);
  let uv = (vec2<f32>(clamped) + vec2<f32>(0.5)) / vec2<f32>(dims);
  let ndc = vec4<f32>(uv.x * 2.0 - 1.0, (1.0 - uv.y) * 2.0 - 1.0, d, 1.0);
  let vp = u.invProj * ndc;
  return vp.xyz / select(vp.w, 1e-5, abs(vp.w) < 1e-5);
}

const GTAO_DIRS: array<vec2<f32>, 6> = array<vec2<f32>, 6>(
  vec2<f32>( 1.0,  0.0),
  vec2<f32>( 0.5,  0.8660254),
  vec2<f32>(-0.5,  0.8660254),
  vec2<f32>(-1.0,  0.0),
  vec2<f32>(-0.5, -0.8660254),
  vec2<f32>( 0.5, -0.8660254),
);

@fragment
fn fs(input: VsOut) -> @location(0) vec4<f32> {
  let dims = vec2<i32>(i32(u.params.x), i32(u.params.y));
  let pix = clamp(vec2<i32>(input.uv * vec2<f32>(dims)), vec2<i32>(0), dims - vec2<i32>(1));
  let hdr = textureLoad(hdrTex, pix, 0);
  let depthVal = textureLoad(depthTex, pix, 0);
  if (depthVal >= 0.9999) {
    return hdr;
  }

  let centerVP = viewPosFromPix(pix, dims);
  let pR = viewPosFromPix(pix + vec2<i32>(1, 0), dims);
  let pL = viewPosFromPix(pix + vec2<i32>(-1, 0), dims);
  let pU = viewPosFromPix(pix + vec2<i32>(0, -1), dims);
  let pD = viewPosFromPix(pix + vec2<i32>(0, 1), dims);
  let dX = select(centerVP - pL, pR - centerVP, length(pR - centerVP) < length(centerVP - pL));
  let dY = select(centerVP - pD, pU - centerVP, length(pU - centerVP) < length(centerVP - pD));
  let N = normalize(cross(dX, dY));
  let viewDir = normalize(-centerVP);
  let ndv = max(dot(N, viewDir), 0.1);

  let radiusPx = max(u.params.z, 4.0);
  let worldRadius = max(u.extra.y, 0.35);
  let bias = max(u.extra.x, 0.05);

  var occSum: f32 = 0.0;
  for (var di: u32 = 0u; di < 6u; di = di + 1u) {
    let dir = GTAO_DIRS[di];
    var maxSinH: f32 = 0.0;
    for (var si: u32 = 1u; si <= 4u; si = si + 1u) {
      let stepPx = dir * (radiusPx * (f32(si) / 4.0));
      let spix = pix + vec2<i32>(i32(round(stepPx.x)), i32(round(stepPx.y)));
      if (spix.x >= 0 && spix.x < dims.x && spix.y >= 0 && spix.y < dims.y) {
        let sampleD = textureLoad(depthTex, spix, 0);
        if (sampleD < 0.9999) {
          let svp = viewPosFromPix(spix, dims);
          let diff = svp - centerVP;
          let dist = length(diff);
          if (dist > 1e-4 && dist < worldRadius) {
            let sinH = dot(N, diff / dist) - bias;
            let falloff = clamp(1.0 - (dist / worldRadius), 0.0, 1.0);
            maxSinH = max(maxSinH, sinH * falloff);
          }
        }
      }
    }
    occSum = occSum + clamp(maxSinH, 0.0, 1.0);
  }

  let aoRaw = clamp(1.0 - (occSum / 6.0) * (1.2 - 0.2 * ndv), 0.12, 1.0);
  let ao = mix(1.0, aoRaw, clamp(u.params.w, 0.0, 2.0));
  return vec4<f32>(hdr.rgb * ao, hdr.a);
}
