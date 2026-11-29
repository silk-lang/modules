struct PbrFrameUniforms {
  viewProj: mat4x4<f32>,
  lightViewProj: mat4x4<f32>,
  cameraPos: vec4<f32>,
  envParams: vec4<f32>,
  ambientColor: vec4<f32>,
  lights: array<vec4<f32>, 32>,
}

struct PbrMaterialUniforms {
  baseColorFactor: vec4<f32>,
  emissiveAndCutoff: vec4<f32>,
  mrOccNorm: vec4<f32>,
  flags: vec4<f32>,
}

struct PbrDrawUniforms {
  model: mat4x4<f32>,
  normalMatrix: mat4x4<f32>,
}

@group(0) @binding(0) var<uniform> frame: PbrFrameUniforms;
@group(0) @binding(1) var shadowMap: texture_depth_2d;
@group(0) @binding(2) var shadowSampler: sampler_comparison;
@group(0) @binding(3) var envMap: texture_2d<f32>;
@group(0) @binding(4) var envSampler: sampler;

@group(1) @binding(0) var<uniform> mat: PbrMaterialUniforms;
@group(1) @binding(1) var baseColorTex: texture_2d<f32>;
@group(1) @binding(2) var metallicRoughnessTex: texture_2d<f32>;
@group(1) @binding(3) var normalTex: texture_2d<f32>;
@group(1) @binding(4) var occlusionTex: texture_2d<f32>;
@group(1) @binding(5) var emissiveTex: texture_2d<f32>;
@group(1) @binding(6) var matSampler: sampler;

@group(2) @binding(0) var<uniform> draw: PbrDrawUniforms;

struct VsIn {
  @location(0) pos: vec3<f32>,
  @location(1) normal: vec3<f32>,
  @location(2) uv: vec2<f32>,
  @location(3) tangent: vec4<f32>,
}

struct VsOut {
  @builtin(position) clipPos: vec4<f32>,
  @location(0) worldPos: vec3<f32>,
  @location(1) worldNormal: vec3<f32>,
  @location(2) uv: vec2<f32>,
  @location(3) worldTangent: vec4<f32>,
  @location(4) lightClipPos: vec4<f32>,
}

const PI: f32 = 3.14159265;
const INV_TWO_PI: f32 = 0.15915494;
const INV_PI: f32 = 0.31830989;

@vertex
fn vs(input: VsIn) -> VsOut {
  let wp4 = draw.model * vec4<f32>(input.pos, 1.0);
  var out: VsOut;
  out.clipPos = frame.viewProj * wp4;
  out.worldPos = wp4.xyz;
  out.worldNormal = normalize((draw.normalMatrix * vec4<f32>(input.normal, 0.0)).xyz);
  out.uv = input.uv;
  let wt = (draw.model * vec4<f32>(input.tangent.xyz, 0.0)).xyz;
  out.worldTangent = vec4<f32>(wt, input.tangent.w);
  out.lightClipPos = frame.lightViewProj * wp4;
  return out;
}

fn srgbToLinearChannel(c: f32) -> f32 {
  let clamped = clamp(c, 0.0, 1.0);
  if clamped <= 0.04045 {
    return clamped / 12.92;
  }
  return pow((clamped + 0.055) / 1.055, 2.4);
}

fn srgbToLinear3(rgb: vec3<f32>) -> vec3<f32> {
  return vec3<f32>(
    srgbToLinearChannel(rgb.r),
    srgbToLinearChannel(rgb.g),
    srgbToLinearChannel(rgb.b),
  );
}

fn distributionGgx(ndoth: f32, roughness: f32) -> f32 {
  let a = roughness * roughness;
  let a2 = a * a;
  let d = ndoth * ndoth * (a2 - 1.0) + 1.0;
  return a2 / max(PI * d * d, 0.00001);
}

fn geometrySchlickGgx(ndotv: f32, roughness: f32) -> f32 {
  let r = roughness + 1.0;
  let k = (r * r) / 8.0;
  return ndotv / max(ndotv * (1.0 - k) + k, 0.00001);
}

fn geometrySmith(ndotv: f32, ndotl: f32, roughness: f32) -> f32 {
  return geometrySchlickGgx(ndotv, roughness) * geometrySchlickGgx(ndotl, roughness);
}

fn fresnelSchlick(cosTheta: f32, f0: vec3<f32>) -> vec3<f32> {
  return f0 + (vec3<f32>(1.0) - f0) * pow(clamp(1.0 - cosTheta, 0.0, 1.0), 5.0);
}

