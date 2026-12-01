struct IndirectCullUniforms {
  planes: array<vec4<f32>, 6>,
  counts: vec4<u32>, // x: drawCount
}

struct BatchCullRecord {
  boundsMin: vec4<f32>,
  boundsMax: vec4<f32>,
  indexCount: u32,
  firstIndex: u32,
  baseVertex: i32,
  drawId: u32,
}

struct DrawIndexedIndirectArgs {
  indexCount: u32,
  instanceCount: u32,
  firstIndex: u32,
  baseVertex: i32,
  firstInstance: u32,
}

@group(0) @binding(0) var<uniform> uCull: IndirectCullUniforms;
@group(0) @binding(1) var<storage, read> records: array<BatchCullRecord>;
@group(0) @binding(2) var<storage, read_write> indirectArgs: array<DrawIndexedIndirectArgs>;
@group(0) @binding(3) var<storage, read_write> stats: array<atomic<u32>>;

@compute @workgroup_size(64)
fn cs_main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let idx = gid.x;
  if (idx >= uCull.counts.x) {
    return;
  }
  let rec = records[idx];
  let bMin = rec.boundsMin.xyz;
  let bMax = rec.boundsMax.xyz;

  var visible = true;
  for (var pi: u32 = 0u; pi < 6u; pi = pi + 1u) {
    let plane = uCull.planes[pi];
    let px = select(bMin.x, bMax.x, plane.x >= 0.0);
    let py = select(bMin.y, bMax.y, plane.y >= 0.0);
    let pz = select(bMin.z, bMax.z, plane.z >= 0.0);
    if (plane.x * px + plane.y * py + plane.z * pz + plane.w < 0.0) {
      visible = false;
      break;
    }
  }

  indirectArgs[idx].indexCount = rec.indexCount;
  indirectArgs[idx].instanceCount = select(0u, 1u, visible);
  indirectArgs[idx].firstIndex = rec.firstIndex;
  indirectArgs[idx].baseVertex = rec.baseVertex;
  indirectArgs[idx].firstInstance = 0u;

  if (visible) {
    atomicAdd(&stats[0], 1u);
  }
}
