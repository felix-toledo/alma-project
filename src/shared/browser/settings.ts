// The browser's settings (spec 036): on by default (owner, 2026-12-03), the person's blocked sites and the always-allowed ones (AC-4.4, AC-4.5).
import { normalizeBlockedEntry } from './url'

export interface BrowserSettings {
  enabled: boolean
  blocked: string[]
  allowed: string[]
}

export const defaultBrowserSettings = (): BrowserSettings => ({ enabled: true, blocked: [], allowed: [] })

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

/** Settings from disk or an older version: each invalid field falls back to its default. */
export function sanitizeBrowserSettings(stored: unknown): BrowserSettings {
  const enabled = field(stored, 'enabled')
  return { enabled: typeof enabled === 'boolean' ? enabled : true, blocked: sanitizeHostList(field(stored, 'blocked')), allowed: sanitizeHostList(field(stored, 'allowed')) }
}

/** A change from the settings screen: an invalid field keeps its previous value. */
export function acceptBrowserPatch(previous: BrowserSettings, patch: unknown): BrowserSettings {
  const enabled = field(patch, 'enabled')
  const blocked = field(patch, 'blocked')
  const allowed = field(patch, 'allowed')
  return {
    enabled: typeof enabled === 'boolean' ? enabled : previous.enabled,
    blocked: Array.isArray(blocked) ? sanitizeHostList(blocked) : previous.blocked,
    allowed: Array.isArray(allowed) ? sanitizeHostList(allowed) : previous.allowed
  }
}
