struct ClusterLight {
  posRadius: vec4<f32>,
  colorIntensity: vec4<f32>,
  dirInner: vec4<f32>,
  spotKind: vec4<f32>,
}

struct PhysicalFrameUniforms {
  viewProj: mat4x4<f32>,
  view: mat4x4<f32>,
  cascadeVp0: mat4x4<f32>,
  cascadeVp1: mat4x4<f32>,
  cascadeVp2: mat4x4<f32>,
  cascadeSplits: vec4<f32>,      // s0, s1, s2, lightWorldSize
  cameraPos: vec4<f32>,          // xyz, time
  sunDirIntensity: vec4<f32>,    // xyz (dir TO sun), intensity
  sunColorAmbient: vec4<f32>,    // rgb, ambientStrength
  clusterNearParams: vec4<f32>,  // cx, cy, cz, zNear
  viewportFarEnv: vec4<f32>,     // width, height, zFar, envStrength
}

struct PhysicalMaterialUniforms {
  baseColor: vec4<f32>,
  emissiveAndCutoff: vec4<f32>,
  mrClearcoat: vec4<f32>,        // metallic, roughness, clearcoat, clearcoatRoughness
  sheenTrans: vec4<f32>,         // sheenColor.rgb, sheenRoughness
  transmissionParams: vec4<f32>, // transmission, ior, thickness, attenuationDistance
  attenuationAndFlags: vec4<f32>,// attenuationColor.rgb, unlitFlag
}

struct PbrDrawUniforms {
  model: mat4x4<f32>,
  normalMatrix: mat4x4<f32>,
}

@group(0) @binding(0) var<uniform> frame: PhysicalFrameUniforms;
@group(0) @binding(1) var<storage, read> lights: array<ClusterLight>;
@group(0) @binding(2) var<storage, read> clusterGrid: array<vec4<u32>>;
@group(0) @binding(3) var<storage, read> clusterIndices: array<u32>;
@group(0) @binding(4) var csmTex: texture_depth_2d_array;
@group(0) @binding(5) var csmCompareSamp: sampler_comparison;
@group(0) @binding(6) var envMap: texture_2d<f32>;
@group(0) @binding(7) var envSamp: sampler;

@group(1) @binding(0) var<uniform> mat: PhysicalMaterialUniforms;
@group(1) @binding(1) var baseTex: texture_2d<f32>;
@group(1) @binding(2) var normalTex: texture_2d<f32>;
@group(1) @binding(3) var matSamp: sampler;

@group(2) @binding(0) var<uniform> drawU: PbrDrawUniforms;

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
  @location(3) viewZ: f32,
  @location(4) shadowPos0: vec4<f32>,
  @location(5) shadowPos1: vec4<f32>,
  @location(6) shadowPos2: vec4<f32>,
  @location(7) tangent: vec4<f32>,
}

const PI: f32 = 3.14159265;

const POISSON_12: array<vec2<f32>, 12> = array<vec2<f32>, 12>(
  vec2<f32>(-0.326212, -0.405805),
  vec2<f32>(-0.840144, -0.073580),
  vec2<f32>(-0.695914,  0.457137),
  vec2<f32>(-0.203345,  0.620716),
  vec2<f32>( 0.962340, -0.194983),
  vec2<f32>( 0.473434, -0.480026),
  vec2<f32>( 0.519456,  0.767022),
  vec2<f32>( 0.185461, -0.893124),
  vec2<f32>( 0.507431,  0.064425),
  vec2<f32>( 0.896420,  0.412458),
  vec2<f32>(-0.321940, -0.932615),
  vec2<f32>(-0.791559, -0.597705),
);

@vertex
fn vs(input: VsIn) -> VsOut {
  var out: VsOut;
  let wp = drawU.model * vec4<f32>(input.pos, 1.0);
  let vp = frame.view * wp;
  out.clipPos = frame.viewProj * wp;
  out.worldPos = wp.xyz;
  out.worldNormal = normalize((drawU.normalMatrix * vec4<f32>(input.normal, 0.0)).xyz);
  out.uv = input.uv;
  out.viewZ = -vp.z;
  out.shadowPos0 = frame.cascadeVp0 * wp;
  out.shadowPos1 = frame.cascadeVp1 * wp;
  out.shadowPos2 = frame.cascadeVp2 * wp;
  let wt = normalize((drawU.model * vec4<f32>(input.tangent.xyz, 0.0)).xyz);
  out.tangent = vec4<f32>(wt, input.tangent.w);
  return out;
}

fn ggxD(ndh: f32, r: f32) -> f32 {
  let a = r * r;
  let a2 = a * a;
  let d = ndh * ndh * (a2 - 1.0) + 1.0;
  return a2 / max(PI * d * d, 1e-5);
}

