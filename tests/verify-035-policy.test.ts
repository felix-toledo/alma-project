// Independent verification of spec 035 groups 3, 4 and 5 (delivery policy, feedback, unattended approvals). Written from the spec only.
import { describe, expect, it } from 'vitest'
import { approvalExpired } from '../src/shared/initiative/approval'
import type { Candidate } from '../src/shared/initiative/candidate'
import { applyAnswer, noteDelivered, noteEngaged, reenable } from '../src/shared/initiative/feedback'
import { decideDelivery, type PolicyInput } from '../src/shared/initiative/policy'
import { inQuietHours } from '../src/shared/initiative/quiet'
import { defaultInitiativeSettings } from '../src/shared/initiative/settings'

const at = (h: number, m = 0, d = 10) => new Date(2026, 10, d, h, m, 0)
const cand = (over: Partial<Candidate> = {}): Candidate => ({ id: 'c1', source: 'heartbeat', kind: 'initiative', itemKey: 'reminder:x', category: 'reminder', text: 't', why: 'w', createdAt: 0, ...over })
const on = { ...defaultInitiativeSettings(), enabled: true }
const input = (over: Partial<PolicyInput> = {}): PolicyInput => ({
  candidate: cand(),
  now: at(12),
  settings: on,
  focus: 'unknown',
  desktop: { busy: false, away: false },
  phoneAvailable: true,
  telegramBound: true,
  counts: { desktop: 0, telegram: 0, phone: 0, whatsapp: 0 },
  allowance: { used: 0, limit: 5 },
  sent: [],
  silenced: new Set(),
  pausedChannels: new Set(),
  ...over
})
const Q = { from: '23:00', to: '08:00' }

describe('quiet hours edges (035 AC-3.1, AC-3.2)', () => {
  it('AC-3.1 22:59 is not quiet, 23:00 is, 07:59 is, 08:00 is not', () => {
    expect(inQuietHours(at(22, 59), Q, 'off')).toBe(false)
    expect(inQuietHours(at(23, 0), Q, 'off')).toBe(true)
    expect(inQuietHours(at(0, 0), Q, 'off')).toBe(true)
    expect(inQuietHours(at(7, 59), Q, 'off')).toBe(true)
    expect(inQuietHours(at(8, 0), Q, 'off')).toBe(false)
  })
  it('AC-3.1 a candidate at 23:00 is folded, at 08:00 delivered', () => {
    expect(decideDelivery(input({ now: at(23, 0) }))).toEqual({ outcome: 'fold', reason: 'quiet' })
    expect(decideDelivery(input({ now: at(8, 0) })).outcome).toBe('deliver')
  })
  it('AC-3.1 a clock moved backwards into the night is quiet again; back to the day is not', () => {
    expect(decideDelivery(input({ now: at(12) })).outcome).toBe('deliver')
    expect(decideDelivery(input({ now: at(3, 0, 9) })).outcome).toBe('fold')
  })
  it('AC-3.2 Focus on at noon is quiet; unknown leaves it to the clock', () => {
    expect(decideDelivery(input({ focus: 'on' }))).toEqual({ outcome: 'fold', reason: 'quiet' })
    expect(decideDelivery(input({ focus: 'unknown' })).outcome).toBe('deliver')
    expect(decideDelivery(input({ focus: 'unknown', now: at(23, 30) })).outcome).toBe('fold')
  })
})

