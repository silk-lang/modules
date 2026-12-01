import { Effect } from 'effect'
import type * as Mat4 from '../../core/Mat4.ts'
import type * as Material from '../../core/Material.ts'
import * as MaterialValues from '../../core/Material.ts'
import type * as Ray from '../../core/Ray.ts'
import * as VectorScene from '../../core/VectorScene.ts'
import type * as GfxEngine from '../../effect/GfxEngine.ts'
import type {
  CustomMeshHandle,
  ShapedTextExtrudeOptions,
  SparseMeshDraw,
  SurfaceHandle,
  SvgExtrudeOptions,
  SvgSecurityMode,
  WorldPlaneConfig,
} from '../../engine/createEngine.ts'
import type { Silk3dNode } from '../SceneTree.ts'

export interface ManagedSurfaceEntry {
  handle: SurfaceHandle
  readonly kind: 'ui' | 'svg'
  width: number
  height: number
  signature: string
  wireRef: Uint8Array | undefined
  wireApplied: boolean
}

export interface ManagedMeshEntry {
  handle: CustomMeshHandle
  signature: string
  bounds: Ray.Aabb
  fontGeneration: number
}

export interface ManagedResourceState {
  readonly surfaces: Map<Silk3dNode, ManagedSurfaceEntry>
  readonly meshes: Map<Silk3dNode, ManagedMeshEntry>
  overlayActive: boolean
  planesActive: boolean
  sparseActive: boolean
  mode2Active: boolean
}

export interface CollectedManagedSurface {
  readonly node: Silk3dNode
  readonly kind: 'ui' | 'svg'
  readonly overlay: boolean
  readonly width: number
  readonly height: number
  readonly widthWorld: number
  readonly heightWorld: number
  readonly opacity: number
  readonly doubleSided: boolean
  readonly worldMat4: Mat4.Mat4
  readonly signature: string
  readonly wire: Uint8Array | undefined
  readonly focused: boolean
  readonly markup: string | Uint8Array | undefined
  readonly mode: SvgSecurityMode | undefined
}

export interface CollectedManagedMesh {
  readonly node: Silk3dNode
  readonly worldMat4: Mat4.Mat4
  readonly material: Material.PhysicalMaterial
  readonly unlit: boolean
  readonly transparent: boolean
  readonly doubleSided: boolean
  readonly castShadows: boolean
  readonly signature: string
  readonly extrude:
    | { readonly kind: 'shapedText'; readonly text: string; readonly options: ShapedTextExtrudeOptions }
    | { readonly kind: 'svg'; readonly markup: string | Uint8Array; readonly options: SvgExtrudeOptions }
}

export interface CollectedViewportBinding {
  readonly parentUiNode: Silk3dNode | undefined
  readonly canvasSurfaceId: number
}

export const createManagedResourceState = (): ManagedResourceState => ({
  surfaces: new Map(),
  meshes: new Map(),
  overlayActive: false,
  planesActive: false,
  sparseActive: false,
  mode2Active: false,
})

const escXml = (v: string): string =>
  v
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')

export const isShapedText3dProps = (props: Readonly<Record<string, unknown>>): boolean =>
  props.shaped === true ||
  typeof props.fontFamily === 'string' ||
  typeof props.fontSizePx === 'number' ||
  typeof props.maxWidthPx === 'number' ||
  typeof props.bevelSegments === 'number' ||
  typeof props.extrudeScale === 'number' ||
  typeof props.rtl === 'boolean' ||
  Array.isArray(props.variations)