fn fresnelSchlickRoughness(cosTheta: f32, f0: vec3<f32>, roughness: f32) -> vec3<f32> {
  let mx = max(vec3<f32>(1.0 - roughness), f0);
  return f0 + (mx - f0) * pow(clamp(1.0 - cosTheta, 0.0, 1.0), 5.0);
}

fn envBRDFApprox(roughness: f32, ndotv: f32) -> vec2<f32> {
  let c0 = vec4<f32>(-1.0, -0.0275, -0.572, 0.022);
  let c1 = vec4<f32>(1.0, 0.0425, 1.04, -0.04);
  let r = roughness * c0 + c1;
  let a004 = min(r.x * r.x, exp2(-9.28 * ndotv)) * r.x + r.y;
  return vec2<f32>(-1.04, 1.04) * a004 + r.zw;
}

fn dirToEquirectUv(d: vec3<f32>) -> vec2<f32> {
  let nd = normalize(d);
  let u = atan2(nd.z, nd.x) * INV_TWO_PI + 0.5;
  let v = acos(clamp(nd.y, -1.0, 1.0)) * INV_PI;
  return vec2<f32>(u, v);
}

fn evalShadowPcf(lightClipPos: vec4<f32>, ndotl: f32) -> f32 {
  let invW = 1.0 / max(abs(lightClipPos.w), 0.00001);
  let ndc = lightClipPos.xyz * invW;
  let uv = vec2<f32>(ndc.x * 0.5 + 0.5, 0.5 - ndc.y * 0.5);
  let bias = max(frame.envParams.w * (1.0 - ndotl), frame.envParams.w * 0.25);
  let refDepth = ndc.z - bias;
  let texel = frame.envParams.z;
  var sum: f32 = 0.0;
  for (var dy: i32 = -1; dy <= 1; dy = dy + 1) {
    for (var dx: i32 = -1; dx <= 1; dx = dx + 1) {
      let off = vec2<f32>(f32(dx) * texel, f32(dy) * texel);
      sum = sum + textureSampleCompareLevel(shadowMap, shadowSampler, uv + off, refDepth);
    }
  }
  let pcf = sum / 9.0;
  let inBounds = frame.ambientColor.w > 0.5
    && uv.x >= 0.0 && uv.x <= 1.0
    && uv.y >= 0.0 && uv.y <= 1.0
    && ndc.z >= 0.0 && ndc.z <= 1.0;
  return select(1.0, pcf, inBounds);
}

