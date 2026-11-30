import * as Camera from '../../core/Camera.ts'
import * as FramePacket from '../../core/FramePacket.ts'
import type * as Geometry from '../../core/Geometry.ts'
import type * as GfxEngine from '../../effect/GfxEngine.ts'
import * as Light from '../../core/Light.ts'
import * as Mat4 from '../../core/Mat4.ts'
import * as Material from '../../core/Material.ts'
import * as PostFx from '../../core/PostFx.ts'
import * as Vec3 from '../../core/Vec3.ts'
import type { NodeEventBinding } from '../PointerGesture.ts'
import * as SceneTree from '../SceneTree.ts'
import {
  type CollectedTextNode,
  type CompiledScene,
  hasPointerHandler,
  isMaterialLike,
  isMood,
  isPrimitiveGeometry,
  readBool,
  readCameraNode,
  readNum,
  readPostFxNode,
  readShaderGraphNode,
  readSunNode,
  syncTextResources,
  type TextSlotState,
} from './compileRead.ts'
import { pushBatch } from './instanceBatch.ts'
import * as InstanceSync from './instanceSync.ts'
import { type PickCandidate, readLocalTransform, readVec3, resolveLeafGeometry } from './raycast.ts'

export type { CompiledScene, TextSlotEntry, TextSlotState } from './compileRead.ts'

export const createTextSlotState = (): TextSlotState => ({
  slots: new Map(),
  nodeToSlot: new Map(),
  metricsBySlot: new Map(),
  fontGeneration: 0,
})

interface CompileCollector {
  mood: PostFx.Mood
  camera: Camera.Camera
  sun: Light.SunLight
  postfx: PostFx.PostFxConfig
  prismOrb: PostFx.PrismOrbConfig
  shaderGraph: PostFx.ShaderGraphSpec | undefined
  readonly instances: InstanceSync.InstanceSync
  readonly textNodes: Array<CollectedTextNode>
  readonly textPickNodes: Array<{ readonly node: Silk3dNode; readonly worldMat4: Mat4.Mat4 }>
  readonly lights: Array<Light.PointLight>
  readonly pickables: Array<PickCandidate>
}

type Silk3dNode = SceneTree.Silk3dNode

const pushTextDraw = (node: Silk3dNode, worldMat4: Mat4.Mat4, acc: CompileCollector): void => {
  const text = typeof node.props.text === 'string' ? node.props.text : ''
  const weight = readNum(node.props.weight, 700)
  const depth = readNum(node.props.depth, 0.22)
  const bevel = readNum(node.props.bevel, 0.02)
  acc.textNodes.push({
    node,
    text,
    options: { weight, depth, bevel },
    signature: `${text}\0${weight}\0${depth}\0${bevel}`,
    worldMat4,
    material: isMaterialLike(node.props.material) ? node.props.material : Material.defaultMaterial,
    unlit: readBool(node.props.unlit, false),
  })
}

const NO_TEXT_SLOT = -1

const meshGeometry = (node: Silk3dNode): Geometry.PrimitiveGeometryKind =>
  isPrimitiveGeometry(node.props.geometry) ? node.props.geometry : 'box'

const meshMaterial = (node: Silk3dNode): Material.PhysicalMaterial =>
  isMaterialLike(node.props.material) ? node.props.material : Material.defaultMaterial

/** Claims the mesh's instance and tells the engine what it draws. Returns its slot, or -1. */
const claimMesh = (node: Silk3dNode, instances: InstanceSync.InstanceSync): number => {
  const slot = InstanceSync.claimSlot(instances)
  if (slot >= 0) {
    InstanceSync.setSlotSpec(
      instances,
      slot,
      meshGeometry(node),
      NO_TEXT_SLOT,
      readBool(node.props.unlit, false),
      meshMaterial(node),
    )
  }
  return slot
}

/** Draws every text node whose mesh the engine holds, after the scene's meshes. */
const pushTextInstances = (acc: CompileCollector, textState: TextSlotState): void => {
  // Extruding text allocates in the engine, which can move the table's arrays.
  InstanceSync.refreshViews(acc.instances)
  for (const item of acc.textNodes) {
    const textSlot = textState.nodeToSlot.get(item.node)
    if (textSlot === undefined || !textState.metricsBySlot.has(textSlot)) continue
    const slot = InstanceSync.claimSlot(acc.instances)
    if (slot < 0) return
    InstanceSync.setSlotSpec(acc.instances, slot, 'text3d', textSlot, item.unlit, item.material)
    InstanceSync.placeByMatrix(acc.instances, slot, item.worldMat4)
  }
}