export const buildText2dSvg = (
  text: string,
  width: number,
  height: number,
  fontSizePx: number,
  fontFamily: string,
  color: string,
): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><text x="50%" y="50%" text-anchor="middle" dominant-baseline="central" font-family="${escXml(fontFamily)}" font-size="${fontSizePx}" fill="${escXml(color)}">${escXml(text)}</text></svg>`

export const buildVectorPathSvg = (
  width: number,
  height: number,
  props: Readonly<Record<string, unknown>>,
): string => {
  if (Array.isArray(props.layers)) {
    return VectorScene.buildVectorSvg(width, height, props.layers as ReadonlyArray<VectorScene.VectorLayer>)
  }
  const commands = Array.isArray(props.commands)
    ? (props.commands as ReadonlyArray<VectorScene.PathCommand>)
    : []
  const layer: VectorScene.VectorLayer = {
    id: 'vector-path',
    commands,
    stroke: typeof props.stroke === 'string' ? props.stroke : '#38bdf8',
    strokeWidth: typeof props.strokeWidth === 'number' ? props.strokeWidth : 4,
    fill: typeof props.fill === 'string' ? props.fill : 'none',
    ...(props.trim !== undefined && typeof props.trim === 'object'
      ? { trim: props.trim as VectorScene.TrimRange }
      : {}),
  }
  return VectorScene.buildVectorSvg(width, height, [layer])
}

const syncSurfaceItem = (
  managed: ManagedResourceState,
  item: CollectedManagedSurface,
  engine: GfxEngine.GfxEngineService,
): SurfaceHandle | undefined => {
  const existing = managed.surfaces.get(item.node)
  if (item.kind === 'ui') {
    let entry = existing
    if (entry === undefined || entry.kind !== 'ui') {
      if (existing !== undefined) {
        Effect.runSyncExit(engine.destroySurface(existing.handle).pipe(Effect.ignore))
      }
      const exit = Effect.runSyncExit(engine.createUiSurface(item.width, item.height))
      if (exit._tag !== 'Success') return undefined
      entry = {
        handle: exit.value,
        kind: 'ui',
        width: item.width,
        height: item.height,
        signature: item.signature,
        wireRef: undefined,
        wireApplied: false,
      }
      managed.surfaces.set(item.node, entry)
    } else if (entry.width !== item.width || entry.height !== item.height) {
      Effect.runSyncExit(engine.resizeSurface(entry.handle, item.width, item.height).pipe(Effect.ignore))
      entry.width = item.width
      entry.height = item.height
    }
    if (item.wire !== undefined && (!entry.wireApplied || entry.wireRef !== item.wire)) {
      const wireExit = Effect.runSyncExit(engine.uiApplyMutations(entry.handle, item.wire))
      if (wireExit._tag === 'Success') {
        entry.wireRef = item.wire
        entry.wireApplied = true
      }
    }
    if (item.focused) {
      Effect.runSyncExit(engine.uiFocusSurface(entry.handle).pipe(Effect.ignore))
    }
    return entry.handle
  }

  if (
    existing !== undefined &&
    existing.kind === 'svg' &&
    existing.signature === item.signature &&
    existing.width === item.width &&
    existing.height === item.height
  ) {
    return existing.handle
  }
  if (existing !== undefined) {
    Effect.runSyncExit(engine.destroySurface(existing.handle).pipe(Effect.ignore))
    managed.surfaces.delete(item.node)
  }
  const markup = item.markup ?? '<svg xmlns="http://www.w3.org/2000/svg"></svg>'
  const exit = Effect.runSyncExit(
    item.mode === undefined
      ? engine.createSvgSurface(markup, item.width, item.height)
      : engine.createSvgSurfaceWithMode(markup, item.mode, item.width, item.height),
  )
  if (exit._tag !== 'Success') return undefined
  managed.surfaces.set(item.node, {
    handle: exit.value,
    kind: 'svg',
    width: item.width,
    height: item.height,
    signature: item.signature,
    wireRef: undefined,
    wireApplied: false,
  })
  return exit.value
}

const syncMeshItem = (
  managed: ManagedResourceState,
  item: CollectedManagedMesh,
  fontGeneration: number,
  engine: GfxEngine.GfxEngineService,
): CustomMeshHandle | undefined => {
  const existing = managed.meshes.get(item.node)
  const needsFontCheck = item.extrude.kind === 'shapedText'
  if (
    existing !== undefined &&
    existing.signature === item.signature &&
    (!needsFontCheck || existing.fontGeneration === fontGeneration)
  ) {
    return existing.handle
  }
  if (existing !== undefined) {
    Effect.runSyncExit(engine.destroyCustomMesh(existing.handle).pipe(Effect.ignore))
    managed.meshes.delete(item.node)
  }
  const exit =
    item.extrude.kind === 'shapedText'
      ? Effect.runSyncExit(engine.extrudeShapedText(item.extrude.text, item.extrude.options))
      : Effect.runSyncExit(engine.extrudeSvg(item.extrude.markup, item.extrude.options))
  if (exit._tag !== 'Success') return undefined
  const res = exit.value
  managed.meshes.set(item.node, {
    handle: res.mesh,
    signature: item.signature,
    bounds: {
      min: { x: res.minX, y: res.minY, z: res.minZ },
      max: { x: res.maxX, y: res.maxY, z: res.maxZ },
    },
    fontGeneration,
  })
  return res.mesh
}

export const syncManagedResources = (
  managed: ManagedResourceState,
  surfaces: ReadonlyArray<CollectedManagedSurface>,
  meshes: ReadonlyArray<CollectedManagedMesh>,
  viewports: ReadonlyArray<CollectedViewportBinding>,
  fontGeneration: number,
  engine: GfxEngine.GfxEngineService,
): void => {
  const activeSurfaceNodes = new Set(surfaces.map((s) => s.node))
  for (const [node, entry] of managed.surfaces.entries()) {
    if (!activeSurfaceNodes.has(node)) {
      managed.surfaces.delete(node)
      Effect.runSyncExit(engine.destroySurface(entry.handle).pipe(Effect.ignore))
    }
  }
  const activeMeshNodes = new Set(meshes.map((m) => m.node))
  for (const [node, entry] of managed.meshes.entries()) {
    if (!activeMeshNodes.has(node)) {
      managed.meshes.delete(node)
      Effect.runSyncExit(engine.destroyCustomMesh(entry.handle).pipe(Effect.ignore))
    }
  }

  const overlays: Array<SurfaceHandle> = []
  const planes: Array<WorldPlaneConfig> = []
  const surfaceByNode = new Map<Silk3dNode, SurfaceHandle>()

  for (const item of surfaces) {
    const handle = syncSurfaceItem(managed, item, engine)
    if (handle === undefined) continue
    surfaceByNode.set(item.node, handle)
    if (item.overlay) {
      overlays.push(handle)
    } else {
      planes.push({
        surface: handle,
        modelMat4: item.worldMat4,
        halfWidth: item.widthWorld * 0.5,
        halfHeight: item.heightWorld * 0.5,
        opacity: item.opacity,
        doubleSided: item.doubleSided,
      })
    }
  }

  const sparseDraws: Array<SparseMeshDraw> = []
  for (const item of meshes) {
    const mesh = syncMeshItem(managed, item, fontGeneration, engine)
    if (mesh === undefined) continue
    sparseDraws.push({
      mesh,
      premultipliedAlbedo: false,
      modelMat4: item.worldMat4,
      material: item.material ?? MaterialValues.defaultMaterial,
      doubleSided: item.doubleSided,
      castShadows: item.castShadows,
      unlit: item.unlit,
      transparent: item.transparent,
    })
  }

  if (overlays.length > 0 || managed.overlayActive) {
    managed.overlayActive = overlays.length > 0
    Effect.runSyncExit(engine.setOverlaySurfaces(overlays).pipe(Effect.ignore))
  }
  if (planes.length > 0 || managed.planesActive) {
    managed.planesActive = planes.length > 0
    Effect.runSyncExit(engine.setWorldPlanes(planes).pipe(Effect.ignore))
  }
  if (sparseDraws.length > 0 || managed.sparseActive) {
    managed.sparseActive = sparseDraws.length > 0
    Effect.runSyncExit(engine.setSparseDraws(sparseDraws).pipe(Effect.ignore))
  }

  const firstViewport = viewports[0]
  const boundRoot =
    firstViewport?.parentUiNode === undefined
      ? undefined
      : surfaceByNode.get(firstViewport.parentUiNode)
  if (boundRoot !== undefined) {
    managed.mode2Active = true
    Effect.runSyncExit(
      engine.setMode2Root(boundRoot, firstViewport!.canvasSurfaceId).pipe(Effect.ignore),
    )
  } else if (managed.mode2Active) {
    managed.mode2Active = false
    Effect.runSyncExit(engine.setMode2Root(undefined).pipe(Effect.ignore))
  }
}

export const disposeManagedResources = (
  managed: ManagedResourceState,
  engine: GfxEngine.GfxEngineService,
): void => {
  if (managed.overlayActive) {
    managed.overlayActive = false
    Effect.runSyncExit(engine.setOverlaySurfaces([]).pipe(Effect.ignore))
  }
  if (managed.planesActive) {
    managed.planesActive = false
    Effect.runSyncExit(engine.setWorldPlanes([]).pipe(Effect.ignore))
  }
  if (managed.sparseActive) {
    managed.sparseActive = false
    Effect.runSyncExit(engine.setSparseDraws([]).pipe(Effect.ignore))
  }
  if (managed.mode2Active) {
    managed.mode2Active = false
    Effect.runSyncExit(engine.setMode2Root(undefined).pipe(Effect.ignore))
  }
  for (const entry of managed.surfaces.values()) {
    Effect.runSyncExit(engine.destroySurface(entry.handle).pipe(Effect.ignore))
  }
  managed.surfaces.clear()
  for (const entry of managed.meshes.values()) {
    Effect.runSyncExit(engine.destroyCustomMesh(entry.handle).pipe(Effect.ignore))
  }
  managed.meshes.clear()
}
