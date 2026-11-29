import { describe, expect, it } from 'vitest'
import { FOLLOWUP_DEFAULTS, FollowupRecordSchema } from '../src/shared/followup/model'
import type { FollowupRecord } from '../src/shared/followup/model'
import { newUrls, replyArrived } from '../src/shared/followup/compare'
import { JudgmentSchema, parseJudgment } from '../src/shared/followup/judgment'
import { decideAfterJudgment, decideCreate, END_REASONS, isCheckDue, isExpired, judgmentAffordable } from '../src/shared/followup/rules'

const record = (over: Record<string, unknown> = {}) => ({
  id: 'f1',
  kind: 'mail-reply',
  request: 'Tell me when Juan answers about the match',
  doneWhen: 'Juan says whether he can watch it',
  target: { to: 'juan@example.com', sentAt: 1_000 },
  everyMinutes: 5,
  createdAt: 1_000,
  endsAt: 90_000_000,
  reportTo: { threadId: 't1' },
  urgent: false,
  asked: true,
  checks: 0,
  judgments: 0,
  spentUsd: 0,
  capUsd: 0.05,
  ...over
})

describe('follow-up model (spec 035 T28)', () => {
  it('AC-8.2 (035) the record is validated', () => {
    expect(FollowupRecordSchema.safeParse(record()).success).toBe(true)
    expect(FollowupRecordSchema.safeParse(record({ kind: 'web-lookup', target: { query: 'tickets', seenUrls: [] } })).success).toBe(true)
    // The person's words are cut at 500 characters.
    const long = FollowupRecordSchema.parse(record({ request: 'x'.repeat(600) }))
    expect(long.request).toHaveLength(500)
    // Strict: an unknown key, an empty request, a bad kind, a target of the other kind are all refused.
    expect(FollowupRecordSchema.safeParse(record({ extra: 1 })).success).toBe(false)
    expect(FollowupRecordSchema.safeParse(record({ request: '   ' })).success).toBe(false)
    expect(FollowupRecordSchema.safeParse(record({ kind: 'vault-note' })).success).toBe(false)
    expect(FollowupRecordSchema.safeParse(record({ target: { query: 'q', seenUrls: [] } })).success).toBe(false)
    expect(FollowupRecordSchema.safeParse(record({ kind: 'web-lookup' })).success).toBe(false)
  })

  it('AC-8.3 (035) the limits default to the decided ones (Q19)', () => {
    expect(FOLLOWUP_DEFAULTS).toEqual({ maxActive: 5, minReplyMinutes: 5, minLookupMinutes: 60, maxLifeHours: 168, defaultLifeHours: 24 })
  })
})

const create = (over: Record<string, unknown> = {}) =>
  decideCreate({ kind: 'mail-reply', active: 0, limits: FOLLOWUP_DEFAULTS, asked: true, allowance: { used: 0, limit: 5 }, ...over } as Parameters<typeof decideCreate>[0])

describe('follow-up creation decision (spec 035 T29)', () => {
  it('AC-8.3 (035) limits', () => {
    // The 6th active one is refused with a reason; the 5th is fine.
    expect(create({ active: 5 })).toEqual({ create: false, reason: 'limit-active' })
    expect(create({ active: 4 })).toMatchObject({ create: true })
    // A reply check at most every 5 minutes, a web look-up every 60 (plan §10 G9: raised, not refused).
    expect(create({ everyMinutes: 1 })).toMatchObject({ create: true, everyMinutes: 5, clamped: ['interval'] })
    expect(create({ kind: 'web-lookup', everyMinutes: 10 })).toMatchObject({ everyMinutes: 60, clamped: ['interval'] })
    expect(create({ everyMinutes: 5 })).toMatchObject({ everyMinutes: 5, clamped: [] })
    // 30 days is shortened to 7; no life given is 24 hours; 7 days exactly is kept.
    expect(create({ lifeHours: 720 })).toMatchObject({ lifeHours: 168, clamped: ['life'] })
    expect(create({ lifeHours: 168 })).toMatchObject({ lifeHours: 168, clamped: [] })
    expect(create({})).toMatchObject({ lifeHours: 24, everyMinutes: 5, clamped: [] })
    // Nonsense falls back as if nothing was given; the person's own edited limits are the ones used.
    expect(create({ lifeHours: Number.NaN, everyMinutes: -3 })).toMatchObject({ lifeHours: 24, everyMinutes: 5 })
    expect(create({ everyMinutes: 1, limits: { ...FOLLOWUP_DEFAULTS, minReplyMinutes: 10 } })).toMatchObject({ everyMinutes: 10 })
    expect(create({ kind: 'vault-note' })).toEqual({ create: false, reason: 'bad-kind' })
  })

  it('AC-9.6 (035) an asked-for follow-up is always created', () => {
    expect(create({ asked: true, allowance: { used: 9, limit: 5 } })).toMatchObject({ create: true })
    // The hard limits still bind.
    expect(create({ asked: true, allowance: { used: 9, limit: 5 }, active: 5 })).toEqual({ create: false, reason: 'limit-active' })
    expect(create({ asked: true, lifeHours: 24 * 30, allowance: { used: 9, limit: 5 } })).toMatchObject({ lifeHours: 168 })
  })

  it('AC-9.4 (035) an unasked follow-up over the allowance is not created', () => {
    expect(create({ asked: false, allowance: { used: 5, limit: 5 } })).toEqual({ create: false, reason: 'over-allowance' })
    expect(create({ asked: false, allowance: { used: 4, limit: 5 } })).toMatchObject({ create: true })
  })

  it('AC-8.13 (035) decideCreate does not touch its inputs', () => {
    const input = Object.freeze({ kind: 'web-lookup', everyMinutes: 1, lifeHours: 999, active: 1, limits: Object.freeze({ ...FOLLOWUP_DEFAULTS }), asked: false, allowance: Object.freeze({ used: 0, limit: 5 }) }) as Parameters<typeof decideCreate>[0]
    expect(decideCreate(input)).toEqual(decideCreate(input))
  })
})

