import type { View } from '@effect/ui'
import type { Renderer } from '@effect/ui'
import * as Vec3 from '../core/Vec3.ts'
import type { Silk3dNode } from './SceneTree.ts'
import type { PickHit } from './internal/raycast.ts'

export const CLICK_DRAG_THRESHOLD_PX = 6

export interface Pointer3dPayload {
  readonly nodeId?: string | undefined
  readonly point: Vec3.Vec3
  readonly distance: number
  readonly ndcX: number
  readonly ndcY: number
  readonly clientX: number
  readonly clientY: number
  readonly button: number
  readonly buttons: number
  readonly shiftKey: boolean
  readonly ctrlKey: boolean
  readonly altKey: boolean
  readonly metaKey: boolean
}

export interface NodeEventBinding {
  readonly handlers: Readonly<Record<string, View.Handler<unknown, any>>>
  readonly dispatch: Renderer.Dispatch
  readonly options: Readonly<Record<string, View.EventOptions>>
}

export interface PointerInputSample {
  readonly ndcX: number
  readonly ndcY: number
  readonly clientX: number
  readonly clientY: number
  readonly button: number
  readonly buttons: number
  readonly shiftKey: boolean
  readonly ctrlKey: boolean
  readonly altKey: boolean
  readonly metaKey: boolean
}

export interface GestureLookup {
  readonly getBinding: (node: Silk3dNode) => NodeEventBinding | undefined
  readonly isAttached: (node: Silk3dNode) => boolean
  readonly ancestorChain: (node: Silk3dNode) => ReadonlyArray<Silk3dNode>
}

const readNodeId = (node: Silk3dNode): string | undefined => {
  const idProp = node.props.id ?? node.attrs.id
  return typeof idProp === 'string' && idProp.length > 0 ? idProp : undefined
}

const makePayload = (
  hit: PickHit | undefined,
  sample: PointerInputSample,
  targetNode?: Silk3dNode,
): Pointer3dPayload => {
  const node = targetNode ?? hit?.node
  const nodeId = node === undefined ? undefined : readNodeId(node)
  return {
    ...(nodeId === undefined ? {} : { nodeId }),
    point: hit === undefined ? Vec3.zero : hit.point,
    distance: hit === undefined ? 0 : hit.distance,
    ndcX: sample.ndcX,
    ndcY: sample.ndcY,
    clientX: sample.clientX,
    clientY: sample.clientY,
    button: sample.button,
    buttons: sample.buttons,
    shiftKey: sample.shiftKey,
    ctrlKey: sample.ctrlKey,
    altKey: sample.altKey,
    metaKey: sample.metaKey,
  }
}

const dispatchSingleNode = (
  node: Silk3dNode,
  eventName: string,
  payload: Pointer3dPayload,
  lookup: GestureLookup,
): boolean => {
  if (!lookup.isAttached(node)) return false
  const binding = lookup.getBinding(node)
  const handler = binding?.handlers[eventName]
  if (binding === undefined || handler === undefined) return false
  return binding.dispatch(eventName, handler, payload)
}

const bubbleDispatch = (
  chain: ReadonlyArray<Silk3dNode>,
  eventName: string,
  hit: PickHit | undefined,
  sample: PointerInputSample,
  lookup: GestureLookup,
): boolean => {
  for (const node of chain) {
    if (dispatchSingleNode(node, eventName, makePayload(hit, sample, node), lookup)) {
      return true
    }
  }
  return false
}

export class PointerGestureTracker {
  private activeDown:
    | {
        readonly clientX: number
        readonly clientY: number
        readonly chain: ReadonlyArray<Silk3dNode>
      }
    | undefined
  private exceededThreshold = false
  private hoverChain: ReadonlyArray<Silk3dNode> = []

  handleDown(hit: PickHit | undefined, sample: PointerInputSample, lookup: GestureLookup): void {
    const chain = hit === undefined ? [] : hit.ancestors
    this.activeDown = { clientX: sample.clientX, clientY: sample.clientY, chain }
    this.exceededThreshold = false
    if (chain.length > 0) {
      bubbleDispatch(chain, 'pointerdown', hit, sample, lookup)
    }
  }

  handleMove(hit: PickHit | undefined, sample: PointerInputSample, lookup: GestureLookup): void {
    if (this.activeDown !== undefined) {
      const dist = Math.hypot(
        sample.clientX - this.activeDown.clientX,
        sample.clientY - this.activeDown.clientY,
      )
      if (dist > CLICK_DRAG_THRESHOLD_PX) this.exceededThreshold = true
    }
    const nextChain = hit === undefined ? [] : hit.ancestors
    this.reconcileHover(nextChain, hit, sample, lookup)
    if (nextChain.length > 0) {
      bubbleDispatch(nextChain, 'pointermove', hit, sample, lookup)
    }
  }

  handleUp(hit: PickHit | undefined, sample: PointerInputSample, lookup: GestureLookup): void {
    const upChain = hit === undefined ? [] : hit.ancestors
    if (upChain.length > 0) {
      bubbleDispatch(upChain, 'pointerup', hit, sample, lookup)
    }
    const down = this.activeDown
    const wasClick = down !== undefined && !this.exceededThreshold
    this.activeDown = undefined
    this.exceededThreshold = false
    if (!wasClick || hit === undefined) return

    const downSet = new Set(down.chain.filter((n) => lookup.isAttached(n)))
    const commonAttached = hit.ancestors.filter((n) => downSet.has(n) && lookup.isAttached(n))
    if (commonAttached.length > 0) {
      bubbleDispatch(commonAttached, 'click', hit, sample, lookup)
    }
  }

  handleLeave(sample: PointerInputSample, lookup: GestureLookup): void {
    this.reconcileHover([], undefined, sample, lookup)
    this.activeDown = undefined
    this.exceededThreshold = false
  }

  reconcileHover(
    nextChain: ReadonlyArray<Silk3dNode>,
    hit: PickHit | undefined,
    sample: PointerInputSample,
    lookup: GestureLookup,
  ): void {
    const attachedNext = nextChain.filter((n) => lookup.isAttached(n))
    const nextSet = new Set(attachedNext)
    const prevSet = new Set(this.hoverChain.filter((n) => lookup.isAttached(n)))

    // Fire leave innermost -> outermost only for nodes leaving the hover chain.
    for (const prevNode of this.hoverChain) {
      if (!nextSet.has(prevNode)) {
        dispatchSingleNode(prevNode, 'pointerleave', makePayload(hit, sample, prevNode), lookup)
      }
    }

    // Fire enter outermost -> innermost only for nodes entering the hover chain.
    for (let i = attachedNext.length - 1; i >= 0; i--) {
      const nextNode = attachedNext[i]
      if (nextNode !== undefined && !prevSet.has(nextNode)) {
        dispatchSingleNode(nextNode, 'pointerenter', makePayload(hit, sample, nextNode), lookup)
      }
    }

    this.hoverChain = attachedNext
  }
}
