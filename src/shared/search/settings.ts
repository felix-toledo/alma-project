// Web search settings (spec 044): provider-native search is opt-in (Q4) with a monthly USD cap (Q5). The keys are secrets, not here.
import { NATIVE_CAP_DEFAULT } from './rules'

export interface SearchSettings {
  native: { enabled: boolean; capUsd: number }
}

export const defaultSearchSettings = (): SearchSettings => ({ native: { enabled: false, capUsd: NATIVE_CAP_DEFAULT } })

// Any finite amount above zero (plan §9 item 8).
const validCap = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0

const field = (value: unknown, key: string): unknown => (typeof value === 'object' && value !== null ? (value as Record<string, unknown>)[key] : undefined)

/** Settings from disk or an older version: each invalid field falls back to its default. */
export function sanitizeSearchSettings(stored: unknown): SearchSettings {
  return acceptSearchPatch(defaultSearchSettings(), { native: field(stored, 'native') })
}

/** A change from the settings screen: an invalid field keeps its previous value. */
export function acceptSearchPatch(previous: SearchSettings, patch: unknown): SearchSettings {
  const native = field(patch, 'native')
  const enabled = field(native, 'enabled')
  const capUsd = field(native, 'capUsd')
  return { native: { enabled: typeof enabled === 'boolean' ? enabled : previous.native.enabled, capUsd: validCap(capUsd) ? capUsd : previous.native.capUsd } }
}