const MIN = 60_000
const rec = (over: Partial<FollowupRecord> = {}): FollowupRecord => FollowupRecordSchema.parse(record(over))

describe('follow-up due (spec 035 T30)', () => {
  it('AC-8.13 (035) isCheckDue', () => {
    const r = rec({ createdAt: 0, everyMinutes: 5, endsAt: 10 * 60 * MIN })
    // Never checked: measured from creation.
    expect(isCheckDue(r, 5 * MIN - 1)).toBe(false)
    expect(isCheckDue(r, 5 * MIN)).toBe(true)
    // Measured from the last check once there is one.
    const checked = { ...r, lastCheckAt: 20 * MIN }
    expect(isCheckDue(checked, 25 * MIN - 1)).toBe(false)
    expect(isCheckDue(checked, 25 * MIN)).toBe(true)
    // A clock moved backwards is not due.
    expect(isCheckDue(checked, 10 * MIN)).toBe(false)
    // After sleep: one overdue check, and once it is recorded the next is a full interval away (not one per missed interval).
    expect(isCheckDue(checked, 20 * MIN + 600 * MIN)).toBe(true)
    expect(isCheckDue({ ...checked, lastCheckAt: 620 * MIN }, 620 * MIN + 1)).toBe(false)
    // Frozen input.
    expect(isCheckDue(Object.freeze({ ...r }), 6 * MIN)).toBe(true)
  })

  it('AC-8.11 (035) a life that ended is expired, a clock moved backwards never expires', () => {
    const r = rec({ createdAt: 1_000, endsAt: 5_000 })
    expect(isExpired(r, 4_999)).toBe(false)
    expect(isExpired(r, 5_000)).toBe(true)
    expect(isExpired(r, 500)).toBe(false)
  })
})

describe('cheap tests and judgment schema (spec 035 T33)', () => {
  const target = { to: 'juan@example.com', sentAt: 1_000 }
  it('AC-8.4 (035) cheap tests: a reply from the addressee after the send counts', () => {
    expect(replyArrived([{ date: 2_000, from: 'Juan <juan@example.com>' }], target)).toBe(true)
    expect(replyArrived([{ date: 2_000, from: 'JUAN@EXAMPLE.COM' }], target)).toBe(true)
    // Someone else, a mail from before the send, a bounce from a mailer, nothing.
    expect(replyArrived([{ date: 2_000, from: 'maria@example.com' }], target)).toBe(false)
    expect(replyArrived([{ date: 999, from: 'juan@example.com' }], target)).toBe(false)
    expect(replyArrived([{ date: 2_000, from: 'Mail Delivery Subsystem <mailer-daemon@googlemail.com>' }], target)).toBe(false)
    expect(replyArrived([], target)).toBe(false)
    // One of several is enough; a lookalike address is not the addressee.
    expect(replyArrived([{ date: 3_000, from: 'x@y.com' }, { date: 3_100, from: 'juan@example.com' }], target)).toBe(true)
    expect(replyArrived([{ date: 3_000, from: 'notjuan@example.com' }], target)).toBe(false)
  })

  it('AC-8.4 (035) newUrls: only URLs never seen, order kept', () => {
    expect(newUrls(['https://a.com/1'], ['https://b.com/2', 'https://a.com/1', 'https://c.com/3', 'https://b.com/2'])).toEqual(['https://b.com/2', 'https://c.com/3'])
    expect(newUrls([], [])).toEqual([])
    expect(newUrls(['https://a.com/1'], ['https://a.com/1'])).toEqual([])
  })

  it('AC-8.5 (035) judgment schema', () => {
    expect(parseJudgment('{"kind":"done","summary":"He can watch it"}')).toEqual({ kind: 'done', summary: 'He can watch it' })
    expect(parseJudgment('```json\n{"kind":"not-yet","reason":"asks for more time"}\n```')).toEqual({ kind: 'not-yet', reason: 'asks for more time' })
    expect(parseJudgment('{"kind":"reschedule","everyMinutes":1440}')).toEqual({ kind: 'reschedule', everyMinutes: 1440 })
    expect(parseJudgment('{"kind":"cannot","reason":"the address bounced"}')).toEqual({ kind: 'cannot', reason: 'the address bounced' })
    // Anything else counts as not-yet: not JSON, unknown kind, extra keys, empty summary, a bad cadence.
    for (const bad of ['sure!', '{"kind":"explode"}', '{"kind":"done","summary":"x","extra":1}', '{"kind":"done","summary":""}', '{"kind":"reschedule","everyMinutes":0}', '{"kind":"reschedule","everyMinutes":1.5}', '[]', '']) {
      expect(parseJudgment(bad)).toEqual({ kind: 'not-yet' })
    }
    expect(JudgmentSchema.safeParse({ kind: 'done', summary: 'x'.repeat(2000) }).success).toBe(false)
  })
})

