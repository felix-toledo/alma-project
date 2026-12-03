// The site rules of Alma's browser and the entry exception (spec 036 AC-4.x). Pure.
import { isPrivateHost } from '../private-host'
import { KEYWORDS, SHIPPED_HOSTS, type SiteCategory } from './site-data'
import { hostMatches } from './url'

export type { SiteCategory }
export type SiteVerdict =
  | { blocked: false }
  | { blocked: true; why: { kind: 'private' } | { kind: 'category'; category: SiteCategory; source: 'shipped' | 'keyword' } | { kind: 'own-list' } }

const CATEGORIES: SiteCategory[] = ['bank', 'health', 'mail']
const clean = (host: string): string => host.toLowerCase().replace(/\.$/, '')
const hasKeyword = (host: string, word: string): boolean => (word.endsWith('.') ? host.startsWith(word) || host.includes(`.${word}`) : host.includes(word))

/** `allowed` frees a keyword-only match, never a shipped-list host and never the person's own list (AC-4.5). */
export function classifySite(rawHost: string, config: { blocked: string[]; allowed: string[] }): SiteVerdict {
  const host = clean(rawHost.replace(/^\[|\]$/g, ''))
  if (isPrivateHost(host)) return { blocked: true, why: { kind: 'private' } }
  if (config.blocked.some((entry) => hostMatches(entry, host))) return { blocked: true, why: { kind: 'own-list' } }
  for (const category of CATEGORIES) {
    if (SHIPPED_HOSTS[category].some((entry) => hostMatches(entry, host))) return { blocked: true, why: { kind: 'category', category, source: 'shipped' } }
  }
  if (config.allowed.some((entry) => hostMatches(entry, host))) return { blocked: false }
  for (const category of CATEGORIES) {
    if (KEYWORDS[category].some((word) => hasKeyword(host, word))) return { blocked: true, why: { kind: 'category', category, source: 'keyword' } }
  }
  return { blocked: false }
}

const GENERIC_SECOND_LEVEL = new Set(['com', 'co', 'org', 'net', 'gov', 'edu', 'ac', 'gob'])

/** The host name (or its registrable parent) appears in a message the person wrote; the caller passes only the person's own texts (AC-4.9 a). */
export function personAskedFor(rawHost: string, personTexts: string[]): boolean {
  const labels = clean(rawHost).split('.')
  const names: string[] = []
  for (let i = 0; i < labels.length - 1; i++) {
    const rest = labels.slice(i)
    if (rest.length === 2 && GENERIC_SECOND_LEVEL.has(rest[0])) continue
    names.push(rest.join('.'))
  }
  return personTexts.some((text) => {
    const lower = text.toLowerCase()
    return names.some((name) => new RegExp(`(?<![a-z0-9-])${name.replaceAll('.', '[.]')}(?![a-z0-9-])(?![.][a-z0-9])`).test(lower))
  })
}

/** `open`: load it; `blocked`: refuse; `needs-card`: ask the person in the window first. Only a category block can be entered, only in an attended run (AC-4.9 d, e). */
export function decideEntry(verdict: SiteVerdict, entered: ReadonlySet<string>, run: { kind: 'attended' | 'unattended' }, asked: boolean, host: string): 'open' | 'blocked' | 'needs-card' {
  if (!verdict.blocked) return 'open'
  if (verdict.why.kind !== 'category' || run.kind !== 'attended') return 'blocked'
  if ([...entered].some((entry) => hostMatches(entry, host))) return 'open'
  return asked ? 'needs-card' : 'blocked'
}
