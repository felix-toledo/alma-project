// What Alma may start on its own in a day (spec 035 AC-9.4, BR-19): proportional to how much the person uses it.
import { dayKey } from '../presence'

/** Until the person has 5 days of use, 5 a day (BR-19). */
export const ALLOWANCE_FLOOR = 5
const KEPT_DAYS = 10
const AVERAGE_DAYS = 5

type Usage = Readonly<Record<string, number>>

/** The days that had at least one prompt, newest first. Keys are YYYY-MM-DD, so string order is date order; a clock moved back removes none. */
const usedDays = (usage: Usage): string[] =>
  Object.keys(usage)
    .filter((key) => usage[key] > 0)
    .sort()
    .reverse()

/** Counts one of the person's own prompts on the day `now` belongs to (the 02:00 edge) and keeps the last 10 days. */
export function recordPrompt(usage: Usage, now: Date): Record<string, number> {
  const key = dayKey(now)
  const next = { ...usage, [key]: (usage[key] ?? 0) + 1 }
  return Object.fromEntries(
    Object.keys(next)
      .sort()
      .slice(-KEPT_DAYS)
      .map((k) => [k, next[k]])
  )
}

// `_now` is part of the contract (plan §3.3) but the stored days alone decide: a clock moved backwards never lowers the count.
export function daysOfUse(usage: Usage, _now: Date): number {
  return usedDays(usage).length
}

/** Average prompts a day over the 5 most recent days of use, today included when it has one (plan §10 G3, open item O-10). */
export function averagePrompts(usage: Usage, _now: Date): number {
  const days = usedDays(usage).slice(0, AVERAGE_DAYS)
  return days.length === 0 ? 0 : days.reduce((sum, d) => sum + usage[d], 0) / days.length
}

/** One thing for every 3 prompts, rounding up (BR-19); the average of 10 gives 4. */
export function allowanceFromAverage(average: number): number {
  return Math.ceil(average / 3)
}

export function dailyAllowance(usage: Usage, now: Date): number {
  return daysOfUse(usage, now) < AVERAGE_DAYS ? ALLOWANCE_FLOOR : allowanceFromAverage(averagePrompts(usage, now))
}
