import { Component, View } from '@effect/ui'
import type * as Err from '../core/Error.ts'
import * as GfxEngine from '../effect/GfxEngine.ts'
import type * as PostFx from '../core/PostFx.ts'
import type * as Vec3 from '../core/Vec3.ts'
import * as Context from 'effect/Context'
import type * as Effect from 'effect/Effect'
import {
  CameraBuilder,
  DirectionalLightBuilder,
  GroupBuilder,
  InstancesBuilder,
  MeshBuilder,
  PointLightBuilder,
  PrismOrbBuilder,
  SceneBuilder,
  Silk3dBuilder,
  Svg3dBuilder,
  SvgBuilder,
  Text2dBuilder,
  Text3dBuilder,
  textParents,
  UiOverlayBuilder,
  UiPlaneBuilder,
  VectorPathBuilder,
  Viewport3dBuilder,
  vocabSpec,
} from './internal/builders.ts'

export type { NoTextContent, NoTextInput, Pointer3dHandlers } from './internal/builders.ts'
export type { TransformWriter } from './internal/instanceBatch.ts'
export {
  CameraBuilder,
  DirectionalLightBuilder,
  GroupBuilder,
  InstancesBuilder,
  MeshBuilder,
  PointLightBuilder,
  PrismOrbBuilder,
  SceneBuilder,
  Silk3dBuilder,
  Silk3dContainerBuilder,
  Svg3dBuilder,
  SvgBuilder,
  Text2dBuilder,
  Text3dBuilder,
  UiOverlayBuilder,
  UiPlaneBuilder,
  VectorPathBuilder,
  Viewport3dBuilder,
} from './internal/builders.ts'
export type { Pointer3dPayload, Pointer3dPayload as PointerPayload } from './PointerGesture.ts'

export class PostFxBuilder<out Msg, out R = never> extends Silk3dBuilder<Msg, R, 'postFx'> {
  declare readonly '~With'?: PostFxBuilder<Msg, R | this['~Add']>
  clustered(enabled = true): this {
    return this.prop('clustered', enabled)
  }
  gtao(enabled = true): this {
    return this.prop('gtao', enabled)
  }
  dof(enabled = true): this {
    return this.prop('dof', enabled)
  }
  bloom(enabled = true): this {
    return this.prop('bloom', enabled)
  }
  smaa(enabled = true): this {
    return this.prop('smaa', enabled)
  }
  agx(enabled = true): this {
    return this.prop('agx', enabled)
  }
  exposure(val: number): this {
    return this.prop('exposure', val)
  }
  bloomIntensity(val: number): this {
    return this.prop('bloomIntensity', val)
  }
  focusDist(val: number): this {
    return this.prop('focusDist', val)
  }
  dofBlur(val: number): this {
    return this.prop('dofBlur', val)
  }
}

export class ShaderGraphBuilder<out Msg, out R = never> extends Silk3dBuilder<
  Msg,
  R,
  'shaderGraph'
> {
  declare readonly '~With'?: ShaderGraphBuilder<Msg, R | this['~Add']>
  mood(mood: PostFx.Mood): this {
    return this.prop('mood', mood)
  }
  fresnelPower(val: number): this {
    return this.prop('fresnelPower', val)
  }
  pulseSpeed(val: number): this {
    return this.prop('pulseSpeed', val)
  }
  waveScale(val: number): this {
    return this.prop('waveScale', val)
  }
  rimBoost(val: number): this {
    return this.prop('rimBoost', val)
  }
  coreFloor(val: number): this {
    return this.prop('coreFloor', val)
  }
  metallic(val: number): this {
    return this.prop('metallic', val)
  }
  roughness(val: number): this {
    return this.prop('roughness', val)
  }
  baseColor(v: Vec3.Vec3): this {
    return this.prop('baseColor', v)
  }
  rimColor(v: Vec3.Vec3): this {
    return this.prop('rimColor', v)
  }
  coreColor(v: Vec3.Vec3): this {
    return this.prop('coreColor', v)
  }
  customWgsl(src: string): this {
    return this.prop('customWgsl', src)
  }
}

export interface Silk3dHostService {
  readonly loadFontBytes: (bytes: Uint8Array) => Effect.Effect<void, Err.GfxError>
  readonly loadFontUrl: (url: string) => Effect.Effect<void, Err.GfxError>
  readonly resizeViewport: (width: number, height: number) => Effect.Effect<void, Err.GfxError>
  readonly requestRender: () => void
  readonly viewport: () => { readonly width: number; readonly height: number }
}

/** Host capability tag required by `@silkui/gfx/effect-ui` components and `@effect/ui` Commands. */
export class Host extends Context.Service<Host, Silk3dHostService>()('@silkui/gfx/effect-ui/Host') {}

declare module '@effect/ui/Command' {
  interface FrameworkServices {
    readonly Silk3dHost: Host
  }
}

export const name = 'silk3d'

/** Floats each instance occupies in the array a `TransformWriter` fills. */
export const TRANSFORM_FLOATS = GfxEngine.TRANSFORM_FLOATS

