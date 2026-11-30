import { Effect } from 'effect'
import * as Camera from '../../core/Camera.ts'
import * as FramePacket from '../../core/FramePacket.ts'
import * as Geometry from '../../core/Geometry.ts'
import type * as GfxEngine from '../../effect/GfxEngine.ts'
import * as Light from '../../core/Light.ts'
import type * as Mat4 from '../../core/Mat4.ts'
import type * as Material from '../../core/Material.ts'
import * as PostFx from '../../core/PostFx.ts'
import type * as SceneFrame from '../../core/SceneFrame.ts'
import * as Vec3 from '../../core/Vec3.ts'
import type { NodeEventBinding } from '../PointerGesture.ts'
import type { Silk3dNode } from '../SceneTree.ts'
import { type PickCandidate, readVec3 } from './raycast.ts'

export interface TextSlotEntry {
  readonly slot: number
  readonly node: Silk3dNode
  readonly signature: string
  readonly fontGeneration: number
}

export interface TextSlotState {
  readonly slots: Map<number, TextSlotEntry>
  readonly nodeToSlot: Map<Silk3dNode, number>
  readonly metricsBySlot: Map<number, SceneFrame.TextMeshMetrics>
  fontGeneration: number
}

export interface CollectedTextNode {
  readonly node: Silk3dNode
  readonly text: string
  readonly options: SceneFrame.TextExtrudeOptions
  readonly signature: string
  readonly worldMat4: Mat4.Mat4
  readonly material: Material.PhysicalMaterial
  readonly unlit: boolean
}

export interface CompiledScene {
  readonly mood: PostFx.Mood
  readonly camera: Camera.Camera
  readonly sun: Light.SunLight
  readonly postfx: PostFx.PostFxConfig
  readonly prismOrb: PostFx.PrismOrbConfig
  readonly shaderGraph: PostFx.ShaderGraphSpec | undefined
  /** Instances this scene put in the engine's instance table. */
  readonly instanceCount: number
  readonly lights: ReadonlyArray<Light.PointLight>
  readonly pickables: ReadonlyArray<PickCandidate>
}

export const hasPointerHandler = (
  bindings: WeakMap<Silk3dNode, NodeEventBinding>,
  node: Silk3dNode,
): boolean => {
  const b = bindings.get(node)
  if (b === undefined) return false
  for (const key in b.handlers) {
    if (Object.hasOwn(b.handlers, key)) return true
  }
  return false
}

export const isMaterialLike = (u: unknown): u is Material.PhysicalMaterial =>
  typeof u === 'object' && u !== null && 'baseColor' in u && 'roughness' in u

export const isMood = (u: unknown): u is PostFx.Mood =>
  u === 'cyber' || u === 'solar' || u === 'aurora' || u === 'forge'

export const isPrimitiveGeometry = (u: unknown): u is Geometry.PrimitiveGeometryKind =>
  u === 'sphere' ||
  u === 'box' ||
  u === 'plane' ||
  u === 'torus' ||
  u === 'cylinder' ||
  u === 'cone'

export const readBool = (val: unknown, fallback: boolean): boolean =>
  typeof val === 'boolean' ? val : fallback

export const readNum = (val: unknown, fallback: number): number =>
  typeof val === 'number' && Number.isFinite(val) ? val : fallback

export const readCameraNode = (props: Readonly<Record<string, unknown>>): Camera.Camera => ({
  eye: readVec3(props.eye, Camera.defaultCamera.eye),
  target: readVec3(props.target, Camera.defaultCamera.target),
  up: readVec3(props.up, Camera.defaultCamera.up),
  fovYRad: readNum(props.fovYRad, Camera.defaultCamera.fovYRad),
  near: readNum(props.near, Camera.defaultCamera.near),
  far: readNum(props.far, Camera.defaultCamera.far),
})

export const readSunNode = (props: Readonly<Record<string, unknown>>): Light.SunLight => ({
  directionToLight: readVec3(props.directionToLight, Light.defaultSunLight.directionToLight),
  color: readVec3(props.color, Light.defaultSunLight.color),
  intensity: readNum(props.intensity, Light.defaultSunLight.intensity),
  shadows: readBool(props.shadows, Light.defaultSunLight.shadows),
})