fn schlickG1(nDotX: f32, r: f32) -> f32 {
  let k = ((r + 1.0) * (r + 1.0)) * 0.125;
  return nDotX / max(nDotX * (1.0 - k) + k, 1e-5);
}

fn smithG(ndv: f32, ndl: f32, r: f32) -> f32 {
  return schlickG1(ndv, r) * schlickG1(ndl, r);
}

fn fresnelSchlickVec(cosT: f32, f0: vec3<f32>) -> vec3<f32> {
  return f0 + (vec3<f32>(1.0) - f0) * pow(clamp(1.0 - cosT, 0.0, 1.0), 5.0);
}

fn charlieD(ndh: f32, r: f32) -> f32 {
  let invR = 1.0 / max(r * r, 1e-3);
  let cos2 = ndh * ndh;
  let sin2 = max(1.0 - cos2, 1e-4);
  return (2.0 + invR) * pow(sin2, invR * 0.5) / (2.0 * PI);
}

fn charlieV(ndv: f32, ndl: f32, r: f32) -> f32 {
  return 1.0 / max(4.0 * (ndl + ndv - ndl * ndv), 0.1);
}

fn dirToEquirectUv(d: vec3<f32>) -> vec2<f32> {
  let u = atan2(d.z, d.x) / (2.0 * PI) + 0.5;
  let v = acos(clamp(d.y, -1.0, 1.0)) / PI;
  return vec2<f32>(u, v);
}

fn sampleCsmPcss(
  shPos0: vec4<f32>,
  shPos1: vec4<f32>,
  shPos2: vec4<f32>,
  viewZ: f32,
  ndl: f32,
) -> f32 {
  var layer: i32 = 2;
  var sc = shPos2;
  if (viewZ <= frame.cascadeSplits.x) {
    layer = 0;
    sc = shPos0;
  } else if (viewZ <= frame.cascadeSplits.y) {
    layer = 1;
    sc = shPos1;
  }

  let ndc = sc.xyz / max(abs(sc.w), 1e-6);
  let uv = vec2<f32>(ndc.x * 0.5 + 0.5, 0.5 - ndc.y * 0.5);
  let depthRef = ndc.z;

  let inBounds = uv.x > 0.01 && uv.x < 0.99 && uv.y > 0.01 && uv.y < 0.99 && depthRef >= 0.0 && depthRef <= 1.0;
  let cDims = vec2<f32>(textureDimensions(csmTex));
  let maxCoord = vec2<i32>(i32(cDims.x) - 1, i32(cDims.y) - 1);
  let texelSize = vec2<f32>(1.0) / max(cDims, vec2<f32>(1.0));
  let bias = max(0.004 * (1.0 - ndl), 0.0012);

  // PCSS step 1: 8-tap blocker search using integer textureLoad on depth_2d_array.
  var blockerSum: f32 = 0.0;
  var blockerCount: f32 = 0.0;
  let searchScale = max(frame.cascadeSplits.w, 1.5);
  for (var bi: u32 = 0u; bi < 8u; bi = bi + 1u) {
    let suv = clamp(uv + POISSON_12[bi] * searchScale * texelSize, vec2<f32>(0.0), vec2<f32>(0.999));
    let px = clamp(vec2<i32>(suv * cDims), vec2<i32>(0), maxCoord);
    let sd = textureLoad(csmTex, px, layer, 0);
    if (sd < depthRef - bias) {
      blockerSum = blockerSum + sd;
      blockerCount = blockerCount + 1.0;
    }
  }

  let avgBlocker = blockerSum / max(blockerCount, 1.0);
  let penumbraRatio = clamp(((depthRef - avgBlocker) / max(avgBlocker, 0.02)) * frame.cascadeSplits.w * 2.5, 1.0, 5.5);
  let filterRadius = texelSize * select(1.0, penumbraRatio, blockerCount > 0.5);

  // PCSS step 2: variable-radius 12-tap Poisson hardware comparison PCF.
  var litSum: f32 = 0.0;
  for (var pi: u32 = 0u; pi < 12u; pi = pi + 1u) {
    let sampleUv = clamp(uv + POISSON_12[pi] * filterRadius, vec2<f32>(0.001), vec2<f32>(0.999));
    litSum = litSum + textureSampleCompareLevel(csmTex, csmCompareSamp, sampleUv, layer, depthRef - bias);
  }
  return select(1.0, litSum / 12.0, inBounds);
}