describe('delivery policy (035 group 3)', () => {
  it('AC-1.1 master switch off drops everything', () => {
    expect(decideDelivery(input({ settings: defaultInitiativeSettings() }))).toEqual({ outcome: 'drop', reason: 'off' })
  })
  it('AC-1.2 a source that is off is dropped, a channel that is off is never used', () => {
    expect(decideDelivery(input({ settings: { ...on, sources: { ...on.sources, heartbeat: false } } }))).toEqual({ outcome: 'drop', reason: 'source-off' })
    const v = decideDelivery(input({ settings: { ...on, channels: { ...on.channels, telegram: false } } }))
    expect(v.outcome === 'deliver' && v.channels.telegram).toEqual({ skip: 'channel-off' })
    expect(decideDelivery(input({ settings: { ...on, channels: { desktop: false, telegram: false, phone: false, whatsapp: false } } })).outcome).toBe('drop')
  })
  it('AC-3.3 a channel at its budget is skipped; all channels at budget folds', () => {
    const v = decideDelivery(input({ counts: { desktop: 0, telegram: 3, phone: 0, whatsapp: 0 } }))
    expect(v.outcome === 'deliver' && v.channels.telegram).toEqual({ skip: 'budget' })
    expect(v.outcome === 'deliver' && v.channels.desktop).toBe('now')
    expect(decideDelivery(input({ counts: { desktop: 3, telegram: 3, phone: 3, whatsapp: 3 } }))).toEqual({ outcome: 'fold', reason: 'budget' })
    expect(decideDelivery(input({ counts: { desktop: 2, telegram: 2, phone: 2, whatsapp: 2 } })).outcome).toBe('deliver')
  })
  it('AC-3.3 the budget does not limit follow-up results or expired approvals', () => {
    const full = { desktop: 9, telegram: 9, phone: 9, whatsapp: 9 }
    expect(decideDelivery(input({ counts: full, candidate: cand({ kind: 'followup-result', source: 'followup', category: 'followup' }) })).outcome).toBe('deliver')
    expect(decideDelivery(input({ counts: full, candidate: cand({ kind: 'approval-expired', source: 'approvals', category: 'approval-pending' }) })).outcome).toBe('deliver')
  })
  it('AC-3.4 a busy or away desktop defers, the others still go now', () => {
    const v = decideDelivery(input({ desktop: { busy: true, away: false } }))
    expect(v.outcome === 'deliver' && v.channels).toEqual({ desktop: 'defer', telegram: 'now', phone: 'now', whatsapp: { skip: 'channel-off' } })
  })
  it('AC-3.5 same source+item+day is dropped; the next day is not', () => {
    const sent = [{ source: 'heartbeat', itemKey: 'reminder:x', day: '2026-11-10' }]
    expect(decideDelivery(input({ sent }))).toEqual({ outcome: 'drop', reason: 'duplicate' })
    expect(decideDelivery(input({ sent, now: at(8, 0, 11) })).outcome).toBe('deliver')
  })
  it('AC-3.5 / BR-8 the day edge is 02:00: 01:59 on the 11th is still the 10th', () => {
    const sent = [{ source: 'heartbeat', itemKey: 'reminder:x', day: '2026-11-10' }]
    const s = { ...on, quietHours: { from: '03:00', to: '04:00' } }
    expect(decideDelivery(input({ sent, now: at(1, 59, 11), settings: s }))).toEqual({ outcome: 'drop', reason: 'duplicate' })
    expect(decideDelivery(input({ sent, now: at(2, 0, 11), settings: s })).outcome).toBe('deliver')
  })
  it('AC-3.5 an item answered "not now" counts as sent: dropped the same day', () => {
    expect(decideDelivery(input({ sent: [{ source: 'heartbeat', itemKey: 'reminder:x', day: '2026-11-10', answer: 'notNow' }] })).outcome).toBe('drop')
  })
  it('AC-3.5 another item key or another source is not a duplicate', () => {
    const sent = [
      { source: 'heartbeat', itemKey: 'reminder:y', day: '2026-11-10' },
      { source: 'routines', itemKey: 'reminder:x', day: '2026-11-10' }
    ]
    expect(decideDelivery(input({ sent })).outcome).toBe('deliver')
  })
  it('AC-3.6 a silenced category is dropped even when notable and urgent', () => {
    const c = cand({ kind: 'notable', urgent: true, notable: { level: 'urgent', reason: 'r' } })
    expect(decideDelivery(input({ candidate: c, silenced: new Set(['reminder']) }))).toEqual({ outcome: 'drop', reason: 'silenced' })
    const f = cand({ kind: 'followup-result', source: 'followup', category: 'followup', urgent: true })
    expect(decideDelivery(input({ candidate: f, silenced: new Set(['followup']) })).outcome).toBe('drop')
  })
  it('AC-9.3 notable at night: folded by default, Telegram only when allowed, never the other channels', () => {
    const c = cand({ kind: 'notable', notable: { level: 'urgent', reason: 'r' } })
    expect(decideDelivery(input({ candidate: c, now: at(2) }))).toEqual({ outcome: 'fold', reason: 'quiet' })
    const s = { ...on, notableAtNight: true }
    const v = decideDelivery(input({ candidate: c, now: at(2), settings: s }))
    expect(v.outcome === 'deliver' && v.channels).toEqual({ desktop: { skip: 'quiet' }, telegram: 'now', phone: { skip: 'quiet' }, whatsapp: { skip: 'channel-off' } })
    expect(decideDelivery(input({ now: at(2), settings: s })).outcome).toBe('fold')
  })
  it('AC-9.3 a notable over the allowance is folded; under it goes and ignores the per-channel budget', () => {
    const c = cand({ kind: 'notable', notable: { level: 'urgent', reason: 'r' } })
    expect(decideDelivery(input({ candidate: c, allowance: { used: 5, limit: 5 } }))).toEqual({ outcome: 'fold', reason: 'over-allowance' })
    expect(decideDelivery(input({ candidate: c, allowance: { used: 4, limit: 5 }, counts: { desktop: 9, telegram: 9, phone: 9, whatsapp: 9 } })).outcome).toBe('deliver')
  })
  it('AC-8.15 only an urgent follow-up result passes quiet hours; a non-urgent one is folded', () => {
    const f = (urgent: boolean) => cand({ kind: 'followup-result', source: 'followup', category: 'followup', urgent })
    expect(decideDelivery(input({ candidate: f(false), now: at(2) }))).toEqual({ outcome: 'fold', reason: 'quiet' })
    expect(decideDelivery(input({ candidate: f(true), now: at(2) })).outcome).toBe('deliver')
  })
  it('AC-3.1 an urgent flag on an ordinary initiative does not pass quiet hours', () => {
    expect(decideDelivery(input({ candidate: cand({ urgent: true }), now: at(2) })).outcome).toBe('fold')
  })
  it('AC-3.4 an expired candidate is dropped', () => {
    expect(decideDelivery(input({ candidate: cand({ expiresAt: at(11).getTime() }) }))).toEqual({ outcome: 'drop', reason: 'expired' })
  })
})

