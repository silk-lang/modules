import { View } from '@effect/ui'
import type * as Geometry from '../../core/Geometry.ts'
import type * as Material from '../../core/Material.ts'
import type * as PostFx from '../../core/PostFx.ts'
import * as Vec3 from '../../core/Vec3.ts'
import type * as VectorScene from '../../core/VectorScene.ts'
import type { FontAxisSetting, SvgSecurityMode } from '../../engine/createEngine.ts'
import type { Pointer3dPayload } from '../PointerGesture.ts'
import type { Silk3dNode } from '../SceneTree.ts'
import type { TransformWriter } from './instanceBatch.ts'

export type Pointer3dHandlers = {
  readonly click: Pointer3dPayload
  readonly pointerdown: Pointer3dPayload
  readonly pointerup: Pointer3dPayload
  readonly pointerenter: Pointer3dPayload
  readonly pointerleave: Pointer3dPayload
  readonly pointermove: Pointer3dPayload
}

export type NoTextContent<Msg, R = never> =
  | View.Element<Msg, R>
  | View.ElementBuilder<Msg, R, any, any>
  | View.Child<Msg, R>
  | View.Outlet
  | false
  | null
  | undefined

export type NoTextInput<Msg, R = never> =
  | NoTextContent<Msg, R>
  | ReadonlyArray<NoTextContent<Msg, R>>

export const textParents: ReadonlyArray<string> = []
export const vocabSpec = { name: 'silk3d', textParents } as const

type PHandler<Msg> = View.Handler<Msg, Pointer3dPayload>

export class Silk3dBuilder<
  out Msg,
  out R = never,
  out Tag extends string = string,
> extends View.ElementBuilder<Msg, R, Pointer3dHandlers, Silk3dNode, Tag> {
  declare readonly '~With'?: Silk3dBuilder<Msg, R | this['~Add'], Tag>

  id(id: string): this {
    return this.prop('id', id)
  }
  position(x: number, y: number, z: number): this {
    return this.prop('position', Vec3.make(x, y, z))
  }
  positionVec(v: Vec3.Vec3): this {
    return this.prop('position', v)
  }
  rotation(x: number, y: number, z: number): this {
    return this.prop('rotation', Vec3.make(x, y, z))
  }
  rotationVec(v: Vec3.Vec3): this {
    return this.prop('rotation', v)
  }
  scale(x: number, y?: number, z?: number): this {
    const s = y === undefined && z === undefined ? Vec3.splat(x) : Vec3.make(x, y ?? x, z ?? x)
    return this.prop('scale', s)
  }
  scaleVec(v: Vec3.Vec3): this {
    return this.prop('scale', v)
  }
  trs(x: number, y: number, z: number, rx: number, ry: number, rz: number, scale: number): this {
    return this.prop('trs', { x, y, z, rx, ry, rz, s: scale })
  }
  pickable(enabled: boolean): this {
    return this.prop('pickable', enabled)
  }
  onClick(handler: PHandler<Msg>, options?: View.EventOptions): this {
    return this.on('click', handler, options)
  }
  onPointerDown(handler: PHandler<Msg>, options?: View.EventOptions): this {
    return this.on('pointerdown', handler, options)
  }
  onPointerUp(handler: PHandler<Msg>, options?: View.EventOptions): this {
    return this.on('pointerup', handler, options)
  }
  onPointerEnter(handler: PHandler<Msg>, options?: View.EventOptions): this {
    return this.on('pointerenter', handler, options)
  }
  onPointerLeave(handler: PHandler<Msg>, options?: View.EventOptions): this {
    return this.on('pointerleave', handler, options)
  }
  onPointerMove(handler: PHandler<Msg>, options?: View.EventOptions): this {
    return this.on('pointermove', handler, options)
  }
}

export class Silk3dContainerBuilder<
  out Msg,
  out R = never,
  out Tag extends string = string,
> extends Silk3dBuilder<Msg, R, Tag> {
  declare readonly '~With'?: Silk3dContainerBuilder<Msg, R | this['~Add'], Tag>

  children<This, const C extends ReadonlyArray<NoTextInput<Msg, unknown>>>(
    this: This,
    ...inputs: C
  ): View.WithRequirements<This, View.Requirements<C[number]>>
  children(...inputs: ReadonlyArray<View.Input<Msg, unknown>>): unknown {
    return View.withNoTextContent(this, inputs, vocabSpec)
  }
}

export class SceneBuilder<out Msg, out R = never> extends Silk3dContainerBuilder<Msg, R, 'scene'> {
  declare readonly '~With'?: SceneBuilder<Msg, R | this['~Add']>
  mood(mood: PostFx.Mood): this {
    return this.prop('mood', mood)
  }
}

