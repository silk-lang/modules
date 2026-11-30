struct ClusterLight {
  posRadius: vec4<f32>,
  colorIntensity: vec4<f32>,
  dirInner: vec4<f32>,
  spotKind: vec4<f32>,
}

struct ClusterParams {
  invProj: mat4x4<f32>,
  view: mat4x4<f32>,
  params: vec4<f32>, // x: zNear, y: zFar, z: lightCount, w: clusterCount
}

@group(0) @binding(0) var<uniform> uParams: ClusterParams;
@group(0) @binding(1) var<storage, read> lights: array<ClusterLight>;
@group(0) @binding(2) var<storage, read_write> clusterGrid: array<vec4<u32>>;
@group(0) @binding(3) var<storage, read_write> clusterIndices: array<u32>;

const CLUSTER_X: u32 = 8u;
const CLUSTER_Y: u32 = 4u;
const CLUSTER_Z: u32 = 8u;
const MAX_PER_CLUSTER: u32 = 32u;

fn unprojectToViewRay(ndcX: f32, ndcY: f32) -> vec3<f32> {
  let clip = vec4<f32>(ndcX, ndcY, 1.0, 1.0);
  let viewPt = uParams.invProj * clip;
  let v3 = viewPt.xyz / max(abs(viewPt.w), 1e-6);
  let signZ = select(1.0, -1.0, viewPt.w < 0.0);
  return v3 * signZ;
}

fn lineIntersectZPlane(a: vec3<f32>, zPlane: f32) -> vec3<f32> {
  let scale = zPlane / select(a.z, -1e-5, abs(a.z) < 1e-5);
  return a * scale;
}

@compute @workgroup_size(64)
fn cs_main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let cid = gid.x;
  let totalClusters = CLUSTER_X * CLUSTER_Y * CLUSTER_Z;
  if (cid >= totalClusters) {
    return;
  }

  let cx = cid % CLUSTER_X;
  let cy = (cid / CLUSTER_X) % CLUSTER_Y;
  let cz = cid / (CLUSTER_X * CLUSTER_Y);

  let x0 = (f32(cx) / f32(CLUSTER_X)) * 2.0 - 1.0;
  let x1 = (f32(cx + 1u) / f32(CLUSTER_X)) * 2.0 - 1.0;
  // Screen top (cy = 0) maps to NDC +1.0, bottom to -1.0.
  let y1 = 1.0 - (f32(cy) / f32(CLUSTER_Y)) * 2.0;
  let y0 = 1.0 - (f32(cy + 1u) / f32(CLUSTER_Y)) * 2.0;

  let zNear = max(uParams.params.x, 0.01);
  let zFar = max(uParams.params.y, zNear + 0.1);
  let sliceNear = -zNear * pow(zFar / zNear, f32(cz) / f32(CLUSTER_Z));
  let sliceFar = -zNear * pow(zFar / zNear, f32(cz + 1u) / f32(CLUSTER_Z));

  let r00 = unprojectToViewRay(x0, y0);
  let r10 = unprojectToViewRay(x1, y0);
  let r01 = unprojectToViewRay(x0, y1);
  let r11 = unprojectToViewRay(x1, y1);

  let p00n = lineIntersectZPlane(r00, sliceNear);
  let p10n = lineIntersectZPlane(r10, sliceNear);
  let p01n = lineIntersectZPlane(r01, sliceNear);
  let p11n = lineIntersectZPlane(r11, sliceNear);

  let p00f = lineIntersectZPlane(r00, sliceFar);
  let p10f = lineIntersectZPlane(r10, sliceFar);
  let p01f = lineIntersectZPlane(r01, sliceFar);
  let p11f = lineIntersectZPlane(r11, sliceFar);

  let aabbMin = min(
    min(min(p00n, p10n), min(p01n, p11n)),
    min(min(p00f, p10f), min(p01f, p11f)),
  );
  let aabbMax = max(
    max(max(p00n, p10n), max(p01n, p11n)),
    max(max(p00f, p10f), max(p01f, p11f)),
  );

  let lightCount = u32(uParams.params.z + 0.5);
  let baseOffset = cid * MAX_PER_CLUSTER;
  var assigned: u32 = 0u;

  for (var li: u32 = 0u; li < lightCount; li = li + 1u) {
    let l = lights[li];
    let kind = l.spotKind.y;
    var visible = false;
    if (kind < 0.5) {
      visible = true;
    } else {
      let centerVS = (uParams.view * vec4<f32>(l.posRadius.xyz, 1.0)).xyz;
      let radius = max(l.posRadius.w, 0.01);
      let closest = clamp(centerVS, aabbMin, aabbMax);
      let delta = centerVS - closest;
      visible = dot(delta, delta) <= radius * radius;
    }
    if (visible && assigned < MAX_PER_CLUSTER) {
      clusterIndices[baseOffset + assigned] = li;
      assigned = assigned + 1u;
    }
  }

  clusterGrid[cid] = vec4<u32>(baseOffset, assigned, 0u, 0u);
}