@fragment
fn fs(input: VsOut) -> @location(0) vec4<f32> {
  let rawBase = textureSample(baseColorTex, matSampler, input.uv);
  let mrSample = textureSample(metallicRoughnessTex, matSampler, input.uv);
  let normSample = textureSample(normalTex, matSampler, input.uv);
  let occSample = textureSample(occlusionTex, matSampler, input.uv);
  let emisSample = textureSample(emissiveTex, matSampler, input.uv);

  var baseRgbSrgb = rawBase.rgb;
  if mat.flags.w > 0.5 && rawBase.a > 0.00001 {
    baseRgbSrgb = clamp(rawBase.rgb / rawBase.a, vec3<f32>(0.0), vec3<f32>(1.0));
  }
  let baseLinear = vec4<f32>(srgbToLinear3(baseRgbSrgb), rawBase.a) * mat.baseColorFactor;
  let alpha = baseLinear.a;

  // Alpha mask discard (textureSample* already executed before discard above; shadow/IBL use explicit *Level).
  if mat.flags.y > 0.5 && mat.flags.y < 1.5 && alpha < mat.emissiveAndCutoff.w {
    discard;
  }

  let outAlpha = select(1.0, clamp(alpha, 0.0, 1.0), mat.flags.y > 1.5);
  let emissive = srgbToLinear3(emisSample.rgb) * mat.emissiveAndCutoff.rgb;

  if mat.flags.x > 0.5 {
    let unlitColor = baseLinear.rgb + emissive;
    return vec4<f32>(unlitColor * outAlpha, outAlpha);
  }

  var n = normalize(input.worldNormal);
  let tLen = length(input.worldTangent.xyz);
  if mat.flags.z > 0.5 && tLen > 0.0001 {
    let tOrtho = normalize(input.worldTangent.xyz - n * dot(n, input.worldTangent.xyz));
    let b = cross(n, tOrtho) * select(-1.0, 1.0, input.worldTangent.w >= 0.0);
    var mapN = normSample.xyz * 2.0 - vec3<f32>(1.0);
    mapN = vec3<f32>(mapN.x * mat.mrOccNorm.w, mapN.y * mat.mrOccNorm.w, mapN.z);
    n = normalize(tOrtho * mapN.x + b * mapN.y + n * mapN.z);
  }

  let v = normalize(frame.cameraPos.xyz - input.worldPos);
  let ndotv = max(dot(n, v), 0.0001);
  let metallic = clamp(mat.mrOccNorm.x * mrSample.b, 0.0, 1.0);
  let roughness = clamp(mat.mrOccNorm.y * mrSample.g, 0.04, 1.0);
  let occlusion = mix(1.0, occSample.r, clamp(mat.mrOccNorm.z, 0.0, 1.0));
  let albedo = baseLinear.rgb;
  let f0 = mix(vec3<f32>(0.04), albedo, metallic);

  var lo = vec3<f32>(0.0);
  let lightCount = min(u32(frame.cameraPos.w + 0.5), 8u);
  var dirShadowComputed = false;
  for (var li: u32 = 0u; li < lightCount; li = li + 1u) {
    let baseIdx = li * 4u;
    let posType = frame.lights[baseIdx];
    let dirRange = frame.lights[baseIdx + 1u];
    let colInt = frame.lights[baseIdx + 2u];
    let spot = frame.lights[baseIdx + 3u];
    let kind = posType.w;

    var l = vec3<f32>(0.0, 1.0, 0.0);
    var attenuation: f32 = 1.0;
    var shadow: f32 = 1.0;

    if kind < 0.5 {
      // Directional light (`dirRange.xyz` points away from light, so L = -dir).
      l = normalize(-dirRange.xyz);
      if !dirShadowComputed {
        shadow = evalShadowPcf(input.lightClipPos, max(dot(n, l), 0.0));
        dirShadowComputed = true;
      }
    } else {
      let toLight = posType.xyz - input.worldPos;
      let dist = max(length(toLight), 0.0001);
      l = toLight / dist;
      let range = dirRange.w;
      let distSq = dist * dist;
      var rangeFactor: f32 = 1.0;
      if range > 0.0 {
        let ratio = clamp(dist / range, 0.0, 1.0);
        let r2 = ratio * ratio;
        let fall = clamp(1.0 - r2 * r2, 0.0, 1.0);
        rangeFactor = fall * fall;
      }
      attenuation = rangeFactor / (1.0 + distSq);
      if kind > 1.5 {
        let spotDir = normalize(dirRange.xyz);
        let cosAngle = dot(-l, spotDir);
        let outerCos = spot.y;
        let innerCos = spot.x;
        attenuation = attenuation * smoothstep(outerCos, max(innerCos, outerCos + 0.0001), cosAngle);
      }
    }

    let ndotl = max(dot(n, l), 0.0);
    if ndotl > 0.0 && attenuation > 0.0 {
      let h = normalize(v + l);
      let ndoth = max(dot(n, h), 0.0);
      let hdotv = max(dot(h, v), 0.0);
      let d = distributionGgx(ndoth, roughness);
      let g = geometrySmith(ndotv, ndotl, roughness);
      let f = fresnelSchlick(hdotv, f0);
      let spec = (d * g * f) / max(4.0 * ndotv * ndotl, 0.0001);
      let kd = (vec3<f32>(1.0) - f) * (1.0 - metallic);
      let diff = kd * albedo * INV_PI;
      let radiance = colInt.rgb * (colInt.w * attenuation * shadow);
      lo = lo + (diff + spec) * radiance * ndotl;
    }
  }

  // Split-sum PMREM IBL + ambient fill.
  let maxMip = max(frame.envParams.y, 0.0);
  let irrUv = dirToEquirectUv(n);
  let irradiance = textureSampleLevel(envMap, envSampler, irrUv, maxMip).rgb;
  let refl = reflect(-v, n);
  let prefUv = dirToEquirectUv(refl);
  let prefiltered = textureSampleLevel(envMap, envSampler, prefUv, roughness * maxMip).rgb;
  let brdf = envBRDFApprox(roughness, ndotv);
  let fIbl = fresnelSchlickRoughness(ndotv, f0, roughness);
  let kdIbl = (vec3<f32>(1.0) - fIbl) * (1.0 - metallic);
  let iblDiffuse = kdIbl * albedo * (irradiance + frame.ambientColor.rgb);
  let iblSpec = prefiltered * (f0 * brdf.x + vec3<f32>(brdf.y));
  let ambient = (iblDiffuse + iblSpec) * (occlusion * frame.envParams.x);

  let color = ambient + lo + emissive;
  return vec4<f32>(color * outAlpha, outAlpha);
}