export const readPostFxNode = (props: Readonly<Record<string, unknown>>): PostFx.PostFxConfig => ({
  clustered: readBool(props.clustered, PostFx.defaultPostFx.clustered),
  gtao: readBool(props.gtao, PostFx.defaultPostFx.gtao),
  dof: readBool(props.dof, PostFx.defaultPostFx.dof),
  bloom: readBool(props.bloom, PostFx.defaultPostFx.bloom),
  smaa: readBool(props.smaa, PostFx.defaultPostFx.smaa),
  agx: readBool(props.agx, PostFx.defaultPostFx.agx),
  exposure: readNum(props.exposure, PostFx.defaultPostFx.exposure),
  bloomIntensity: readNum(props.bloomIntensity, PostFx.defaultPostFx.bloomIntensity),
  focusDist: readNum(props.focusDist, PostFx.defaultPostFx.focusDist),
  dofBlur: readNum(props.dofBlur, PostFx.defaultPostFx.dofBlur),
})

export const readShaderGraphNode = (
  props: Readonly<Record<string, unknown>>,
): PostFx.ShaderGraphSpec => ({
  mood: isMood(props.mood) ? props.mood : 'cyber',
  fresnelPower: readNum(props.fresnelPower, 2.2),
  pulseSpeed: readNum(props.pulseSpeed, 1.0),
  ...(typeof props.waveScale === 'number' ? { waveScale: props.waveScale } : {}),
  ...(typeof props.rimBoost === 'number' ? { rimBoost: props.rimBoost } : {}),
  ...(typeof props.coreFloor === 'number' ? { coreFloor: props.coreFloor } : {}),
  ...(typeof props.metallic === 'number' ? { metallic: props.metallic } : {}),
  ...(typeof props.roughness === 'number' ? { roughness: props.roughness } : {}),
  ...(props.baseColor === undefined ? {} : { baseColor: readVec3(props.baseColor, Vec3.zero) }),
  ...(props.rimColor === undefined ? {} : { rimColor: readVec3(props.rimColor, Vec3.zero) }),
  ...(props.coreColor === undefined ? {} : { coreColor: readVec3(props.coreColor, Vec3.zero) }),
  ...(typeof props.customWgsl === 'string' ? { customWgsl: props.customWgsl } : {}),
})

const findFreeSlot = (slots: ReadonlyMap<number, TextSlotEntry>): number | undefined => {
  for (let slot = 0; slot < FramePacket.MAX_TEXT_SLOTS; slot++) {
    if (!slots.has(slot)) return slot
  }
  return undefined
}

export const syncTextResources = (
  textState: TextSlotState,
  textNodes: ReadonlyArray<CollectedTextNode>,
  engine: GfxEngine.GfxEngineService,
): void => {
  const activeNodes = new Set(textNodes.map((n) => n.node))
  for (const [node, slot] of textState.nodeToSlot.entries()) {
    if (!activeNodes.has(node)) {
      textState.nodeToSlot.delete(node)
      textState.slots.delete(slot)
      textState.metricsBySlot.delete(slot)
      Effect.runSyncExit(engine.clearText(slot).pipe(Effect.ignore))
    }
  }
  for (const item of textNodes) {
    if (item.text.length === 0) continue
    const slot = textState.nodeToSlot.get(item.node) ?? findFreeSlot(textState.slots)
    if (slot === undefined) continue
    const prev = textState.slots.get(slot)
    const needsExtrude =
      prev === undefined ||
      prev.node !== item.node ||
      prev.signature !== item.signature ||
      prev.fontGeneration !== textState.fontGeneration
    textState.nodeToSlot.set(item.node, slot)
    if (!needsExtrude) continue
    const exit = Effect.runSyncExit(engine.setText(slot, item.text, item.options))
    if (exit._tag === 'Success') {
      textState.slots.set(slot, {
        slot,
        node: item.node,
        signature: item.signature,
        fontGeneration: textState.fontGeneration,
      })
      textState.metricsBySlot.set(slot, exit.value)
    }
  }
}
