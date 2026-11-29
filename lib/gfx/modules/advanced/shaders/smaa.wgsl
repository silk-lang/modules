struct SmaaUniforms {
  invWidth: f32,
  invHeight: f32,
  threshold: f32,
  maxSearchSteps: f32,
}

@group(0) @binding(0) var colorTex: texture_2d<f32>;
@group(0) @binding(1) var edgeTex: texture_2d<f32>;
@group(0) @binding(2) var linSamp: sampler;
@group(0) @binding(3) var<uniform> u: SmaaUniforms;

struct VsOut {
  @builtin(position) pos: vec4<f32>,
  @location(0) uv: vec2<f32>,
}

@vertex
fn vs_full(@builtin(vertex_index) vid: u32) -> VsOut {
  var out: VsOut;
  let x = f32((vid << 1u) & 2u) * 2.0 - 1.0;
  let y = 1.0 - f32(vid & 2u) * 2.0;
  out.pos = vec4<f32>(x, y, 0.0, 1.0);
  out.uv = vec2<f32>(x * 0.5 + 0.5, 0.5 - y * 0.5);
  return out;
}

fn lumaOf(c: vec3<f32>) -> f32 {
  return dot(c, vec3<f32>(0.2126, 0.7152, 0.0722));
}

@fragment
fn fs_edge(input: VsOut) -> @location(0) vec4<f32> {
  let stepUv = vec2<f32>(u.invWidth, u.invHeight);
  let lc = lumaOf(textureSampleLevel(colorTex, linSamp, input.uv, 0.0).rgb);
  let ll = lumaOf(textureSampleLevel(colorTex, linSamp, input.uv - vec2<f32>(stepUv.x, 0.0), 0.0).rgb);
  let lt = lumaOf(textureSampleLevel(colorTex, linSamp, input.uv - vec2<f32>(0.0, stepUv.y), 0.0).rgb);
  let lr = lumaOf(textureSampleLevel(colorTex, linSamp, input.uv + vec2<f32>(stepUv.x, 0.0), 0.0).rgb);
  let lb = lumaOf(textureSampleLevel(colorTex, linSamp, input.uv + vec2<f32>(0.0, stepUv.y), 0.0).rgb);

  let dLeft = abs(lc - ll);
  let dTop = abs(lc - lt);
  let eLeft = select(0.0, 1.0, dLeft >= u.threshold);
  let eTop = select(0.0, 1.0, dTop >= u.threshold);

  // Local contrast adaptation suppresses noise along weak secondary edges.
  let maxLocal = max(max(dLeft, dTop), max(abs(lc - lr), abs(lc - lb)));
  let finalLeft = select(0.0, eLeft, dLeft >= 0.5 * maxLocal);
  let finalTop = select(0.0, eTop, dTop >= 0.5 * maxLocal);
  return vec4<f32>(finalLeft, finalTop, 0.0, 1.0);
}

@fragment
fn fs_blend(input: VsOut) -> @location(0) vec4<f32> {
  let px = vec2<f32>(u.invWidth, u.invHeight);
  let center = textureSampleLevel(colorTex, linSamp, input.uv, 0.0);
  let edges = textureSampleLevel(edgeTex, linSamp, input.uv, 0.0);
  let edgeRight = textureSampleLevel(edgeTex, linSamp, input.uv + vec2<f32>(px.x, 0.0), 0.0).x;
  let edgeBottom = textureSampleLevel(edgeTex, linSamp, input.uv + vec2<f32>(0.0, px.y), 0.0).y;

  let wL = edges.x;
  let wT = edges.y;
  let wR = edgeRight;
  let wB = edgeBottom;
  let edgeMag = wL + wT + wR + wB;
  if (edgeMag <= 0.01) {
    return center;
  }

  // Search horizontal span along top edge and vertical span along left edge (morphological AA).
  let maxSteps = u32(clamp(u.maxSearchSteps, 2.0, 12.0));
  var spanH: f32 = 1.0;
  for (var s: u32 = 1u; s <= 12u; s = s + 1u) {
    if (s > maxSteps) { break; }
    let eR = textureSampleLevel(edgeTex, linSamp, input.uv + vec2<f32>(f32(s) * px.x, 0.0), 0.0).y;
    let eL = textureSampleLevel(edgeTex, linSamp, input.uv - vec2<f32>(f32(s) * px.x, 0.0), 0.0).y;
    if (eR > 0.25) { spanH = spanH + 0.5; }
    if (eL > 0.25) { spanH = spanH + 0.5; }
  }

  var spanV: f32 = 1.0;
  for (var s: u32 = 1u; s <= 12u; s = s + 1u) {
    if (s > maxSteps) { break; }
    let eB = textureSampleLevel(edgeTex, linSamp, input.uv + vec2<f32>(0.0, f32(s) * px.y), 0.0).x;
    let eT = textureSampleLevel(edgeTex, linSamp, input.uv - vec2<f32>(0.0, f32(s) * px.y), 0.0).x;
    if (eB > 0.25) { spanV = spanV + 0.5; }
    if (eT > 0.25) { spanV = spanV + 0.5; }
  }

  let blendHoriz = max(wT, wB) * clamp(0.45 / max(spanH, 1.0), 0.12, 0.45);
  let blendVert = max(wL, wR) * clamp(0.45 / max(spanV, 1.0), 0.12, 0.45);

  let cL = textureSampleLevel(colorTex, linSamp, input.uv - vec2<f32>(px.x, 0.0), 0.0);
  let cR = textureSampleLevel(colorTex, linSamp, input.uv + vec2<f32>(px.x, 0.0), 0.0);
  let cT = textureSampleLevel(colorTex, linSamp, input.uv - vec2<f32>(0.0, px.y), 0.0);
  let cB = textureSampleLevel(colorTex, linSamp, input.uv + vec2<f32>(0.0, px.y), 0.0);

  let vertNeighbor = mix(cL, cR, select(0.0, 1.0, wR > wL));
  let horizNeighbor = mix(cT, cB, select(0.0, 1.0, wB > wT));
  let blendedV = mix(center, vertNeighbor, blendVert);
  return mix(blendedV, horizNeighbor, blendHoriz);
}
