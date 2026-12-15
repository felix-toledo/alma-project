// Initiative settings (spec 035): off by default (AC-1.1); every number is bounded and an invalid one keeps its previous value (AC-1.3).

export const INITIATIVE_SOURCES = ['heartbeat', 'routines', 'approvals', 'house', 'mail', 'contacts'] as const
export type InitiativeSource = (typeof INITIATIVE_SOURCES)[number]
// WhatsApp is the owner's own self chat, and only when it is online (spec 043 AC-9.8, closes 035 plan O-1).
export const INITIATIVE_CHANNELS = ['desktop', 'telegram', 'phone', 'whatsapp'] as const
export type InitiativeChannel = (typeof INITIATIVE_CHANNELS)[number]

/** Q19 defaults; the bounds are plan §10 G1 (open item O-12). */
export interface FollowupLimits {
  maxActive: number
  minReplyMinutes: number
  minLookupMinutes: number
  maxLifeHours: number
  defaultLifeHours: number
}

export const INITIATIVE_BOUNDS = {
  heartbeatCapUsd: { min: 0.01, max: 2, default: 0.1 },
  // plan §12 O-12: bounds proposed, defaults from the spec
  followupCapUsd: { min: 0.01, max: 1, default: 0.05 },
  budgetPerChannel: { min: 1, max: 10, default: 3 },
  followupLimits: {
    maxActive: { min: 1, max: 10, default: 5 },
    minReplyMinutes: { min: 1, max: 60, default: 5 },
    minLookupMinutes: { min: 15, max: 1440, default: 60 },
    maxLifeHours: { min: 1, max: 336, default: 168 },
    defaultLifeHours: { min: 1, max: 336, default: 24 }
  }
} as const

export interface InitiativeSettings {
  enabled: boolean
  sources: Record<InitiativeSource, boolean>
  channels: Record<InitiativeChannel, boolean>
  /** "HH:MM" local; from 23:00 to 08:00 by default (Q2). */
  quietHours: { from: string; to: string }
  budgetPerChannel: number
  heartbeatCapUsd: number
  followupCapUsd: number
  followupLimits: FollowupLimits
  /** Q26: a notable message may reach Telegram at night only when the person allows it. */
  notableAtNight: boolean
}

export function defaultInitiativeSettings(): InitiativeSettings {
  const limits = INITIATIVE_BOUNDS.followupLimits
  return {
    enabled: false,
    // plan §10 G2: all on except mail, so turning the master switch on works at once
    sources: { heartbeat: true, routines: true, approvals: true, house: true, mail: false, contacts: true },
    channels: { desktop: true, telegram: true, phone: true, whatsapp: true },
    quietHours: { from: '23:00', to: '08:00' },
    budgetPerChannel: INITIATIVE_BOUNDS.budgetPerChannel.default,
    heartbeatCapUsd: INITIATIVE_BOUNDS.heartbeatCapUsd.default,
    followupCapUsd: INITIATIVE_BOUNDS.followupCapUsd.default,
    followupLimits: {
      maxActive: limits.maxActive.default,
      minReplyMinutes: limits.minReplyMinutes.default,
      minLookupMinutes: limits.minLookupMinutes.default,
      maxLifeHours: limits.maxLifeHours.default,
      defaultLifeHours: limits.defaultLifeHours.default
    },
    notableAtNight: false
  }
}

const field = (value: unknown, key: string): unknown => (typeof value === 'object' && value !== null ? (value as Record<string, unknown>)[key] : undefined)
const inRange = (value: unknown, b: { min: number; max: number }): value is number => typeof value === 'number' && value >= b.min && value <= b.max
const whole = (value: unknown, b: { min: number; max: number }): value is number => inRange(value, b) && Number.isInteger(value)
const hhmm = (value: unknown): value is string => typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value)

/** One merge for both entry points: a field that is not valid takes `fallback`'s value. */
function merge(fallback: InitiativeSettings, input: unknown): InitiativeSettings {
  const pick = <T>(value: unknown, ok: (v: unknown) => v is T, keep: T): T => (ok(value) ? value : keep)
  const bool = (v: unknown): v is boolean => typeof v === 'boolean'
  const switches = <K extends string>(keys: readonly K[], keep: Record<K, boolean>, from: unknown): Record<K, boolean> =>
    Object.fromEntries(keys.map((k) => [k, pick(field(from, k), bool, keep[k])])) as Record<K, boolean>
  const limits = INITIATIVE_BOUNDS.followupLimits
  const lim = field(input, 'followupLimits')
  const quiet = field(input, 'quietHours')
  const from = field(quiet, 'from')
  const to = field(quiet, 'to')
  const num = (b: { min: number; max: number }) => (v: unknown): v is number => inRange(v, b)
  const int = (b: { min: number; max: number }) => (v: unknown): v is number => whole(v, b)
  const prev = fallback.followupLimits
  return {
    enabled: pick(field(input, 'enabled'), bool, fallback.enabled),
    sources: switches(INITIATIVE_SOURCES, fallback.sources, field(input, 'sources')),
    channels: switches(INITIATIVE_CHANNELS, fallback.channels, field(input, 'channels')),
    // Both ends or neither: half a window would be a different window.
    quietHours: hhmm(from) && hhmm(to) ? { from, to } : fallback.quietHours,
    budgetPerChannel: pick(field(input, 'budgetPerChannel'), int(INITIATIVE_BOUNDS.budgetPerChannel), fallback.budgetPerChannel),
    heartbeatCapUsd: pick(field(input, 'heartbeatCapUsd'), num(INITIATIVE_BOUNDS.heartbeatCapUsd), fallback.heartbeatCapUsd),
    followupCapUsd: pick(field(input, 'followupCapUsd'), num(INITIATIVE_BOUNDS.followupCapUsd), fallback.followupCapUsd),
    followupLimits: {
      maxActive: pick(field(lim, 'maxActive'), int(limits.maxActive), prev.maxActive),
      minReplyMinutes: pick(field(lim, 'minReplyMinutes'), int(limits.minReplyMinutes), prev.minReplyMinutes),
      minLookupMinutes: pick(field(lim, 'minLookupMinutes'), int(limits.minLookupMinutes), prev.minLookupMinutes),
      maxLifeHours: pick(field(lim, 'maxLifeHours'), int(limits.maxLifeHours), prev.maxLifeHours),
      defaultLifeHours: pick(field(lim, 'defaultLifeHours'), int(limits.defaultLifeHours), prev.defaultLifeHours)
    },
    notableAtNight: pick(field(input, 'notableAtNight'), bool, fallback.notableAtNight)
  }
}

/** Settings from disk or an older version: each invalid field falls back to its default (AC-1.1). */
export function sanitizeInitiativeSettings(stored: unknown): InitiativeSettings {
  return merge(defaultInitiativeSettings(), stored)
}

/** A change from the settings screen: an invalid field keeps its previous value (AC-1.3). */
export function acceptInitiativePatch(previous: InitiativeSettings, patch: unknown): InitiativeSettings {
  return merge(previous, patch)
}
