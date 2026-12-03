// One rule for every request of every frame of Alma's browser (spec 036 AC-3.5 to AC-3.7, AC-4.1 to AC-4.4). Pure; the name resolver is injected.
import { isPrivateHost } from '../private-host'
import { classifySite } from './sites'
import { hostMatches } from './url'

export interface RequestFacts {
  url: string
  method: string
  resourceType: string
  isTopLevel: boolean
  frameHost?: string
}
export type RequestVerdict = { allow: true } | { allow: false; reason: 'private' | 'dns-private' | 'category' | 'own-list' | 'non-get-navigation' | 'scheme' | 'external-protocol' }

const WEB = new Set(['http:', 'https:', 'ws:', 'wss:'])
// Inline content of a page; never a destination of its own.
const INLINE = new Set(['data:', 'blob:'])
const INTERNAL = new Set(['file:', 'javascript:', 'chrome:', 'devtools:', 'view-source:', 'ftp:', 'filesystem:', 'about:', 'chrome-extension:', 'data:', 'blob:'])
const refuse = (reason: Extract<RequestVerdict, { allow: false }>['reason']): RequestVerdict => ({ allow: false, reason })
const IP_LITERAL = /^[\d.]+$|:/

export async function decideRequest(facts: RequestFacts, rules: { blocked: string[]; allowed: string[]; entered: ReadonlySet<string> }, resolve: (host: string) => Promise<string[]>): Promise<RequestVerdict> {
  let url: URL
  try {
    url = new URL(facts.url)
  } catch {
    return refuse('scheme')
  }
  if (!WEB.has(url.protocol)) {
    if (INLINE.has(url.protocol) && !facts.isTopLevel) return { allow: true }
    return refuse(INTERNAL.has(url.protocol) ? 'scheme' : 'external-protocol')
  }
  if (facts.isTopLevel && facts.method.toUpperCase() !== 'GET') return refuse('non-get-navigation')
  const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase().replace(/\.$/, '')
  const verdict = classifySite(host, rules)
  if (verdict.blocked) {
    if (verdict.why.kind === 'private') return refuse('private')
    if (verdict.why.kind === 'own-list') return refuse('own-list')
    if (![...rules.entered].some((entry) => hostMatches(entry, host))) return refuse('category')
  }
  if (!IP_LITERAL.test(host)) {
    try {
      const answers = await resolve(host)
      if (answers.some((address) => isPrivateHost(address))) return refuse('dns-private')
    } catch {
      return refuse('dns-private')
    }
  }
  return { allow: true }
}
