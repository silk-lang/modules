import * as Camera from '../../core/Camera.ts'
import * as FramePacket from '../../core/FramePacket.ts'
import type * as Geometry from '../../core/Geometry.ts'
import * as Light from '../../core/Light.ts'
import * as Mat4 from '../../core/Mat4.ts'
import * as Material from '../../core/Material.ts'
import * as PostFx from '../../core/PostFx.ts'
import * as Vec3 from '../../core/Vec3.ts'
import type { FontAxisSetting, SvgSecurityMode } from '../../engine/createEngine.ts'
import type * as GfxEngine from '../../effect/GfxEngine.ts'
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
import {
  buildText2dSvg,
  buildVectorPathSvg,
  type CollectedManagedMesh,
  type CollectedManagedSurface,
  type CollectedViewportBinding,
  createManagedResourceState,
  disposeManagedResources,
  isShapedText3dProps,
  type ManagedResourceState,
  syncManagedResources,
} from './managedResources.ts'
import { type PickCandidate, readLocalTransform, readVec3, resolveLeafGeometry } from './raycast.ts'

export type { CompiledScene, TextSlotEntry, TextSlotState } from './compileRead.ts'
export { createManagedResourceState, disposeManagedResources, type ManagedResourceState }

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
  readonly deferredPickNodes: Array<{ readonly node: Silk3dNode; readonly worldMat4: Mat4.Mat4 }>
  readonly managedSurfaces: Array<CollectedManagedSurface>
  readonly managedMeshes: Array<CollectedManagedMesh>
  readonly managedViewports: Array<CollectedViewportBinding>
  readonly lights: Array<Light.PointLight>
  readonly pickables: Array<PickCandidate>
}

type Silk3dNode = SceneTree.Silk3dNode
const utf8Decoder = new TextDecoder('utf-8')
const NO_TEXT_SLOT = -1

const readInt = (val: unknown, fallback: number, min = 1): number =>
  Math.max(min, Math.floor(readNum(val, fallback)))

const readSvgMode = (val: unknown): SvgSecurityMode | undefined =>
  val === 'SecureStatic' ||
  val === 'SecureAnimated' ||
  val === 'HostAssetsStatic' ||
  val === 'HostAssetsAnimated'
    ? val
    : undefined

const readMarkupString = (val: unknown): string => {
  if (typeof val === 'string') return val
  if (val instanceof Uint8Array) return utf8Decoder.decode(val)
  return '<svg xmlns="http://www.w3.org/2000/svg"></svg>'
}