export interface Tags<Msg> {
  readonly scene: View.Shorthand<SceneBuilder<Msg>>
  readonly group: View.Shorthand<GroupBuilder<Msg>>
  readonly mesh: MeshBuilder<Msg>
  readonly instances: InstancesBuilder<Msg>
  readonly text3d: Text3dBuilder<Msg>
  readonly text2d: Text2dBuilder<Msg>
  readonly svg: SvgBuilder<Msg>
  readonly svg3d: Svg3dBuilder<Msg>
  readonly uiOverlay: View.Shorthand<UiOverlayBuilder<Msg>>
  readonly uiPlane: View.Shorthand<UiPlaneBuilder<Msg>>
  readonly viewport3d: Viewport3dBuilder<Msg>
  readonly vectorPath: VectorPathBuilder<Msg>
  readonly prismOrb: PrismOrbBuilder<Msg>
  readonly camera: CameraBuilder<Msg>
  readonly directionalLight: DirectionalLightBuilder<Msg>
  readonly pointLight: PointLightBuilder<Msg>
  readonly postFx: PostFxBuilder<Msg>
  readonly shaderGraph: ShaderGraphBuilder<Msg>
}

export interface Elements extends View.Elements {
  readonly Tags: Tags<this['Msg']>
  readonly Host: Host
}

export const Elements: Elements | undefined = undefined

export const tags: Readonly<Record<string, View.ElementBuilder<any, any, any, any>>> = {
  scene: View.shorthand(new SceneBuilder('scene')),
  group: View.shorthand(new GroupBuilder('group')),
  mesh: new MeshBuilder('mesh'),
  instances: new InstancesBuilder('instances'),
  text3d: new Text3dBuilder('text3d'),
  text2d: new Text2dBuilder('text2d'),
  svg: new SvgBuilder('svg'),
  svg3d: new Svg3dBuilder('svg3d'),
  uiOverlay: View.shorthand(new UiOverlayBuilder('uiOverlay')),
  uiPlane: View.shorthand(new UiPlaneBuilder('uiPlane')),
  viewport3d: new Viewport3dBuilder('viewport3d'),
  vectorPath: new VectorPathBuilder('vectorPath'),
  prismOrb: new PrismOrbBuilder('prismOrb'),
  camera: new CameraBuilder('camera'),
  directionalLight: new DirectionalLightBuilder('directionalLight'),
  pointLight: new PointLightBuilder('pointLight'),
  postFx: new PostFxBuilder('postFx'),
  shaderGraph: new ShaderGraphBuilder('shaderGraph'),
}

export const vocabulary: View.Vocabulary<Elements> = {
  name,
  tags,
  textParents,
}

export const component: Component.Define<Elements> = Component.withElements(vocabulary)

export type H<Msg> = View.WithTags<Msg, unknown, Elements>

const makeStaticTags = <Msg>(): Tags<Msg> => ({
  scene: View.shorthand(new SceneBuilder<Msg>('scene')),
  group: View.shorthand(new GroupBuilder<Msg>('group')),
  mesh: new MeshBuilder<Msg>('mesh'),
  instances: new InstancesBuilder<Msg>('instances'),
  text3d: new Text3dBuilder<Msg>('text3d'),
  text2d: new Text2dBuilder<Msg>('text2d'),
  svg: new SvgBuilder<Msg>('svg'),
  svg3d: new Svg3dBuilder<Msg>('svg3d'),
  uiOverlay: View.shorthand(new UiOverlayBuilder<Msg>('uiOverlay')),
  uiPlane: View.shorthand(new UiPlaneBuilder<Msg>('uiPlane')),
  viewport3d: new Viewport3dBuilder<Msg>('viewport3d'),
  vectorPath: new VectorPathBuilder<Msg>('vectorPath'),
  prismOrb: new PrismOrbBuilder<Msg>('prismOrb'),
  camera: new CameraBuilder<Msg>('camera'),
  directionalLight: new DirectionalLightBuilder<Msg>('directionalLight'),
  pointLight: new PointLightBuilder<Msg>('pointLight'),
  postFx: new PostFxBuilder<Msg>('postFx'),
  shaderGraph: new ShaderGraphBuilder<Msg>('shaderGraph'),
})

export const makeStaticHelper = <Msg>(path = '/static'): H<Msg> => {
  function staticEl(tag: string): View.ContainerBuilder<Msg>
  function staticEl<
    const C extends readonly [View.Input<Msg, any>, ...ReadonlyArray<View.Input<Msg, any>>],
  >(tag: string, ...inputs: C): View.ContainerBuilder<Msg, View.Requirements<C[number]>>
  function staticEl(
    tag: string,
    ...inputs: ReadonlyArray<View.Input<Msg, any>>
  ): View.ContainerBuilder<Msg, any> {
    const builder = new View.ContainerBuilder<Msg>(tag)
    return inputs.length === 0 ? builder : View.withNoTextContent(builder, inputs, vocabSpec)
  }

  return {
    props: {},
    el: staticEl,
    text: View.text,
    isRunning: () => false,
    id: (seg: string, key?: string | number) =>
      key === undefined ? `${path}/${seg}` : `${path}/${seg}[${key}]`,
    lazy: function <
      HelperArg,
      Args extends ReadonlyArray<unknown>,
      C extends View.Content<Msg, any>,
    >(
      this: HelperArg,
      fn: (helper: HelperArg, ...args: Args) => C,
      ...args: Args
    ): View.Node<Msg, View.Requirements<C>> {
      return View.toNode(fn(this, ...args))
    },
    ...makeStaticTags<Msg>(),
  }
}