fn evalLightBrdf(
  N: vec3<f32>,
  V: vec3<f32>,
  L: vec3<f32>,
  lightCol: vec3<f32>,
  baseColor: vec3<f32>,
  metallic: f32,
  roughness: f32,
  clearcoat: f32,
  clearcoatRough: f32,
  sheenColor: vec3<f32>,
  sheenRough: f32,
  transmission: f32,
  iorF0: vec3<f32>,
) -> vec3<f32> {
  let ndl = max(dot(N, L), 0.0);
  if (ndl <= 0.0) {
    return vec3<f32>(0.0);
  }
  let ndv = max(dot(N, V), 1e-3);
  let H = normalize(V + L);
  let ndh = max(dot(N, H), 0.0);
  let vdh = max(dot(V, H), 0.0);

  let f0 = mix(iorF0, baseColor, metallic);
  let F = fresnelSchlickVec(vdh, f0);
  let D = ggxD(ndh, roughness);
  let G = smithG(ndv, ndl, roughness);
  let spec = (F * D * G) / max(4.0 * ndv * ndl, 1e-4);

  let kD = (vec3<f32>(1.0) - F) * (1.0 - metallic) * (1.0 - transmission);
  var out = (kD * (baseColor / PI) + spec) * lightCol * ndl;

  // Clearcoat second dielectric GGX lobe with base-layer attenuation.
  if (clearcoat > 1e-3) {
    let Fc = fresnelSchlickVec(vdh, vec3<f32>(0.04)) * clearcoat;
    let Dc = ggxD(ndh, clearcoatRough);
    let Gc = smithG(ndv, ndl, clearcoatRough);
    let coatSpec = (Fc * Dc * Gc) / max(4.0 * ndv * ndl, 1e-4);
    out = out * (vec3<f32>(1.0) - Fc) + coatSpec * lightCol * ndl;
  }

  // Velvet Sheen (Charlie BRDF) lobe.
  let sheenMax = max(sheenColor.r, max(sheenColor.g, sheenColor.b));
  if (sheenMax > 1e-3) {
    let Ds = charlieD(ndh, sheenRough);
    let Vs = charlieV(ndv, ndl, sheenRough);
    let sheenBrdf = sheenColor * (Ds * Vs);
    let sheenAtten = clamp(1.0 - sheenMax * max(pow(1.0 - ndv, 3.0), 0.15), 0.0, 1.0);
    out = out * sheenAtten + sheenBrdf * lightCol * ndl;
  }
  return out;
}