const pushTextDraw = (node: Silk3dNode, worldMat4: Mat4.Mat4, acc: CompileCollector): void => {
  const text = typeof node.props.text === 'string' ? node.props.text : ''
  const weight = readNum(node.props.weight, 700)
  if (isShapedText3dProps(node.props)) {
    const family = typeof node.props.fontFamily === 'string' ? node.props.fontFamily : 'sans-serif'
    const fontSizePx = readNum(node.props.fontSizePx, 36)
    const maxWidthPx = readNum(node.props.maxWidthPx, 0)
    const rtl = readBool(node.props.rtl, false)
    const depth = readNum(node.props.depth, 0.22)
    const bevelSize = readNum(node.props.bevel, 0.02)
    const bevelSegments = readInt(node.props.bevelSegments, 2, 1)
    const scale = readNum(node.props.extrudeScale, 0.025)
    const variations = Array.isArray(node.props.variations)
      ? (node.props.variations as ReadonlyArray<FontAxisSetting>)
      : []
    const varSig = variations.map((v) => `${v.tag}:${v.value}`).join(',')
    acc.managedMeshes.push({
      node,
      worldMat4,
      material: isMaterialLike(node.props.material) ? node.props.material : Material.defaultMaterial,
      unlit: readBool(node.props.unlit, false),
      transparent: readBool(node.props.transparent, false),
      doubleSided: readBool(node.props.doubleSided, false),
      castShadows: readBool(node.props.castShadows, true),
      signature: `st3d\0${text}\0${family}\0${fontSizePx}\0${maxWidthPx}\0${rtl ? 1 : 0}\0${weight}\0${depth}\0${bevelSize}\0${bevelSegments}\0${scale}\0${varSig}`,
      extrude: {
        kind: 'shapedText',
        text,
        options: {
          family,
          fontSizePx,
          maxWidthPx,
          rtl,
          weight,
          depth,
          bevelSize,
          bevelSegments,
          scale,
          variations,
        },
      },
    })
    return
  }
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

const pushManagedSurfaceOrMesh = (
  node: Silk3dNode,
  worldMat4: Mat4.Mat4,
  activeUiNode: Silk3dNode | undefined,
  acc: CompileCollector,
): boolean => {
  const props = node.props
  switch (node.tag) {
    case 'uiOverlay':
    case 'uiPlane': {
      const overlay = node.tag === 'uiOverlay'
      const width = readInt(props.width, 512, 1)
      const height = readInt(props.height, overlay ? 256 : 512, 1)
      const wire = props.wire instanceof Uint8Array ? props.wire : undefined
      acc.managedSurfaces.push({
        node,
        kind: 'ui',
        overlay,
        width,
        height,
        widthWorld: readNum(props.widthWorld, 1.6),
        heightWorld: readNum(props.heightWorld, 1.0),
        opacity: readNum(props.opacity, 1),
        doubleSided: readBool(props.doubleSided, true),
        worldMat4,
        signature: `${node.tag}\0${width}x${height}`,
        wire,
        focused: readBool(props.focused, false),
        markup: undefined,
        mode: undefined,
      })
      return true
    }
    case 'svg': {
      const width = readInt(props.width, 256, 1)
      const height = readInt(props.height, 256, 1)
      const mode = readSvgMode(props.mode)
      const markupText = readMarkupString(props.markup)
      acc.managedSurfaces.push({
        node,
        kind: 'svg',
        overlay: readBool(props.overlay, false),
        width,
        height,
        widthWorld: readNum(props.widthWorld, 1.6),
        heightWorld: readNum(props.heightWorld, 1.0),
        opacity: readNum(props.opacity, 1),
        doubleSided: readBool(props.doubleSided, true),
        worldMat4,
        signature: `svg\0${mode ?? 'default'}\0${width}x${height}\0${markupText}`,
        wire: undefined,
        focused: false,
        markup: markupText,
        mode,
      })
      return true
    }
    case 'text2d': {
      const width = readInt(props.width, 512, 1)
      const height = readInt(props.height, 128, 1)
      const text = typeof props.text === 'string' ? props.text : ''
      const fontSizePx = readNum(props.fontSizePx, Math.round(height * 0.45))
      const fontFamily = typeof props.fontFamily === 'string' ? props.fontFamily : 'sans-serif'
      const color = typeof props.color === 'string' ? props.color : '#f8fafc'
      const markup = buildText2dSvg(text, width, height, fontSizePx, fontFamily, color)
      acc.managedSurfaces.push({
        node,
        kind: 'svg',
        overlay: readBool(props.overlay, false),
        width,
        height,
        widthWorld: readNum(props.widthWorld, 1.6),
        heightWorld: readNum(props.heightWorld, 0.45),
        opacity: readNum(props.opacity, 1),
        doubleSided: readBool(props.doubleSided, true),
        worldMat4,
        signature: `t2d\0${width}x${height}\0${markup}`,
        wire: undefined,
        focused: false,
        markup,
        mode: 'SecureStatic',
      })
      return true
    }
    case 'svg3d': {
      const width = readInt(props.width, 256, 1)
      const height = readInt(props.height, 256, 1)
      const mode = readSvgMode(props.mode) ?? 'SecureStatic'
      const depth = readNum(props.depth, 0.16)
      const bevelSize = readNum(props.bevelSize, 0.015)
      const bevelSegments = readInt(props.bevelSegments, 2, 1)
      const scale = readNum(props.extrudeScale, 0.01)
      const fallbackPlane = readBool(props.fallbackPlane, true)
      const markupText = readMarkupString(props.markup)
      acc.managedMeshes.push({
        node,
        worldMat4,
        material: isMaterialLike(props.material) ? props.material : Material.defaultMaterial,
        unlit: readBool(props.unlit, false),
        transparent: readBool(props.transparent, false),
        doubleSided: readBool(props.doubleSided, false),
        castShadows: readBool(props.castShadows, true),
        signature: `svg3d\0${mode}\0${width}x${height}\0${depth}\0${bevelSize}\0${bevelSegments}\0${scale}\0${fallbackPlane ? 1 : 0}\0${markupText}`,
        extrude: {
          kind: 'svg',
          markup: markupText,
          options: {
            mode,
            width,
            height,
            depth,
            bevelSize,
            bevelSegments,
            scale,
            fallbackPlane,
          },
        },
      })
      return true
    }
    case 'vectorPath': {
      const width = readInt(props.width, 256, 1)
      const height = readInt(props.height, 256, 1)
      const depth = readNum(props.depth, 0)
      const markup = buildVectorPathSvg(width, height, props)
      if (depth > 0) {
        const bevelSize = readNum(props.bevelSize, 0.01)
        const scale = readNum(props.extrudeScale, 0.01)
        acc.managedMeshes.push({
          node,
          worldMat4,
          material: isMaterialLike(props.material) ? props.material : Material.defaultMaterial,
          unlit: readBool(props.unlit, false),
          transparent: readBool(props.transparent, false),
          doubleSided: readBool(props.doubleSided, false),
          castShadows: readBool(props.castShadows, true),
          signature: `vp3d\0${width}x${height}\0${depth}\0${bevelSize}\0${scale}\0${markup}`,
          extrude: {
            kind: 'svg',
            markup,
            options: {
              mode: 'SecureStatic',
              width,
              height,
              depth,
              bevelSize,
              bevelSegments: 2,
              scale,
              fallbackPlane: false,
            },
          },
        })
      } else {
        acc.managedSurfaces.push({
          node,
          kind: 'svg',
          overlay: readBool(props.overlay, false),
          width,
          height,
          widthWorld: readNum(props.widthWorld, 1.6),
          heightWorld: readNum(props.heightWorld, 1.6),
          opacity: readNum(props.opacity, 1),
          doubleSided: readBool(props.doubleSided, true),
          worldMat4,
          signature: `vp2d\0${width}x${height}\0${markup}`,
          wire: undefined,
          focused: false,
          markup,
          mode: 'SecureStatic',
        })
      }
      return true
    }
    case 'viewport3d': {
      if (readBool(props.active, true)) {
        acc.managedViewports.push({
          parentUiNode: activeUiNode,
          canvasSurfaceId: readInt(props.canvasSurfaceId, 1, 1),
        })
      }
      return true
    }
    default:
      return false
  }
}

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
  activeUiNode: Silk3dNode | undefined,
  acc: CompileCollector,
): void => {
  if (pushManagedSurfaceOrMesh(node, worldMat4, activeUiNode, acc)) return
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

const DEFERRED_PICK_TAGS = new Set([
  'text3d',
  'text2d',
  'svg',
  'svg3d',
  'uiPlane',
  'vectorPath',
])

const collectNodePickable = (
  node: Silk3dNode,
  root: Silk3dNode,
  worldMat4: Mat4.Mat4,
  textState: TextSlotState,
  acc: CompileCollector,
): void => {
  if (node.props.pickable === false) return
  if (DEFERRED_PICK_TAGS.has(node.tag)) {
    acc.deferredPickNodes.push({ node, worldMat4 })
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
  activeUiNode: Silk3dNode | undefined,
  textState: TextSlotState,
  acc: CompileCollector,
  ancestorHasBinding: boolean,
  bindings: WeakMap<Silk3dNode, NodeEventBinding> | undefined,
): void => {
  if (node.isTextNode || node.isContainerHost) return
  const hasBinding =
    ancestorHasBinding || (bindings !== undefined && hasPointerHandler(bindings, node))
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
  visitLeafElement(node, parentWorld, worldMat4, activeUiNode, acc)
  if (hasBinding) collectNodePickable(node, root, worldMat4, textState, acc)
  const nextUiNode =
    node.tag === 'uiOverlay' || node.tag === 'uiPlane' ? node : activeUiNode
  const children = node.children
  for (let i = 0; i < children.length; i++) {
    const child = children[i]
    if (child !== undefined) {
      visitNode(child, worldMat4, root, nextUiNode, textState, acc, hasBinding, bindings)
    }
  }
}

export const compileSceneTree = (
  root: Silk3dNode,
  textState: TextSlotState,
  engine: GfxEngine.GfxEngineService,
  bindings?: WeakMap<Silk3dNode, NodeEventBinding>,
  managedState?: ManagedResourceState,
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
    deferredPickNodes: [],
    managedSurfaces: [],
    managedMeshes: [],
    managedViewports: [],
    lights: [],
    pickables: [],
  }
  InstanceSync.beginInstances(acc.instances)
  visitNode(root, Mat4.identity, root, undefined, textState, acc, false, bindings)
  if (acc.textNodes.length > 0 || textState.nodeToSlot.size > 0) {
    syncTextResources(textState, acc.textNodes, engine)
    pushTextInstances(acc, textState)
  }
  if (managedState !== undefined) {
    syncManagedResources(
      managedState,
      acc.managedSurfaces,
      acc.managedMeshes,
      acc.managedViewports,
      textState.fontGeneration,
      engine,
    )
  }
  for (const dp of acc.deferredPickNodes) {
    const leaf = resolveLeafGeometry(
      dp.node,
      textState.nodeToSlot,
      textState.metricsBySlot,
      managedState?.meshes,
    )
    if (leaf !== undefined) {
      acc.pickables.push({
        node: dp.node,
        ancestors: SceneTree.ancestorChain(dp.node, root),
        worldMat4: dp.worldMat4,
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