export class GroupBuilder<out Msg, out R = never> extends Silk3dContainerBuilder<Msg, R, 'group'> {
  declare readonly '~With'?: GroupBuilder<Msg, R | this['~Add']>
}

export class MeshBuilder<out Msg, out R = never> extends Silk3dBuilder<Msg, R, 'mesh'> {
  declare readonly '~With'?: MeshBuilder<Msg, R | this['~Add']>
  geometry(kind: Geometry.PrimitiveGeometryKind): this {
    return this.prop('geometry', kind)
  }
  sphere(): this {
    return this.prop('geometry', 'sphere')
  }
  box(): this {
    return this.prop('geometry', 'box')
  }
  plane(): this {
    return this.prop('geometry', 'plane')
  }
  torus(): this {
    return this.prop('geometry', 'torus')
  }
  cylinder(): this {
    return this.prop('geometry', 'cylinder')
  }
  cone(): this {
    return this.prop('geometry', 'cone')
  }
  material(mat: Material.PhysicalMaterial): this {
    return this.prop('material', mat)
  }
  unlit(enabled = true): this {
    return this.prop('unlit', enabled)
  }
}

/**
 * Many meshes drawn from one node. The node's instances live in the engine's instance table, so a
 * frame that moves them costs one `transforms` call instead of a view node and a patch for each.
 * Reach for it past a few dozen meshes that move every frame.
 *
 * An instance takes no pointer events. The node's own position, rotation and scale, and its
 * parents', move every instance.
 */
export class InstancesBuilder<out Msg, out R = never> extends Silk3dBuilder<Msg, R, 'instances'> {
  declare readonly '~With'?: InstancesBuilder<Msg, R | this['~Add']>
  /** How many instances the node draws. */
  count(count: number): this {
    return this.prop('count', count)
  }
  /** The shape of every instance, or a list that gives instance `i` entry `i`, repeating. */
  geometry(
    kind: Geometry.PrimitiveGeometryKind | ReadonlyArray<Geometry.PrimitiveGeometryKind>,
  ): this {
    return this.prop('geometry', kind)
  }
  /** The material of every instance, or a list that gives instance `i` entry `i`, repeating. */
  material(mat: Material.PhysicalMaterial | ReadonlyArray<Material.PhysicalMaterial>): this {
    return this.prop('material', mat)
  }
  unlit(enabled = true): this {
    return this.prop('unlit', enabled)
  }
  /**
   * Places the instances. `write` runs when it is a function the node did not hold before: pass a
   * new one, closing over the time or the model, to move the instances, and the same one to leave
   * them where they are. It also runs again when the scene around the node changes which slots
   * the instances occupy, so it must write the same values each time it is called. An instance it
   * never writes sits at the origin at scale 1.
   *
   * `out` is engine memory, valid only during the call.
   */
  transforms(write: TransformWriter): this {
    return this.prop('transforms', write)
  }
}

export class Text3dBuilder<out Msg, out R = never> extends Silk3dBuilder<Msg, R, 'text3d'> {
  declare readonly '~With'?: Text3dBuilder<Msg, R | this['~Add']>
  text(value: string): this {
    return this.prop('text', value)
  }
  weight(value: number): this {
    return this.prop('weight', value)
  }
  depth(value: number): this {
    return this.prop('depth', value)
  }
  bevel(value: number): this {
    return this.prop('bevel', value)
  }
  fontFamily(family: string): this {
    return this.prop('fontFamily', family)
  }
  fontSizePx(px: number): this {
    return this.prop('fontSizePx', px)
  }
  maxWidthPx(px: number): this {
    return this.prop('maxWidthPx', px)
  }
  rtl(enabled = true): this {
    return this.prop('rtl', enabled)
  }
  bevelSegments(segments: number): this {
    return this.prop('bevelSegments', segments)
  }
  extrudeScale(scale: number): this {
    return this.prop('extrudeScale', scale)
  }
  variations(axes: ReadonlyArray<FontAxisSetting>): this {
    return this.prop('variations', axes)
  }
  shaped(enabled = true): this {
    return this.prop('shaped', enabled)
  }
  material(mat: Material.PhysicalMaterial): this {
    return this.prop('material', mat)
  }
  unlit(enabled = true): this {
    return this.prop('unlit', enabled)
  }
  transparent(enabled = true): this {
    return this.prop('transparent', enabled)
  }
  doubleSided(enabled = true): this {
    return this.prop('doubleSided', enabled)
  }
  castShadows(enabled = true): this {
    return this.prop('castShadows', enabled)
  }
}