const visitLeafElement = (
  node: Silk3dNode,
  parentWorld: Mat4.Mat4,
  worldMat4: Mat4.Mat4,
  acc: CompileCollector,
): void => {
  if (node.tag === 'scene' && isMood(node.props.mood)) acc.mood = node.props.mood
  else if (node.tag === 'camera') acc.camera = readCameraNode(node.props)
  else if (node.tag === 'directionalLight') acc.sun = readSunNode(node.props)
  else if (node.tag === 'postFx') acc.postfx = readPostFxNode(node.props)
  else if (node.tag === 'prismOrb') {
    acc.prismOrb = { enabled: readBool(node.props.enabled, true), modelMat4: worldMat4 }
  } else if (node.tag === 'shaderGraph') acc.shaderGraph = readShaderGraphNode(node.props)
  else if (node.tag === 'pointLight' && acc.lights.length < FramePacket.MAX_LIGHTS) {
    const pos = Mat4.transformPoint(parentWorld, readVec3(node.props.position, Vec3.zero))
    acc.lights.push(
      Light.makePointLight(pos, readVec3(node.props.color, Vec3.one), {
        intensity: readNum(node.props.intensity, 1.5),
        range: readNum(node.props.range, 3.6),
        showOrb: readBool(node.props.showOrb, false),
        orbRadius: readNum(node.props.orbRadius, 0.045),
      }),
    )
  } else if (node.tag === 'mesh') {
    const slot = claimMesh(node, acc.instances)
    if (slot >= 0) InstanceSync.placeByMatrix(acc.instances, slot, worldMat4)
  } else if (node.tag === 'instances') pushBatch(acc.instances, node, worldMat4)
  else if (node.tag === 'text3d') pushTextDraw(node, worldMat4, acc)
}

const collectNodePickable = (
  node: Silk3dNode,
  root: Silk3dNode,
  worldMat4: Mat4.Mat4,
  textState: TextSlotState,
  acc: CompileCollector,
): void => {
  if (node.props.pickable === false) return
  if (node.tag === 'text3d') {
    acc.textPickNodes.push({ node, worldMat4 })
    return
  }
  const leaf = resolveLeafGeometry(node, textState.nodeToSlot, textState.metricsBySlot)
  if (leaf !== undefined) {
    acc.pickables.push({
      node,
      ancestors: SceneTree.ancestorChain(node, root),
      worldMat4,
      ...leaf,
    })
  }
}

const visitNode = (
  node: Silk3dNode,
  parentWorld: Mat4.Mat4,
  root: Silk3dNode,
  textState: TextSlotState,
  acc: CompileCollector,
  ancestorHasBinding: boolean,
  bindings: WeakMap<Silk3dNode, NodeEventBinding> | undefined,
): void => {
  if (node.isTextNode || node.isContainerHost) return
  const hasBinding =
    ancestorHasBinding || (bindings !== undefined && hasPointerHandler(bindings, node))
  // A mesh that nothing else needs the matrix of (no parent moves it, no child or pointer reads
  // it) hands its position, rotation and scale to the engine, which builds the matrix.
  if (
    node.tag === 'mesh' &&
    parentWorld === Mat4.identity &&
    !hasBinding &&
    node.children.length === 0 &&
    node !== root
  ) {
    const slot = claimMesh(node, acc.instances)
    if (slot >= 0) InstanceSync.placeByProps(acc.instances, slot, node)
    return
  }
  const local = node === root ? Mat4.identity : readLocalTransform(node.props)
  let worldMat4: Mat4.Mat4
  if (local === Mat4.identity) worldMat4 = parentWorld
  else if (parentWorld === Mat4.identity) worldMat4 = local
  else worldMat4 = Mat4.multiplyDirect(parentWorld, local)
  visitLeafElement(node, parentWorld, worldMat4, acc)
  if (hasBinding) collectNodePickable(node, root, worldMat4, textState, acc)
  const children = node.children
  for (let i = 0; i < children.length; i++) {
    const child = children[i]
    if (child !== undefined) {
      visitNode(child, worldMat4, root, textState, acc, hasBinding, bindings)
    }
  }
}

export const compileSceneTree = (
  root: Silk3dNode,
  textState: TextSlotState,
  engine: GfxEngine.GfxEngineService,
  bindings?: WeakMap<Silk3dNode, NodeEventBinding>,
): CompiledScene => {
  const acc: CompileCollector = {
    mood: 'cyber',
    camera: Camera.defaultCamera,
    sun: Light.defaultSunLight,
    postfx: PostFx.defaultPostFx,
    prismOrb: PostFx.defaultPrismOrb,
    shaderGraph: undefined,
    instances: InstanceSync.instanceSyncFor(engine.instances),
    textNodes: [],
    textPickNodes: [],
    lights: [],
    pickables: [],
  }
  InstanceSync.beginInstances(acc.instances)
  visitNode(root, Mat4.identity, root, textState, acc, false, bindings)
  if (acc.textNodes.length > 0 || textState.nodeToSlot.size > 0) {
    syncTextResources(textState, acc.textNodes, engine)
    pushTextInstances(acc, textState)
  }
  for (const tp of acc.textPickNodes) {
    const leaf = resolveLeafGeometry(tp.node, textState.nodeToSlot, textState.metricsBySlot)
    if (leaf !== undefined) {
      acc.pickables.push({
        node: tp.node,
        ancestors: SceneTree.ancestorChain(tp.node, root),
        worldMat4: tp.worldMat4,
        ...leaf,
      })
    }
  }
  const compiled: { -readonly [K in keyof CompiledScene]: CompiledScene[K] } = {
    mood: acc.mood,
    camera: acc.camera,
    sun: acc.sun,
    postfx: acc.postfx,
    prismOrb: acc.prismOrb,
    shaderGraph: acc.shaderGraph,
    instanceCount: 0,
    lights: acc.lights,
    pickables: acc.pickables,
  }
  compiled.instanceCount = InstanceSync.endInstances(acc.instances, compiled)
  return compiled
}