@fragment
fn fs(input: VsOut) -> @location(0) vec4<f32> {
  let baseSample = textureSampleLevel(baseTex, matSamp, input.uv, 0.0);
  let normSample = textureSampleLevel(normalTex, matSamp, input.uv, 0.0);

  let base = mat.baseColor.rgb * baseSample.rgb;
  let alpha = mat.baseColor.a * baseSample.a;
  if (mat.emissiveAndCutoff.w > 0.0 && alpha < mat.emissiveAndCutoff.w) {
    discard;
  }
  if (mat.attenuationAndFlags.w > 0.5) {
    return vec4<f32>(base + mat.emissiveAndCutoff.rgb, alpha);
  }

  let Ngeom = normalize(input.worldNormal);
  let T = normalize(input.tangent.xyz - Ngeom * dot(Ngeom, input.tangent.xyz));
  let B = cross(Ngeom, T) * input.tangent.w;
  let tsN = normSample.xyz * 2.0 - vec3<f32>(1.0);
  let N = normalize(Ngeom + (T * tsN.x + B * tsN.y) * 0.25);

  let V = normalize(frame.cameraPos.xyz - input.worldPos);
  let ndv = max(dot(N, V), 1e-3);

  let metallic = clamp(mat.mrClearcoat.x, 0.0, 1.0);
  let roughness = clamp(mat.mrClearcoat.y, 0.045, 1.0);
  let clearcoat = clamp(mat.mrClearcoat.z, 0.0, 1.0);
  let clearcoatRough = clamp(mat.mrClearcoat.w, 0.045, 1.0);
  let sheenColor = mat.sheenTrans.rgb;
  let sheenRough = clamp(mat.sheenTrans.w, 0.08, 1.0);
  let transmission = clamp(mat.transmissionParams.x, 0.0, 1.0);
  let ior = max(mat.transmissionParams.y, 1.01);
  let thickness = max(mat.transmissionParams.z, 0.0);
  let attenDist = max(mat.transmissionParams.w, 0.005);
  let attenColor = clamp(mat.attenuationAndFlags.rgb, vec3<f32>(0.01), vec3<f32>(1.0));

  let f0Dielectric = ((ior - 1.0) / (ior + 1.0)) * ((ior - 1.0) / (ior + 1.0));
  let iorF0 = vec3<f32>(f0Dielectric);

  // Sun directional light with CSM + PCSS shadows.
  let sunDir = normalize(frame.sunDirIntensity.xyz);
  let sunColor = frame.sunColorAmbient.rgb * frame.sunDirIntensity.w;
  let sunNdl = max(dot(N, sunDir), 0.0);
  let shadow = sampleCsmPcss(input.shadowPos0, input.shadowPos1, input.shadowPos2, input.viewZ, sunNdl);

  var directLit = evalLightBrdf(
    N, V, sunDir, sunColor, base, metallic, roughness,
    clearcoat, clearcoatRough, sheenColor, sheenRough, transmission, iorF0,
  ) * shadow;

  // Forward+ clustered lights lookup using pixel screen & slice coordinates.
  let cxMax = u32(max(frame.clusterNearParams.x, 1.0));
  let cyMax = u32(max(frame.clusterNearParams.y, 1.0));
  let czMax = u32(max(frame.clusterNearParams.z, 1.0));
  let zNear = max(frame.clusterNearParams.w, 0.01);
  let zFar = max(frame.viewportFarEnv.z, zNear + 0.1);
  let fx = clamp(u32((input.clipPos.x / max(frame.viewportFarEnv.x, 1.0)) * f32(cxMax)), 0u, cxMax - 1u);
  let fy = clamp(u32((input.clipPos.y / max(frame.viewportFarEnv.y, 1.0)) * f32(cyMax)), 0u, cyMax - 1u);
  let sliceRatio = clamp(log(max(input.viewZ, zNear) / zNear) / max(log(zFar / zNear), 1e-4), 0.0, 0.9999);
  let fz = clamp(u32(sliceRatio * f32(czMax)), 0u, czMax - 1u);
  let cid = fx + fy * cxMax + fz * cxMax * cyMax;

  let gridEntry = clusterGrid[cid];
  let cOff = gridEntry.x;
  let cCnt = min(gridEntry.y, 32u);
  for (var ci: u32 = 0u; ci < cCnt; ci = ci + 1u) {
    let li = clusterIndices[cOff + ci];
    let l = lights[li];
    let kind = l.spotKind.y;
    var L = vec3<f32>(0.0, 1.0, 0.0);
    var atten: f32 = 1.0;
    if (kind < 0.5) {
      L = normalize(-l.dirInner.xyz);
    } else {
      let toL = l.posRadius.xyz - input.worldPos;
      let dist = length(toL);
      L = toL / max(dist, 1e-4);
      let radius = max(l.posRadius.w, 0.05);
      let falloff = clamp(1.0 - pow(dist / radius, 4.0), 0.0, 1.0);
      atten = (falloff * falloff) / max(dist * dist + 0.25, 0.25);
      if (kind > 1.5) {
        let theta = dot(-L, normalize(l.dirInner.xyz));
        let spot = smoothstep(l.spotKind.x, max(l.dirInner.w, l.spotKind.x + 0.001), theta);
        atten = atten * spot;
      }
    }
    directLit = directLit + evalLightBrdf(
      N, V, L, l.colorIntensity.rgb * (l.colorIntensity.w * atten),
      base, metallic, roughness, clearcoat, clearcoatRough, sheenColor, sheenRough, transmission, iorF0,
    );
  }

  // IBL / Environment reflection + Sheen ambient + Beer-Lambert volumetric transmission.
  let R = reflect(-V, N);
  let envCol = textureSampleLevel(envMap, envSamp, dirToEquirectUv(R), roughness * 4.0).rgb * frame.viewportFarEnv.w;
  let coatEnv = textureSampleLevel(envMap, envSamp, dirToEquirectUv(R), clearcoatRough * 4.0).rgb * frame.viewportFarEnv.w;
  let refrDir = refract(-V, N, 1.0 / ior);
  let refrUv = dirToEquirectUv(select(-V, normalize(refrDir), dot(refrDir, refrDir) > 1e-4));
  let refrEnv = textureSampleLevel(envMap, envSamp, refrUv, roughness * 2.0).rgb * frame.viewportFarEnv.w;

  let beerCoeff = (vec3<f32>(1.0) - attenColor) / attenDist;
  let beerAtten = exp(-beerCoeff * thickness);
  let transmitted = (refrEnv * base + sunColor * 0.15 * base) * beerAtten * transmission;

  let fEnv = fresnelSchlickVec(ndv, mix(iorF0, base, metallic));
  let ambientDiff = base * (1.0 - metallic) * (1.0 - transmission) * frame.sunColorAmbient.w * frame.sunColorAmbient.rgb;
  var iblLit = ambientDiff + envCol * fEnv + transmitted;

  if (clearcoat > 1e-3) {
    let fCoatEnv = fresnelSchlickVec(ndv, vec3<f32>(0.04)) * clearcoat;
    iblLit = iblLit * (vec3<f32>(1.0) - fCoatEnv) + coatEnv * fCoatEnv;
  }
  let sheenAmbient = sheenColor * (pow(clamp(1.0 - ndv, 0.0, 1.0), 4.0) * 0.55) * frame.sunColorAmbient.w;

  let total = directLit + iblLit + sheenAmbient + mat.emissiveAndCutoff.rgb;
  return vec4<f32>(total, alpha);
}
