import { View } from '@effect/ui'

export interface Silk3dNode {
  readonly id: number
  readonly tag: string
  readonly isTextNode: boolean
  readonly isContainerHost: boolean
  parent: Silk3dNode | undefined
  prevSibling: Silk3dNode | undefined
  nextSibling: Silk3dNode | undefined
  readonly children: Array<Silk3dNode>
  readonly attrs: Record<string, string>
  readonly props: Record<string, unknown>
  textContent: string
}

let nextNodeId = 1

export const createNode = (tag: string, isContainerHost = false): Silk3dNode => ({
  id: nextNodeId++,
  tag,
  isTextNode: false,
  isContainerHost,
  parent: undefined,
  prevSibling: undefined,
  nextSibling: undefined,
  children: [],
  attrs: {},
  props: {},
  textContent: '',
})

export const createTextNode = (text: string): Silk3dNode => ({
  id: nextNodeId++,
  tag: '#text',
  isTextNode: true,
  isContainerHost: false,
  parent: undefined,
  prevSibling: undefined,
  nextSibling: undefined,
  children: [],
  attrs: {},
  props: {},
  textContent: text,
})

export const createContainer = (): Silk3dNode => createNode('#container', true)

export const createRootContainer = (): Silk3dNode => createNode('#root', false)

const ELEMENT_TAGS: ReadonlySet<string> = new Set([
  'scene',
  'group',
  'mesh',
  'instances',
  'text3d',
  'text2d',
  'svg',
  'svg3d',
  'uiOverlay',
  'uiPlane',
  'viewport3d',
  'vectorPath',
  'prismOrb',
  'camera',
  'directionalLight',
  'pointLight',
  'postFx',
  'shaderGraph',
])

export const isRootCandidate = (node: Silk3dNode): boolean =>
  !node.isContainerHost && node.parent === undefined && !ELEMENT_TAGS.has(node.tag)

const appendChildNode = (parent: Silk3dNode, node: Silk3dNode): void => {
  const prev = parent.children.at(-1)
  if (prev !== undefined) prev.nextSibling = node
  node.prevSibling = prev
  node.nextSibling = undefined
  parent.children.push(node)
}

export const insertBefore = (parent: Silk3dNode, node: Silk3dNode, ref?: Silk3dNode): void => {
  if (node.parent !== undefined) {
    removeNode(node)
  }
  node.parent = parent
  if (ref === undefined) {
    appendChildNode(parent, node)
    return
  }
  const idx = parent.children.indexOf(ref)
  if (idx < 0) {
    appendChildNode(parent, node)
    return
  }
  const prev = idx > 0 ? parent.children[idx - 1] : undefined
  if (prev !== undefined) prev.nextSibling = node
  ref.prevSibling = node
  node.prevSibling = prev
  node.nextSibling = ref
  parent.children.splice(idx, 0, node)
}

export const removeNode = (node: Silk3dNode): void => {
  const parent = node.parent
  if (parent === undefined) return
  const prev = node.prevSibling
  const next = node.nextSibling
  if (prev !== undefined) prev.nextSibling = next
  if (next !== undefined) next.prevSibling = prev
  const idx = parent.children.indexOf(node)
  if (idx >= 0) {
    parent.children.splice(idx, 1)
  }
  node.prevSibling = undefined
  node.nextSibling = undefined
  node.parent = undefined
}

export const nextSiblingOf = (node: Silk3dNode): Silk3dNode | undefined => node.nextSibling

export const isAttachedToRoot = (node: Silk3dNode, root: Silk3dNode): boolean => {
  let cur: Silk3dNode | undefined = node
  while (cur !== undefined) {
    if (cur === root) return true
    if (cur.isContainerHost) return false
    cur = cur.parent
  }
  return false
}

export const ancestorChain = (node: Silk3dNode, root: Silk3dNode): ReadonlyArray<Silk3dNode> => {
  if (!isAttachedToRoot(node, root)) return []
  const out: Array<Silk3dNode> = []
  let cur: Silk3dNode | undefined = node
  while (cur !== undefined && cur !== root) {
    if (!cur.isTextNode) out.push(cur)
    cur = cur.parent
  }
  return out
}

const readNodeId = (node: Silk3dNode): string | undefined => {
  const propId = node.props.id
  if (typeof propId === 'string' && propId.length > 0) return propId
  const attrId = node.attrs.id
  return typeof attrId === 'string' && attrId.length > 0 ? attrId : undefined
}

export const findNodeById = (root: Silk3dNode, targetId: string): Silk3dNode | undefined => {
  if (readNodeId(root) === targetId) return root
  for (const child of root.children) {
    const found = findNodeById(child, targetId)
    if (found !== undefined) return found
  }
  return undefined
}

const appendViewNode = (parent: Silk3dNode, node: View.Node<unknown, unknown>): void => {
  if (node._tag === 'Text') {
    insertBefore(parent, createTextNode(node.text))
    return
  }
  if (node._tag !== 'Element') return
  const el = createNode(node.tag)
  for (const [key, val] of Object.entries(node.attrs)) {
    el.attrs[key] = val
  }
  for (const [key, val] of Object.entries(node.props)) {
    el.props[key] = val
  }
  for (const child of node.children) {
    appendViewNode(el, child)
  }
  insertBefore(parent, el)
}

export const materializeViewNode = (content: View.Content<unknown, unknown>): Silk3dNode => {
  const root = createRootContainer()
  appendViewNode(root, View.toNode(content))
  return root
}
