// The browser's settings (spec 036): on by default (owner, 2026-12-03), the person's blocked sites and the always-allowed ones (AC-4.4, AC-4.5).
// Spec 037 adds the actions switch, «Keep logins», the per-site «Always allow» list and the saved logins (all off or empty by default).
import { canKeepLogins, type SavedEntry, SSO_PROVIDERS } from './logins'
import type { AlwaysAllowEntry } from './submit'
import { normalizeBlockedEntry } from './url'

export interface BrowserSettings {
  enabled: boolean
  blocked: string[]
  allowed: string[]
  /** «Let Alma click and type» (037 AC-8.1). */
  actions: boolean
  /** «Keep logins» (037 AC-4.1); true only in a build that encrypts cookies (AC-4.10). */
  keepLogins: boolean
  alwaysAllow: AlwaysAllowEntry[]
  saved: SavedEntry[]
}

export const defaultBrowserSettings = (): BrowserSettings => ({ enabled: true, blocked: [], allowed: [], actions: false, keepLogins: false, alwaysAllow: [], saved: [] })

/** What the running build can do; today none encrypts cookies, so «Keep logins» stays off everywhere (037 AC-4.10, T80 is the owner's). */
export interface BuildFacts {
  cookieEncryption: boolean
}

const field = (value: unknown, key: string): unknown => (typeof value === 'object' && value !== null ? (value as Record<string, unknown>)[key] : undefined)

/** Normalized, de-duplicated, with an entry that is not a host dropped (AC-4.6). */
export function sanitizeHostList(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const hosts = value.flatMap((entry) => {
    const normalized = typeof entry === 'string' ? normalizeBlockedEntry(entry) : undefined
    return normalized?.ok ? [normalized.host] : []
  })
  return [...new Set(hosts)]
}

const hostOf = (value: unknown): string | undefined => {
  const normalized = typeof value === 'string' ? normalizeBlockedEntry(value) : undefined
  return normalized?.ok ? normalized.host : undefined
}

export function sanitizeAlwaysAllow(value: unknown): AlwaysAllowEntry[] {
  if (!Array.isArray(value)) return []
  const out: AlwaysAllowEntry[] = []
  for (const entry of value) {
    const host = hostOf(field(entry, 'host'))
    const kind = field(entry, 'kind')
    if (!host || (kind !== 'submit' && kind !== 'upload')) continue
    if (!out.some((seen) => seen.host === host && seen.kind === kind)) out.push({ host, kind })
  }
  return out
}

export function sanitizeSaved(value: unknown): SavedEntry[] {
  if (!Array.isArray(value)) return []
  const out: SavedEntry[] = []
  for (const entry of value) {
    const provider = field(entry, 'provider')
    const next: SavedEntry | undefined =
      provider === undefined
        ? (() => {
            const host = hostOf(field(entry, 'host'))
            return host ? { host } : undefined
          })()
        : typeof provider === 'string' && SSO_PROVIDERS.some((known) => known.provider === provider)
          ? { host: provider, provider }
          : undefined
    if (next && !out.some((seen) => seen.host === next.host && seen.provider === next.provider)) out.push(field(entry, 'forRecommended') === true ? { ...next, forRecommended: true } : next)
  }
  return out
}

/** Settings from disk or an older version: each invalid field falls back to its default. A saved login from a build that cannot encrypt is not honoured. */
export function sanitizeBrowserSettings(stored: unknown, build: BuildFacts = { cookieEncryption: false }): BrowserSettings {
  const enabled = field(stored, 'enabled')
  const actions = field(stored, 'actions')
  const keep = field(stored, 'keepLogins') === true && canKeepLogins(build)
  return {
    enabled: typeof enabled === 'boolean' ? enabled : true,
    blocked: sanitizeHostList(field(stored, 'blocked')),
    allowed: sanitizeHostList(field(stored, 'allowed')),
    actions: actions === true,
    keepLogins: keep,
    alwaysAllow: sanitizeAlwaysAllow(field(stored, 'alwaysAllow')),
    saved: canKeepLogins(build) ? sanitizeSaved(field(stored, 'saved')) : []
  }
}

/** A change from the settings screen: an invalid field keeps its previous value; «Keep logins» cannot be switched on where the build cannot encrypt. */
export function acceptBrowserPatch(previous: BrowserSettings, patch: unknown, build: BuildFacts = { cookieEncryption: false }): BrowserSettings {
  const enabled = field(patch, 'enabled')
  const blocked = field(patch, 'blocked')
  const allowed = field(patch, 'allowed')
  const actions = field(patch, 'actions')
  const keep = field(patch, 'keepLogins')
  const alwaysAllow = field(patch, 'alwaysAllow')
  const saved = field(patch, 'saved')
  return {
    enabled: typeof enabled === 'boolean' ? enabled : previous.enabled,
    blocked: Array.isArray(blocked) ? sanitizeHostList(blocked) : previous.blocked,
    allowed: Array.isArray(allowed) ? sanitizeHostList(allowed) : previous.allowed,
    actions: typeof actions === 'boolean' ? actions : previous.actions,
    keepLogins: typeof keep === 'boolean' ? keep && canKeepLogins(build) : previous.keepLogins,
    alwaysAllow: Array.isArray(alwaysAllow) ? sanitizeAlwaysAllow(alwaysAllow) : previous.alwaysAllow,
    saved: Array.isArray(saved) ? sanitizeSaved(saved) : previous.saved
  }
}

/** The «Always allow» of one card (AC-2.9): one entry for the host and kind, once. */
export function withSiteAllow(previous: BrowserSettings, entry: AlwaysAllowEntry): BrowserSettings {
  return { ...previous, alwaysAllow: sanitizeAlwaysAllow([...previous.alwaysAllow, entry]) }
}
