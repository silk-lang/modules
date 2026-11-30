import type * as Camera from './Camera.ts'
import * as Err from './Error.ts'
import * as Geometry from './Geometry.ts'
import type * as Light from './Light.ts'
import * as PostFx from './PostFx.ts'
import type * as SceneFrame from './SceneFrame.ts'
import {
  FLAG_AGX,
  FLAG_BLOOM,
  FLAG_CLUSTERED,
  FLAG_DOF,
  FLAG_GTAO,
  FLAG_ORB_ENABLED,
  FLAG_SHADOWS,
  FLAG_SMAA,
  HEADER_BYTES,
  invalidPacket,
  LIGHT_STRIDE,
  MAGIC,
  MAX_LIGHTS,
  MAX_MESHES,
  MESH_STRIDE,
  readMat4,
  VERSION,
} from './framePacketConsts.ts'

interface DecodedHeader {
  readonly meshCount: number
  readonly lightCount: number
  readonly mood: PostFx.Mood
  readonly timeSec: number
  readonly aspect: number
  readonly camera: Camera.Camera
  readonly canonicalCamera: Camera.CanonicalCamera
  readonly sun: Light.SunLight
  readonly postfx: PostFx.PostFxConfig
  readonly prismOrb: PostFx.PrismOrbConfig
}

const decodeCameraFromView = (
  view: DataView,
): {
  readonly camera: Camera.Camera
  readonly canonicalCamera: Camera.CanonicalCamera
  readonly aspect: number
} => {
  const camera: Camera.Camera = {
    eye: {
      x: view.getFloat32(64, true),
      y: view.getFloat32(68, true),
      z: view.getFloat32(72, true),
    },
    target: {
      x: view.getFloat32(80, true),
      y: view.getFloat32(84, true),
      z: view.getFloat32(88, true),
    },
    up: {
      x: view.getFloat32(96, true),
      y: view.getFloat32(100, true),
      z: view.getFloat32(104, true),
    },
    fovYRad: view.getFloat32(60, true),
    near: view.getFloat32(76, true),
    far: view.getFloat32(92, true),
  }
  const aspect = view.getFloat32(108, true)
  return {
    camera,
    aspect,
    canonicalCamera: {
      ...camera,
      aspect,
      viewProj: readMat4(view, 112),
      invViewProj: readMat4(view, 176),
    },
  }
}

const buildDecodedHeader = (
  view: DataView,
  meshCount: number,
  lightCount: number,
  mood: PostFx.Mood,
): DecodedHeader => {
  const flags = view.getUint32(36, true)
  const cam = decodeCameraFromView(view)
  return {
    meshCount,
    lightCount,
    mood,
    timeSec: view.getFloat32(40, true),
    aspect: cam.aspect,
    camera: cam.camera,
    canonicalCamera: cam.canonicalCamera,
    sun: {
      directionToLight: {
        x: view.getFloat32(240, true),
        y: view.getFloat32(244, true),
        z: view.getFloat32(248, true),
      },
      intensity: view.getFloat32(252, true),
      color: {
        x: view.getFloat32(256, true),
        y: view.getFloat32(260, true),
        z: view.getFloat32(264, true),
      },
      shadows: (flags & FLAG_SHADOWS) !== 0,
    },
    postfx: {
      clustered: (flags & FLAG_CLUSTERED) !== 0,
      gtao: (flags & FLAG_GTAO) !== 0,
      dof: (flags & FLAG_DOF) !== 0,
      bloom: (flags & FLAG_BLOOM) !== 0,
      smaa: (flags & FLAG_SMAA) !== 0,
      agx: (flags & FLAG_AGX) !== 0,
      exposure: view.getFloat32(44, true),
      bloomIntensity: view.getFloat32(48, true),
      focusDist: view.getFloat32(52, true),
      dofBlur: view.getFloat32(56, true),
    },
    prismOrb: { enabled: (flags & FLAG_ORB_ENABLED) !== 0, modelMat4: readMat4(view, 272) },
  }
}

const decodeHeader = (view: DataView, byteLength: number): DecodedHeader | Err.GfxError => {
  const magic = view.getUint32(0, true)
  const version = view.getUint32(4, true)
  const totalBytes = view.getUint32(8, true)
  const headerBytes = view.getUint32(12, true)
  const meshCount = view.getUint32(16, true)
  const meshStride = view.getUint32(20, true)
  const lightCount = view.getUint32(24, true)
  const lightStride = view.getUint32(28, true)

  if (
    magic !== MAGIC ||
    version !== VERSION ||
    headerBytes !== HEADER_BYTES ||
    meshStride !== MESH_STRIDE ||
    lightStride !== LIGHT_STRIDE ||
    meshCount > MAX_MESHES ||
    lightCount > MAX_LIGHTS ||
    totalBytes !== byteLength ||
    totalBytes !== HEADER_BYTES + meshCount * MESH_STRIDE + lightCount * LIGHT_STRIDE
  ) {
    return invalidPacket('header mismatch or corrupt byte counts')
  }

  const mood = PostFx.wireToMood(view.getUint32(32, true))
  if (mood === undefined) return invalidPacket('unknown mood id')
  return buildDecodedHeader(view, meshCount, lightCount, mood)
}

