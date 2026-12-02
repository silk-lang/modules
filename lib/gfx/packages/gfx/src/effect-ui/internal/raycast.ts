import type { Camera, SceneFrame } from '../../effect.ts'
import * as Geometry from '../../core/Geometry.ts'
import * as Mat4 from '../../core/Mat4.ts'
import * as Ray from '../../core/Ray.ts'
import * as Transform from '../../core/Transform.ts'
import * as Vec3 from '../../core/Vec3.ts'
import type { Silk3dNode } from '../SceneTree.ts'
import { isShapedText3dProps, type ManagedMeshEntry } from './managedResources.ts'

export interface PickHit {
  readonly node: Silk3dNode
  readonly ancestors: ReadonlyArray<Silk3dNode>
  readonly distance: number
  readonly point: Vec3.Vec3
  readonly ndcX: number
  readonly ndcY: number
}

export interface RaycastContext {
  readonly root: Silk3dNode
  readonly canonicalCamera: Camera.CanonicalCamera
  readonly hasPointerBinding: (node: Silk3dNode) => boolean
  readonly textNodeSlots: ReadonlyMap<Silk3dNode, number>
  readonly textMetricsBySlot: ReadonlyMap<number, SceneFrame.TextMeshMetrics>
  readonly managedMeshes?: ReadonlyMap<Silk3dNode, ManagedMeshEntry> | undefined
}

export interface PickCandidate {
  readonly node: Silk3dNode
  readonly ancestors: ReadonlyArray<Silk3dNode>
  readonly worldMat4: Mat4.Mat4
  readonly shape: 'sphere' | 'aabb'
  readonly aabb: Ray.Aabb
}

const isVec3Like = (u: unknown): u is Vec3.Vec3 =>
  typeof u === 'object' &&
  u !== null &&
  'x' in u &&
  typeof u.x === 'number' &&
  'y' in u &&
  typeof u.y === 'number' &&
  'z' in u &&
  typeof u.z === 'number'

export const readVec3 = (value: unknown, fallback: Vec3.Vec3): Vec3.Vec3 =>
  isVec3Like(value) ? value : fallback

interface TrsProp {
  readonly x: number
  readonly y: number
  readonly z: number
  readonly rx: number
  readonly ry: number
  readonly rz: number
  readonly s: number
}

const isTrsProp = (u: unknown): u is TrsProp =>
  typeof u === 'object' &&
  u !== null &&
  'x' in u &&
  typeof u.x === 'number' &&
  'y' in u &&
  typeof u.y === 'number' &&
  'z' in u &&
  typeof u.z === 'number' &&
  'rx' in u &&
  typeof u.rx === 'number' &&
  'ry' in u &&
  typeof u.ry === 'number' &&
  'rz' in u &&
  typeof u.rz === 'number' &&
  's' in u &&
  typeof u.s === 'number'

export const readLocalTransform = (props: Readonly<Record<string, unknown>>): Mat4.Mat4 => {
  const trs = props.trs
  if (isTrsProp(trs)) {
    return Transform.fromTrs(
      { x: trs.x, y: trs.y, z: trs.z },
      { x: trs.rx, y: trs.ry, z: trs.rz },
      { x: trs.s, y: trs.s, z: trs.s },
    )
  }
  if (props.position === undefined && props.rotation === undefined && props.scale === undefined) {
    return Mat4.identity
  }
  const pos = readVec3(props.position, Vec3.zero)
  const rot = readVec3(props.rotation, Vec3.zero)
  const rawScale = props.scale
  const scl = typeof rawScale === 'number' ? Vec3.splat(rawScale) : readVec3(rawScale, Vec3.one)
  return Transform.fromTrs(pos, rot, scl)
}

const isPrimitiveGeometry = (u: unknown): u is Geometry.PrimitiveGeometryKind =>
  u === 'sphere' ||
  u === 'box' ||
  u === 'plane' ||
  u === 'torus' ||
  u === 'cylinder' ||
  u === 'cone'

