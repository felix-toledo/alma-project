// Recommended-tasks settings (spec 057): off by default (AC-1.1); a Do cap that is not valid keeps its previous value (AC-1.4).

export const RECOMMENDATION_BOUNDS = {
  doCapPerTaskUsd: { min: 0.05, max: 5, default: 0.5 },
  doCapPerDayUsd: { min: 0.1, max: 20, default: 2 }
} as const

export const MAX_CARDS_RECOMMENDED = 5
export const EXPIRY_DAYS = 7
export const DISMISS_DAYS = 10
export const HISTORY_DAYS = 90
export const MAX_DO_RUNS = 2

export interface RecommendationSettings {
  enabled: boolean
  origins: { heartbeat: boolean; dream: boolean }
  sources: { conversations: boolean; notes: boolean; mail: boolean }
  doCapPerTaskUsd: number
  doCapPerDayUsd: number
}

export function defaultRecommendationSettings(): RecommendationSettings {
  return {
    enabled: false,
    origins: { heartbeat: true, dream: true },
    sources: { conversations: true, notes: true, mail: false },
    doCapPerTaskUsd: RECOMMENDATION_BOUNDS.doCapPerTaskUsd.default,
    doCapPerDayUsd: RECOMMENDATION_BOUNDS.doCapPerDayUsd.default
  }
}

const field = (value: unknown, key: string): unknown => (typeof value === 'object' && value !== null ? (value as Record<string, unknown>)[key] : undefined)
const bool = (value: unknown, keep: boolean): boolean => (typeof value === 'boolean' ? value : keep)
const bounded = (value: unknown, b: { min: number; max: number }, keep: number): number =>
  typeof value === 'number' && Number.isFinite(value) && value >= b.min && value <= b.max ? value : keep

function merge(fallback: RecommendationSettings, input: unknown): RecommendationSettings {
  const origins = field(input, 'origins')
  const sources = field(input, 'sources')
  return {
    enabled: bool(field(input, 'enabled'), fallback.enabled),
    origins: {
      heartbeat: bool(field(origins, 'heartbeat'), fallback.origins.heartbeat),
      dream: bool(field(origins, 'dream'), fallback.origins.dream)
    },
    sources: {
      conversations: bool(field(sources, 'conversations'), fallback.sources.conversations),
      notes: bool(field(sources, 'notes'), fallback.sources.notes),
      mail: bool(field(sources, 'mail'), fallback.sources.mail)
    },
    doCapPerTaskUsd: bounded(field(input, 'doCapPerTaskUsd'), RECOMMENDATION_BOUNDS.doCapPerTaskUsd, fallback.doCapPerTaskUsd),
    doCapPerDayUsd: bounded(field(input, 'doCapPerDayUsd'), RECOMMENDATION_BOUNDS.doCapPerDayUsd, fallback.doCapPerDayUsd)
  }
}

/** Settings from disk or an older version: each invalid field falls back to its default. */
export function sanitizeRecommendationSettings(stored: unknown): RecommendationSettings {
  return merge(defaultRecommendationSettings(), stored)
}

/** A change from the settings screen: an invalid field keeps its previous value. */
export function acceptRecommendationPatch(previous: RecommendationSettings, patch: unknown): RecommendationSettings {
  return merge(previous, patch)
}

export interface UpstreamSwitches {
  initiativesOn: boolean
  heartbeatSourceOn: boolean
  dreamOn: boolean
}

/** An origin runs only when the master switch, its own switch and the switch of the engine it follows are on (AC-1.2). */
export function canRun(settings: RecommendationSettings, origin: 'heartbeat' | 'dream', up: UpstreamSwitches): boolean {
  if (!settings.enabled || !settings.origins[origin]) return false
  return origin === 'heartbeat' ? up.initiativesOn && up.heartbeatSourceOn : up.dreamOn
}

/** A source that is off is never read (AC-1.2); with the master switch off nothing is. */
export function canRead(settings: RecommendationSettings, source: keyof RecommendationSettings['sources']): boolean {
  return settings.enabled && settings.sources[source]
}