const decodeMaterial = (
  view: DataView,
  base: number,
  attenWire: number,
): SceneFrame.MeshDraw['material'] => ({
  baseColor: {
    r: view.getFloat32(base + 0, true),
    g: view.getFloat32(base + 4, true),
    b: view.getFloat32(base + 8, true),
    a: view.getFloat32(base + 12, true),
  },
  emissive: {
    x: view.getFloat32(base + 16, true),
    y: view.getFloat32(base + 20, true),
    z: view.getFloat32(base + 24, true),
  },
  alphaCutoff: view.getFloat32(base + 28, true),
  metallic: view.getFloat32(base + 32, true),
  roughness: view.getFloat32(base + 36, true),
  clearcoat: view.getFloat32(base + 40, true),
  clearcoatRoughness: view.getFloat32(base + 44, true),
  sheenColor: {
    x: view.getFloat32(base + 48, true),
    y: view.getFloat32(base + 52, true),
    z: view.getFloat32(base + 56, true),
  },
  sheenRoughness: view.getFloat32(base + 60, true),
  transmission: view.getFloat32(base + 64, true),
  ior: view.getFloat32(base + 68, true),
  thickness: view.getFloat32(base + 72, true),
  attenuationDistance: attenWire === 0 ? Number.POSITIVE_INFINITY : attenWire,
  attenuationColor: {
    x: view.getFloat32(base + 80, true),
    y: view.getFloat32(base + 84, true),
    z: view.getFloat32(base + 88, true),
  },
})

const decodeMesh = (
  view: DataView,
  off: number,
  index: number,
): SceneFrame.MeshDraw | Err.GfxError => {
  const geom = Geometry.wireToGeometryKind(view.getUint32(off + 0, true))
  if (geom === undefined) return invalidPacket(`unknown geometryKind at mesh ${index}`)
  const rawSlot = view.getUint32(off + 4, true)
  const meshFlags = view.getUint32(off + 8, true)
  const attenWire = view.getFloat32(off + 156, true)

  return {
    geometry: geom,
    ...(geom === 'text3d' ? { textSlot: rawSlot } : {}),
    unlit: (meshFlags & 1) !== 0,
    modelMat4: readMat4(view, off + 16),
    material: decodeMaterial(view, off + 80, attenWire),
  }
}

const decodeLight = (view: DataView, off: number): Light.PointLight => ({
  position: {
    x: view.getFloat32(off + 0, true),
    y: view.getFloat32(off + 4, true),
    z: view.getFloat32(off + 8, true),
  },
  range: view.getFloat32(off + 12, true),
  color: {
    x: view.getFloat32(off + 16, true),
    y: view.getFloat32(off + 20, true),
    z: view.getFloat32(off + 24, true),
  },
  intensity: view.getFloat32(off + 28, true),
  showOrb: view.getUint32(off + 32, true) !== 0,
  orbRadius: view.getFloat32(off + 36, true),
})

export const decodePacketSync = (bytes: Uint8Array): SceneFrame.SceneFrame | Err.GfxError => {
  if (bytes.byteLength < HEADER_BYTES) {
    return invalidPacket(`packet too short: ${bytes.byteLength}`)
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const header = decodeHeader(view, bytes.byteLength)
  if (header instanceof Err.GfxError) return header

  const meshes: Array<SceneFrame.MeshDraw> = []
  for (let i = 0; i < header.meshCount; i++) {
    const mesh = decodeMesh(view, HEADER_BYTES + i * MESH_STRIDE, i)
    if (mesh instanceof Err.GfxError) return mesh
    meshes.push(mesh)
  }

  const lightsStart = HEADER_BYTES + header.meshCount * MESH_STRIDE
  const lights: Array<Light.PointLight> = []
  for (let i = 0; i < header.lightCount; i++) {
    lights.push(decodeLight(view, lightsStart + i * LIGHT_STRIDE))
  }

  return {
    mood: header.mood,
    timeSec: header.timeSec,
    aspect: header.aspect,
    camera: header.camera,
    canonicalCamera: header.canonicalCamera,
    sun: header.sun,
    postfx: header.postfx,
    prismOrb: header.prismOrb,
    meshes,
    lights,
  }
}
