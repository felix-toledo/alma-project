// The accessibility tree of the page (Chrome DevTools `Accessibility.getFullAXTree`) as the plain nodes of `shared/browser/outline` (spec 036 AC-1.3).
// Only role, name, hidden state and a link's address are taken; a field's value is never read (BR-8).
import type { AxNode } from '../../shared/browser/outline'

interface CdpValue {
  value?: unknown
}
export interface CdpAxNode {
  nodeId: string
  ignored?: boolean
  ignoredReasons?: Array<{ name: string }>
  role?: CdpValue
  name?: CdpValue
  childIds?: string[]
  backendDOMNodeId?: number
  properties?: Array<{ name: string; value: CdpValue }>
}

const HIDDEN_REASONS = new Set(['notRendered', 'ariaHiddenElement', 'ariaHiddenSubtree', 'inertElement', 'inertSubtree'])
const text = (value: CdpValue | undefined): string => (typeof value?.value === 'string' ? value.value : '')

export function axNodesToTree(nodes: CdpAxNode[]): AxNode[] {
  const byId = new Map(nodes.map((node) => [node.nodeId, node]))
  const referenced = new Set(nodes.flatMap((node) => node.childIds ?? []))
  const convert = (node: CdpAxNode, depth: number): AxNode => {
    const hidden = !!node.ignored && (node.ignoredReasons ?? []).some((reason) => HIDDEN_REASONS.has(reason.name))
    const href = node.properties?.find((property) => property.name === 'url')?.value.value
    return {
      role: node.ignored ? 'none' : text(node.role) || 'none',
      name: node.ignored ? '' : text(node.name),
      hidden,
      ...(typeof href === 'string' ? { href } : {}),
      ...(node.backendDOMNodeId !== undefined ? { id: node.backendDOMNodeId } : {}),
      // ponytail: the walk stops at 500 levels, as the outline does; a deeper page is read to there.
      children: depth > 500 ? [] : (node.childIds ?? []).flatMap((id) => (byId.has(id) ? [convert(byId.get(id) as CdpAxNode, depth + 1)] : []))
    }
  }
  return nodes.filter((node) => !referenced.has(node.nodeId)).map((root) => convert(root, 0))
}