describe('feedback (035 group 4)', () => {
  const rec = { notNowStreak: 0, silenced: false }
  it('AC-4.2 useful changes nothing but a streak', () => {
    expect(applyAnswer(rec, 'useful')).toEqual(rec)
  })
  it('AC-4.3 one not-now does not silence, two in a row do, useful in between resets', () => {
    const one = applyAnswer(rec, 'notNow')
    expect(one.silenced).toBe(false)
    expect(applyAnswer(one, 'notNow').silenced).toBe(true)
    expect(applyAnswer(applyAnswer(applyAnswer(rec, 'notNow'), 'useful'), 'notNow').silenced).toBe(false)
  })
  it('AC-4.4 never silences at once', () => {
    expect(applyAnswer(rec, 'never').silenced).toBe(true)
  })
  it('AC-4.4 a silenced category stays silenced after "useful"', () => {
    expect(applyAnswer({ notNowStreak: 0, silenced: true }, 'useful').silenced).toBe(true)
  })
  it('AC-4.5 re-enabling clears the silence and the streak', () => {
    expect(reenable({ notNowStreak: 2, silenced: true })).toEqual(rec)
    expect(applyAnswer(reenable(applyAnswer(applyAnswer(rec, 'notNow'), 'notNow')), 'notNow').silenced).toBe(false)
  })
  it('AC-4.6 the 5th unanswered delivery in a row pauses the channel, the 4th does not', () => {
    let run = { unanswered: 0, paused: false }
    for (let i = 0; i < 4; i++) run = noteDelivered(run)
    expect(run.paused).toBe(false)
    run = noteDelivered(run)
    expect(run.paused).toBe(true)
    expect(noteDelivered(run).paused).toBe(true)
  })
  it('AC-4.6 writing to Alma or opening an initiative resumes it with a zero count', () => {
    expect(noteEngaged({ unanswered: 7, paused: true })).toEqual({ unanswered: 0, paused: false })
  })
  it('AC-4.6 a paused channel gets nothing; others still do; all paused drops with reason paused', () => {
    const v = decideDelivery(input({ pausedChannels: new Set(['telegram']) }))
    expect(v.outcome === 'deliver' && v.channels.telegram).toEqual({ skip: 'paused' })
    expect(decideDelivery(input({ pausedChannels: new Set(['desktop', 'telegram', 'phone']) }))).toEqual({ outcome: 'drop', reason: 'paused' })
  })
})

describe('unattended approvals (035 group 5)', () => {
  const t0 = at(10).getTime()
  const H = 3_600_000
  it('AC-5.2 expires exactly at 24 h, not a millisecond before', () => {
    expect(approvalExpired({ requestedAt: t0, now: t0 + 24 * H - 1, unattended: true })).toBe(false)
    expect(approvalExpired({ requestedAt: t0, now: t0 + 24 * H, unattended: true })).toBe(true)
  })
  it('AC-5.3 an attended approval never expires', () => {
    expect(approvalExpired({ requestedAt: t0, now: t0 + 1000 * H, unattended: false })).toBe(false)
  })
  it('AC-5.2 a clock moved backwards expires nothing', () => {
    expect(approvalExpired({ requestedAt: t0, now: t0 - 30 * H, unattended: true })).toBe(false)
  })
})
