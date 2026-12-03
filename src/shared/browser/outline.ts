// The page outline Alma reads, built from a plain accessibility-node type (spec 036 AC-1.3, AC-1.4, AC-1.12, AC-1.13). Pure.
export interface AxNode {
  role: string
  name: string
  hidden: boolean
  /** Absolute address of a link. */
  href?: string
  /** The page's own node id (debugger backend id), for the tools of 037; never shown. */
  id?: number
  children: AxNode[]
  /** No field value is part of the type (BR-8). */
  value?: never
  /** A password, card or one-time-code field: the outline says (hidden) (037 AC-3.3). */
  secret?: boolean
}

export interface OutlineItem {
  role: string
  name: string
  ref?: string
  /** The line as it appears in the outline. */
  line: string
}
export interface Outline {
  text: string
  /** `e12` → the page's node id (or the order of the control when the engine gives none). */
  refs: Map<string, number>
  items: OutlineItem[]
  generation: number
  omitted: number
}

const CONTROLS = new Set(['link', 'button', 'textbox', 'searchbox', 'checkbox', 'radio', 'combobox', 'listbox', 'option', 'switch', 'slider', 'spinbutton', 'tab', 'menuitem', 'menuitemcheckbox', 'menuitemradio', 'treeitem'])
const SKIP = new Set(['script', 'style', 'comment'])
const MAX_DEPTH = 500
const MAX_NAME = 500

const oneLine = (text: string): string => {
  const flat = text.replace(/\s+/g, ' ').trim()
  return flat.length > MAX_NAME ? `${flat.slice(0, MAX_NAME)}…` : flat
}
const webAddress = (href: string | undefined): string | undefined => {
  if (!href) return undefined
  try {
    const url = new URL(href)
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : undefined
  } catch {
    return undefined
  }
}

/** Keeps the start and the end; the marker says how many characters went. */
function cut(text: string, max: number): { text: string; omitted: number } {
  if (text.length <= max) return { text, omitted: 0 }
  const half = Math.floor(max / 2)
  const omitted = text.length - max
  return { text: `${text.slice(0, half)}\n… [${omitted} characters omitted] …\n${text.slice(text.length - half)}`, omitted }
}

/** `typed`: what Alma typed in this run, by node id, already masked for display (037 AC-3.3); no other field value is ever shown. */
export function buildOutline(tree: AxNode[], opts: { maxChars: number; generation: number; typed?: ReadonlyMap<number, string> }): Outline {
  const refs = new Map<string, number>()
  const items: OutlineItem[] = []
  const walk = (node: AxNode, depth: number): string[] => {
    if (node.hidden || SKIP.has(node.role) || depth > MAX_DEPTH) return []
    const name = oneLine(node.name)
    if (CONTROLS.has(node.role)) {
      const ref = `e${refs.size + 1}`
      refs.set(ref, node.id ?? refs.size + 1)
      const target = node.role === 'link' ? webAddress(node.href) : undefined
      const typed = node.id === undefined ? undefined : opts.typed?.get(node.id)
      const value = node.secret ? ' (hidden)' : typed === undefined ? '' : ` = "${oneLine(typed)}"`
      const line = `[${ref}] ${node.role} "${name}"${value}${target ? ` -> ${target}` : ''}`
      items.push({ role: node.role, name, ref, line })
      return [line]
    }
    if (node.role === 'heading') {
      if (!name) return []
      const line = `# ${name}`
      items.push({ role: 'heading', name, line })
      return [line]
    }
    if (node.role === 'StaticText' || node.role === 'text') {
      if (!name) return []
      items.push({ role: 'text', name, line: name })
      return [name]
    }
    const lines = node.children.flatMap((child) => walk(child, depth + 1))
    if (node.role === 'listitem' && lines.length) lines[0] = `- ${lines[0]}`
    return lines
  }
  const { text, omitted } = cut(tree.flatMap((root) => walk(root, 0)).join('\n'), opts.maxChars)
  return { text, refs, items, generation: opts.generation, omitted }
}

/** Only the outline's own items whose name (or address) contains the query, case-insensitive; an empty query matches nothing. */
export function findInOutline(outline: Outline, query: string, role?: string, maxChars = 15_000): { text: string; count: number } {
  const needle = query.trim().toLowerCase()
  if (!needle) return { text: '', count: 0 }
  const wanted = role?.trim().toLowerCase()
  const hits = outline.items.filter((item) => (!wanted || item.role === wanted) && item.line.toLowerCase().includes(needle))
  return { text: cut(hits.map((item) => item.line).join('\n'), maxChars).text, count: hits.length }
}

/** A ref is valid only for the outline of the page's current generation (the page changes bump it). */
export function isStale(ref: string, outline: Outline, pageGeneration: number): boolean {
  return outline.generation !== pageGeneration || !outline.refs.has(ref)
}