const planeWorldAabb = (props: Readonly<Record<string, unknown>>): Ray.Aabb => {
  const hw =
    typeof props.widthWorld === 'number' && Number.isFinite(props.widthWorld)
      ? Math.max(0.01, props.widthWorld * 0.5)
      : 0.8
  const hh =
    typeof props.heightWorld === 'number' && Number.isFinite(props.heightWorld)
      ? Math.max(0.01, props.heightWorld * 0.5)
      : 0.5
  return {
    min: { x: -hw, y: -hh, z: -0.01 },
    max: { x: hw, y: hh, z: 0.01 },
  }
}

export const resolveLeafGeometry = (
  node: Silk3dNode,
  textNodeSlots: ReadonlyMap<Silk3dNode, number>,
  textMetricsBySlot: ReadonlyMap<number, SceneFrame.TextMeshMetrics>,
  managedMeshes?: ReadonlyMap<Silk3dNode, ManagedMeshEntry>,
): { readonly shape: 'sphere' | 'aabb'; readonly aabb: Ray.Aabb } | undefined => {
  if (node.tag === 'prismOrb') {
    if (node.props.enabled === false) return undefined
    return { shape: 'sphere', aabb: Geometry.primitiveLocalBounds.sphere }
  }
  if (node.tag === 'text3d') {
    if (isShapedText3dProps(node.props)) {
      const managed = managedMeshes?.get(node)
      return { shape: 'aabb', aabb: managed?.bounds ?? Geometry.primitiveLocalBounds.box }
    }
    const slot = textNodeSlots.get(node)
    const metrics = slot === undefined ? undefined : textMetricsBySlot.get(slot)
    const aabb: Ray.Aabb =
      metrics === undefined
        ? Geometry.primitiveLocalBounds.box
        : {
            min: { x: metrics.minX, y: metrics.minY, z: metrics.minZ },
            max: { x: metrics.maxX, y: metrics.maxY, z: metrics.maxZ },
          }
    return { shape: 'aabb', aabb }
  }
  if (node.tag === 'svg3d') {
    const managed = managedMeshes?.get(node)
    return { shape: 'aabb', aabb: managed?.bounds ?? Geometry.primitiveLocalBounds.box }
  }
  if (node.tag === 'vectorPath') {
    const depth = typeof node.props.depth === 'number' ? node.props.depth : 0
    if (depth > 0) {
      const managed = managedMeshes?.get(node)
      return { shape: 'aabb', aabb: managed?.bounds ?? Geometry.primitiveLocalBounds.box }
    }
    if (node.props.overlay === true) return undefined
    return { shape: 'aabb', aabb: planeWorldAabb(node.props) }
  }
  if (node.tag === 'uiPlane') {
    return { shape: 'aabb', aabb: planeWorldAabb(node.props) }
  }
  if (node.tag === 'svg' || node.tag === 'text2d') {
    if (node.props.overlay === true) return undefined
    return { shape: 'aabb', aabb: planeWorldAabb(node.props) }
  }
  if (node.tag !== 'mesh') return undefined
  const kind = node.props.geometry
  if (kind === 'sphere') {
    return { shape: 'sphere', aabb: Geometry.primitiveLocalBounds.sphere }
  }
  const box = isPrimitiveGeometry(kind)
    ? Geometry.primitiveLocalBounds[kind]
    : Geometry.primitiveLocalBounds.box
  return { shape: 'aabb', aabb: box }
}

const collectPickables = (
  node: Silk3dNode,
  parentWorld: Mat4.Mat4,
  ancestors: ReadonlyArray<Silk3dNode>,
  ctx: RaycastContext,
  out: Array<PickCandidate>,
): void => {
  if (node.isTextNode || node.isContainerHost) return
  const local = node === ctx.root ? Mat4.identity : readLocalTransform(node.props)
  let worldMat4: Mat4.Mat4
  if (local === Mat4.identity) worldMat4 = parentWorld
  else if (parentWorld === Mat4.identity) worldMat4 = local
  else worldMat4 = Mat4.multiplyDirect(parentWorld, local)
  const nextAncestors = node === ctx.root ? ancestors : [node, ...ancestors]

  const leaf = resolveLeafGeometry(
    node,
    ctx.textNodeSlots,
    ctx.textMetricsBySlot,
    ctx.managedMeshes,
  )
  if (leaf !== undefined && node.props.pickable !== false) {
    const hasHandler = nextAncestors.some((a) => ctx.hasPointerBinding(a))
    if (hasHandler) {
      out.push({ node, ancestors: nextAncestors, worldMat4, ...leaf })
    }
  }
  for (const child of node.children) {
    collectPickables(child, worldMat4, nextAncestors, ctx, out)
  }
}

