// The decisions of a follow-up (spec 035 AC-8.x, BR-12): create, due, what happens after a judgment, what it may cost. Pure: plain values in, a decision out.
import { wouldCross } from '../dream/model'
import type { Judgment } from './judgment'
import { type FollowupKind, FOLLOWUP_KINDS, type FollowupLimits, type FollowupRecord } from './model'

const MINUTE = 60_000

export type CreateDecision =
  | { create: true; everyMinutes: number; lifeHours: number; clamped: ('interval' | 'life')[] }
  | { create: false; reason: 'limit-active' | 'bad-kind' | 'over-allowance' }

const positive = (value: number | undefined): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0

/** The slowest cadence a kind allows: a reply is checked often, a web look-up rarely (Q19). */
const minimumMinutes = (kind: FollowupKind, limits: FollowupLimits): number => (kind === 'mail-reply' ? limits.minReplyMinutes : limits.minLookupMinutes)

/** AC-8.3, AC-9.4, AC-9.6: within the limits or refused with a reason; interval raised and life shortened rather than refused (plan §10 G9). */
export function decideCreate(input: {
  kind: string
  everyMinutes?: number
  lifeHours?: number
  active: number
  limits: FollowupLimits
  /** Alma's declaration that the person asked for it (plan §11 R-4). */
  asked: boolean
  allowance: { used: number; limit: number }
}): CreateDecision {
  const { limits } = input
  if (!(FOLLOWUP_KINDS as readonly string[]).includes(input.kind)) return { create: false, reason: 'bad-kind' }
  if (input.active >= limits.maxActive) return { create: false, reason: 'limit-active' }
  // What the person asked for never uses the allowance; what Alma starts alone does (AC-9.4, AC-9.6).
  if (!input.asked && input.allowance.used >= input.allowance.limit) return { create: false, reason: 'over-allowance' }
  const clamped: ('interval' | 'life')[] = []
  const floor = minimumMinutes(input.kind as FollowupKind, limits)
  const wanted = positive(input.everyMinutes) ? input.everyMinutes : floor
  if (wanted < floor) clamped.push('interval')
  const asked = positive(input.lifeHours) ? input.lifeHours : Math.min(limits.defaultLifeHours, limits.maxLifeHours)
  if (asked > limits.maxLifeHours) clamped.push('life')
  return { create: true, everyMinutes: Math.max(wanted, floor), lifeHours: Math.min(asked, limits.maxLifeHours), clamped }
}

/** Whether a check is due. A time before the last check (or before creation) means the clock moved backwards: not due. After a sleep exactly one overdue check is due, because the check records its own time (AC-8.11, AC-8.13). */
export function isCheckDue(record: Pick<FollowupRecord, 'createdAt' | 'lastCheckAt' | 'everyMinutes'>, now: number): boolean {
  const since = record.lastCheckAt ?? record.createdAt
  return now >= since && now - since >= record.everyMinutes * MINUTE
}

/** Its life ran out (AC-8.7). A clock before creation never expires one. */
export function isExpired(record: Pick<FollowupRecord, 'createdAt' | 'endsAt'>, now: number): boolean {
  return now >= record.createdAt && now >= record.endsAt
}

export const END_REASONS = ['expired', 'cannot', 'capped', 'cancelled', 'done'] as const
export type EndReason = (typeof END_REASONS)[number]

const HOUR = 3_600_000

/** AC-8.5 to AC-8.8: what a judgment leaves of the follow-up. Only the cadence can change, never past the limits; the life is never extended (BR-12). */
export function decideAfterJudgment(record: FollowupRecord, verdict: Judgment, now: number, limits: FollowupLimits): { keep: true; record: FollowupRecord } | { keep: false; reason: EndReason } {
  if (verdict.kind === 'done') return { keep: false, reason: 'done' }
  if (verdict.kind === 'cannot') return { keep: false, reason: 'cannot' }
  // The person may have lowered the maximum since the follow-up was created.
  const next: FollowupRecord = {
    ...record,
    endsAt: Math.min(record.endsAt, record.createdAt + limits.maxLifeHours * HOUR),
    everyMinutes: verdict.kind === 'reschedule' ? Math.max(verdict.everyMinutes, minimumMinutes(record.kind, limits)) : record.everyMinutes
  }
  return isExpired(next, now) ? { keep: false, reason: 'expired' } : { keep: true, record: next }
}

/** AC-8.10: the next judgment may not take the follow-up past its own cap, nor the day past the heartbeat's cap that it shares (Q21). A cheap test costs 0 and is always affordable. */
export function judgmentBudget(record: Pick<FollowupRecord, 'spentUsd' | 'capUsd'>, nextUsd: number, dailySpentUsd: number, heartbeatCapUsd: number): 'ok' | 'own-cap' | 'day-cap' {
  if (nextUsd <= 0) return 'ok'
  // Its own cap ends the follow-up; the day's shared pool only makes it wait for another day (a spent pool is not this follow-up's doing).
  if (wouldCross(record.spentUsd, nextUsd, 0, record.capUsd)) return 'own-cap'
  return wouldCross(dailySpentUsd, nextUsd, 0, heartbeatCapUsd) ? 'day-cap' : 'ok'
}

export const judgmentAffordable = (record: Pick<FollowupRecord, 'spentUsd' | 'capUsd'>, nextUsd: number, dailySpentUsd: number, heartbeatCapUsd: number): boolean => judgmentBudget(record, nextUsd, dailySpentUsd, heartbeatCapUsd) === 'ok'
