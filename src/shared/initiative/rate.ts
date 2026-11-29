// Per-source event rate limit (spec 035 AC-2.4, Q5): at most 1 candidate per 30 s and 5 per 10 minutes. One history of admitted times per source.

export const EVENT_RATE = { perSourceGapMs: 30_000, perSourceWindowMs: 600_000, perSourceMax: 5 } as const

export function admitEvent(history: readonly number[], now: number): { admit: boolean; history: number[] } {
  // A time after `now` means the clock moved backwards: those are kept (nothing is forgotten) and nothing new is admitted.
  const recent = history.filter((t) => now - t < EVENT_RATE.perSourceWindowMs)
  const last = Math.max(...recent, Number.NEGATIVE_INFINITY)
  const admit = recent.length < EVENT_RATE.perSourceMax && now - last >= EVENT_RATE.perSourceGapMs
  return { admit, history: admit ? [...recent, now] : recent }
}