export class Text2dBuilder<out Msg, out R = never> extends Silk3dBuilder<Msg, R, 'text2d'> {
  declare readonly '~With'?: Text2dBuilder<Msg, R | this['~Add']>
  text(value: string): this {
    return this.prop('text', value)
  }
  color(value: string): this {
    return this.prop('color', value)
  }
  fontFamily(family: string): this {
    return this.prop('fontFamily', family)
  }
  fontSizePx(px: number): this {
    return this.prop('fontSizePx', px)
  }
  width(px: number): this {
    return this.prop('width', px)
  }
  height(px: number): this {
    return this.prop('height', px)
  }
  widthWorld(w: number): this {
    return this.prop('widthWorld', w)
  }
  heightWorld(h: number): this {
    return this.prop('heightWorld', h)
  }
  opacity(val: number): this {
    return this.prop('opacity', val)
  }
  overlay(enabled = true): this {
    return this.prop('overlay', enabled)
  }
  doubleSided(enabled = true): this {
    return this.prop('doubleSided', enabled)
  }
}

export class SvgBuilder<out Msg, out R = never> extends Silk3dBuilder<Msg, R, 'svg'> {
  declare readonly '~With'?: SvgBuilder<Msg, R | this['~Add']>
  markup(value: string | Uint8Array): this {
    return this.prop('markup', value)
  }
  mode(secMode: SvgSecurityMode): this {
    return this.prop('mode', secMode)
  }
  width(px: number): this {
    return this.prop('width', px)
  }
  height(px: number): this {
    return this.prop('height', px)
  }
  widthWorld(w: number): this {
    return this.prop('widthWorld', w)
  }
  heightWorld(h: number): this {
    return this.prop('heightWorld', h)
  }
  opacity(val: number): this {
    return this.prop('opacity', val)
  }
  overlay(enabled = true): this {
    return this.prop('overlay', enabled)
  }
  doubleSided(enabled = true): this {
    return this.prop('doubleSided', enabled)
  }
}

export class Svg3dBuilder<out Msg, out R = never> extends Silk3dBuilder<Msg, R, 'svg3d'> {
  declare readonly '~With'?: Svg3dBuilder<Msg, R | this['~Add']>
  markup(value: string | Uint8Array): this {
    return this.prop('markup', value)
  }
  mode(secMode: SvgSecurityMode): this {
    return this.prop('mode', secMode)
  }
  width(px: number): this {
    return this.prop('width', px)
  }
  height(px: number): this {
    return this.prop('height', px)
  }
  depth(val: number): this {
    return this.prop('depth', val)
  }
  bevelSize(val: number): this {
    return this.prop('bevelSize', val)
  }
  bevelSegments(val: number): this {
    return this.prop('bevelSegments', val)
  }
  extrudeScale(val: number): this {
    return this.prop('extrudeScale', val)
  }
  fallbackPlane(enabled = true): this {
    return this.prop('fallbackPlane', enabled)
  }
  material(mat: Material.PhysicalMaterial): this {
    return this.prop('material', mat)
  }
  unlit(enabled = true): this {
    return this.prop('unlit', enabled)
  }
  transparent(enabled = true): this {
    return this.prop('transparent', enabled)
  }
  doubleSided(enabled = true): this {
    return this.prop('doubleSided', enabled)
  }
  castShadows(enabled = true): this {
    return this.prop('castShadows', enabled)
  }
}

export class UiOverlayBuilder<out Msg, out R = never> extends Silk3dContainerBuilder<
  Msg,
  R,
  'uiOverlay'
> {
  declare readonly '~With'?: UiOverlayBuilder<Msg, R | this['~Add']>
  wire(bytes: Uint8Array): this {
    return this.prop('wire', bytes)
  }
  width(px: number): this {
    return this.prop('width', px)
  }
  height(px: number): this {
    return this.prop('height', px)
  }
  focused(enabled = true): this {
    return this.prop('focused', enabled)
  }
}

export class UiPlaneBuilder<out Msg, out R = never> extends Silk3dContainerBuilder<
  Msg,
  R,
  'uiPlane'