describe('after a judgment (spec 035 T31)', () => {
  const HOURS = 3_600_000
  const base = rec({ createdAt: 0, endsAt: 24 * HOURS, everyMinutes: 5 })
  const after = (verdict: Parameters<typeof decideAfterJudgment>[1], over: Partial<FollowupRecord> = {}, now = HOURS) => decideAfterJudgment({ ...base, ...over }, verdict, now, FOLLOWUP_DEFAULTS)

  it('AC-8.7 (035) every end has a reason', () => {
    expect([...END_REASONS].sort()).toEqual(['cancelled', 'capped', 'cannot', 'done', 'expired'].sort())
    expect(after({ kind: 'done', summary: 'x' })).toEqual({ keep: false, reason: 'done' })
    expect(after({ kind: 'cannot', reason: 'x' })).toEqual({ keep: false, reason: 'cannot' })
    // Not-yet at the very end of its life ends as expired, never silently active.
    expect(after({ kind: 'not-yet' }, {}, 24 * HOURS)).toEqual({ keep: false, reason: 'expired' })
    expect(after({ kind: 'reschedule', everyMinutes: 60 }, {}, 25 * HOURS)).toEqual({ keep: false, reason: 'expired' })
  })

  it('AC-8.5 (035) not-yet keeps the follow-up', () => {
    expect(after({ kind: 'not-yet', reason: 'asked for time' })).toEqual({ keep: true, record: base })
  })

  it('AC-8.8 (035) reschedule stays inside the limits', () => {
    expect(after({ kind: 'reschedule', everyMinutes: 1 })).toMatchObject({ keep: true, record: { everyMinutes: 5 } })
    const lookup = { kind: 'web-lookup' as const, target: { query: 'q', seenUrls: [] } }
    expect(after({ kind: 'reschedule', everyMinutes: 1 }, lookup)).toMatchObject({ keep: true, record: { everyMinutes: 60 } })
    expect(after({ kind: 'reschedule', everyMinutes: 1440 }, lookup)).toMatchObject({ keep: true, record: { everyMinutes: 1440 } })
    // A life is never extended, and never past the maximum even when the person lowered it since.
    const kept = after({ kind: 'reschedule', everyMinutes: 60 })
    expect(kept).toMatchObject({ keep: true, record: { endsAt: 24 * HOURS } })
    const lowered = decideAfterJudgment({ ...base, endsAt: 300 * HOURS }, { kind: 'not-yet' }, HOURS, { ...FOLLOWUP_DEFAULTS, maxLifeHours: 48 })
    expect(lowered).toMatchObject({ keep: true, record: { endsAt: 48 * HOURS } })
    // Frozen input.
    expect(() => decideAfterJudgment(Object.freeze({ ...base }), { kind: 'not-yet' }, HOURS, FOLLOWUP_DEFAULTS)).not.toThrow()
  })
})

describe('follow-up cost (spec 035 T32)', () => {
  const r = rec({ capUsd: 0.05, spentUsd: 0.03 })
  it('AC-8.10 (035) cost caps', () => {
    // Exactly at the follow-up cap is allowed; a hair over is not.
    expect(judgmentAffordable(r, 0.02, 0, 0.1)).toBe(true)
    expect(judgmentAffordable(r, 0.020001, 0, 0.1)).toBe(false)
    // The heartbeat's day cap is shared (Q21): exactly at it is allowed.
    expect(judgmentAffordable(rec({ spentUsd: 0 }), 0.02, 0.08, 0.1)).toBe(true)
    expect(judgmentAffordable(rec({ spentUsd: 0 }), 0.02, 0.0801, 0.1)).toBe(false)
    // A cheap test costs nothing and is always affordable.
    expect(judgmentAffordable(rec({ spentUsd: 0.05 }), 0, 0.1, 0.1)).toBe(true)
    // Float sums land on the cap, not a hair over it.
    expect(judgmentAffordable(rec({ spentUsd: 0.1 + 0.1, capUsd: 0.25 }), 0.05, 0, 1)).toBe(true)
  })
})