export const pickCandidatesAtNdc = (
  candidates: ReadonlyArray<PickCandidate>,
  canonicalCamera: Camera.CanonicalCamera,
  ndcX: number,
  ndcY: number,
): PickHit | undefined => {
  if (candidates.length === 0) return undefined
  const worldRay = Ray.fromNdc(canonicalCamera.invViewProj, ndcX, ndcY)
  let best: PickHit | undefined

  for (const cand of candidates) {
    const invModel = Mat4.inverse(cand.worldMat4)
    if (invModel === undefined) continue
    const localRay = Ray.transformUnnormalized(invModel, worldRay)
    const t =
      cand.shape === 'sphere'
        ? Ray.intersectSphere(localRay, 0.5)
        : Ray.intersectAabb(localRay, cand.aabb)
    if (t === undefined || t < 0) continue
    if (best === undefined || t < best.distance) {
      best = {
        node: cand.node,
        ancestors: cand.ancestors,
        distance: t,
        point: Vec3.add(worldRay.origin, Vec3.scale(worldRay.direction, t)),
        ndcX,
        ndcY,
      }
    }
  }
  return best
}

export const pickAtNdc = (ctx: RaycastContext, ndcX: number, ndcY: number): PickHit | undefined => {
  const candidates: Array<PickCandidate> = []
  collectPickables(ctx.root, Mat4.identity, [], ctx, candidates)
  return pickCandidatesAtNdc(candidates, ctx.canonicalCamera, ndcX, ndcY)
}

const findWorldTransform = (
  current: Silk3dNode,
  target: Silk3dNode,
  parentWorld: Mat4.Mat4,
  root: Silk3dNode,
): Mat4.Mat4 | undefined => {
  if (current.isTextNode || current.isContainerHost) return undefined
  const world =
    current === root ? parentWorld : Mat4.multiply(parentWorld, readLocalTransform(current.props))
  if (current === target) return world
  for (const child of current.children) {
    const hit = findWorldTransform(child, target, world, root)
    if (hit !== undefined) return hit
  }
  return undefined
}

export const projectNodeCenterNdc = (
  root: Silk3dNode,
  target: Silk3dNode,
  viewProj: Mat4.Mat4,
  textNodeSlots: ReadonlyMap<Silk3dNode, number>,
  textMetricsBySlot: ReadonlyMap<number, SceneFrame.TextMeshMetrics>,
  managedMeshes?: ReadonlyMap<Silk3dNode, ManagedMeshEntry>,
): { readonly ndcX: number; readonly ndcY: number } | undefined => {
  const world = findWorldTransform(root, target, Mat4.identity, root)
  if (world === undefined) return undefined
  const leaf = resolveLeafGeometry(target, textNodeSlots, textMetricsBySlot, managedMeshes)
  const localCenter =
    leaf === undefined
      ? Vec3.zero
      : {
          x: (leaf.aabb.min.x + leaf.aabb.max.x) * 0.5,
          y: (leaf.aabb.min.y + leaf.aabb.max.y) * 0.5,
          z: (leaf.aabb.min.z + leaf.aabb.max.z) * 0.5,
        }
  const worldCenter = Mat4.transformPoint(world, localCenter)
  const clip = Mat4.transformPoint(viewProj, worldCenter)
  return Number.isFinite(clip.x) && Number.isFinite(clip.y)
    ? { ndcX: clip.x, ndcY: clip.y }
    : undefined
}