> {
  declare readonly '~With'?: UiPlaneBuilder<Msg, R | this['~Add']>
  wire(bytes: Uint8Array): this {
    return this.prop('wire', bytes)
  }
  width(px: number): this {
    return this.prop('width', px)
  }
  height(px: number): this {
    return this.prop('height', px)
  }
  widthWorld(w: number): this {
    return this.prop('widthWorld', w)
  }
  heightWorld(h: number): this {
    return this.prop('heightWorld', h)
  }
  opacity(val: number): this {
    return this.prop('opacity', val)
  }
  doubleSided(enabled = true): this {
    return this.prop('doubleSided', enabled)
  }
  focused(enabled = true): this {
    return this.prop('focused', enabled)
  }
}

export class Viewport3dBuilder<out Msg, out R = never> extends Silk3dBuilder<Msg, R, 'viewport3d'> {
  declare readonly '~With'?: Viewport3dBuilder<Msg, R | this['~Add']>
  canvasSurfaceId(id: number): this {
    return this.prop('canvasSurfaceId', id)
  }
  active(enabled = true): this {
    return this.prop('active', enabled)
  }
}

export class VectorPathBuilder<out Msg, out R = never> extends Silk3dBuilder<Msg, R, 'vectorPath'> {
  declare readonly '~With'?: VectorPathBuilder<Msg, R | this['~Add']>
  commands(cmds: ReadonlyArray<VectorScene.PathCommand>): this {
    return this.prop('commands', cmds)
  }
  layers(list: ReadonlyArray<VectorScene.VectorLayer>): this {
    return this.prop('layers', list)
  }
  trim(range: VectorScene.TrimRange): this {
    return this.prop('trim', range)
  }
  stroke(color: string): this {
    return this.prop('stroke', color)
  }
  strokeWidth(width: number): this {
    return this.prop('strokeWidth', width)
  }
  fill(color: string): this {
    return this.prop('fill', color)
  }
  width(px: number): this {
    return this.prop('width', px)
  }
  height(px: number): this {
    return this.prop('height', px)
  }
  widthWorld(w: number): this {
    return this.prop('widthWorld', w)
  }
  heightWorld(h: number): this {
    return this.prop('heightWorld', h)
  }
  depth(val: number): this {
    return this.prop('depth', val)
  }
  bevelSize(val: number): this {
    return this.prop('bevelSize', val)
  }
  material(mat: Material.PhysicalMaterial): this {
    return this.prop('material', mat)
  }
  overlay(enabled = true): this {
    return this.prop('overlay', enabled)
  }
  opacity(val: number): this {
    return this.prop('opacity', val)
  }
  doubleSided(enabled = true): this {
    return this.prop('doubleSided', enabled)
  }
}

export class PrismOrbBuilder<out Msg, out R = never> extends Silk3dBuilder<Msg, R, 'prismOrb'> {
  declare readonly '~With'?: PrismOrbBuilder<Msg, R | this['~Add']>
  enabled(value = true): this {
    return this.prop('enabled', value)
  }
}

export class CameraBuilder<out Msg, out R = never> extends Silk3dBuilder<Msg, R, 'camera'> {
  declare readonly '~With'?: CameraBuilder<Msg, R | this['~Add']>
  eye(v: Vec3.Vec3): this {
    return this.prop('eye', v)
  }
  target(v: Vec3.Vec3): this {
    return this.prop('target', v)
  }
  up(v: Vec3.Vec3): this {
    return this.prop('up', v)
  }
  fovYRad(radians: number): this {
    return this.prop('fovYRad', radians)
  }
  near(dist: number): this {
    return this.prop('near', dist)
  }
  far(dist: number): this {
    return this.prop('far', dist)
  }
}

export class DirectionalLightBuilder<out Msg, out R = never> extends Silk3dBuilder<
  Msg,
  R,
  'directionalLight'
> {
  declare readonly '~With'?: DirectionalLightBuilder<Msg, R | this['~Add']>
  directionToLight(dir: Vec3.Vec3): this {
    return this.prop('directionToLight', dir)
  }
  color(v: Vec3.Vec3): this {
    return this.prop('color', v)
  }
  intensity(val: number): this {
    return this.prop('intensity', val)
  }
  shadows(enabled = true): this {
    return this.prop('shadows', enabled)
  }
}

export class PointLightBuilder<out Msg, out R = never> extends Silk3dBuilder<Msg, R, 'pointLight'> {
  declare readonly '~With'?: PointLightBuilder<Msg, R | this['~Add']>
  color(v: Vec3.Vec3): this {
    return this.prop('color', v)
  }
  intensity(val: number): this {
    return this.prop('intensity', val)
  }
  range(val: number): this {
    return this.prop('range', val)
  }
  showOrb(enabled = true): this {
    return this.prop('showOrb', enabled)
  }
  orbRadius(radius: number): this {
    return this.prop('orbRadius', radius)
  }
}
