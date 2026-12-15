import { describe, expect, it } from 'vitest'
import { isPassDue, type DueFacts } from '../src/shared/recommendation/due'
import { defaultRecommendationSettings } from '../src/shared/recommendation/settings'

const facts = (over: Partial<DueFacts> = {}): DueFacts => ({
  settings: { ...defaultRecommendationSettings(), enabled: true },
  origin: 'heartbeat',
  upstream: 'ran',
  cardsRecommended: 0,
  spentToday: 0,
  capUsd: 0.1,
  estimateUsd: 0.01,
  approvalMode: 'needs-approval',
  hasKey: true,
  online: true,
  initiativesOn: true,
  heartbeatSourceOn: true,
  dreamOn: true,
  ...over
})

describe('isPassDue basics', () => {
  it('AC-1.1 off by default: no pass, no read, no card', () => {
    expect(isPassDue(facts({ settings: defaultRecommendationSettings() }))).toEqual({ due: false, reason: 'off' })
    expect(isPassDue(facts({ settings: { ...defaultRecommendationSettings(), enabled: true, origins: { heartbeat: false, dream: true } } }))).toEqual({ due: false, reason: 'off' })
    expect(isPassDue(facts({ initiativesOn: false }))).toEqual({ due: false, reason: 'off' })
  })
  it('AC-2.8 offline or read-only: no pass, nothing spent', () => {
    expect(isPassDue(facts({ online: false }))).toEqual({ due: false, reason: 'offline' })
    expect(isPassDue(facts({ approvalMode: 'blocked' }))).toEqual({ due: false, reason: 'read-only' })
    expect(isPassDue(facts({ hasKey: false }))).toEqual({ due: false, reason: 'no-key' })
  })
  it('AC-2.9 is a pass due', () => {
    expect(isPassDue(facts())).toEqual({ due: true })
    // off wins over every other reason: nothing is said about a feature that is off
    expect(isPassDue(facts({ settings: defaultRecommendationSettings(), online: false, hasKey: false }))).toEqual({ due: false, reason: 'off' })
  })
})

describe('isPassDue chain, panel and cap', () => {
  it('AC-2.1 a pass after a heartbeat pass', () => {
    expect(isPassDue(facts({ upstream: 'ran' }))).toEqual({ due: true })
    expect(isPassDue(facts({ upstream: 'blocked' }))).toEqual({ due: false, reason: 'none' })
    expect(isPassDue(facts({ upstream: 'skipped' }))).toEqual({ due: false, reason: 'none' })
  })
  it('AC-2.2 a pass after a completed dream', () => {
    expect(isPassDue(facts({ origin: 'dream', upstream: 'ran' }))).toEqual({ due: true })
    expect(isPassDue(facts({ origin: 'dream', upstream: 'skipped' }))).toEqual({ due: false, reason: 'none' })
    expect(isPassDue(facts({ origin: 'dream', upstream: 'ran', approvalMode: 'blocked' }))).toEqual({ due: false, reason: 'read-only' })
    expect(isPassDue(facts({ origin: 'dream', dreamOn: false }))).toEqual({ due: false, reason: 'off' })
    // the dream's night cap holds too; landing exactly on it is allowed
    expect(isPassDue(facts({ origin: 'dream', nightSpent: 0.2, nightCapUsd: 0.25, estimateUsd: 0.05 }))).toEqual({ due: true })
    expect(isPassDue(facts({ origin: 'dream', nightSpent: 0.2, nightCapUsd: 0.25, estimateUsd: 0.06 }))).toEqual({ due: false, reason: 'cap' })
  })
  it('AC-2.7 panel full', () => {
    expect(isPassDue(facts({ cardsRecommended: 4 }))).toEqual({ due: true })
    expect(isPassDue(facts({ cardsRecommended: 5 }))).toEqual({ due: false, reason: 'panel-full' })
  })
  it('AC-2.6 the estimate is checked against the shared day cap', () => {
    expect(isPassDue(facts({ spentToday: 0.09, estimateUsd: 0.01 }))).toEqual({ due: true })
    expect(isPassDue(facts({ spentToday: 0.09, estimateUsd: 0.02 }))).toEqual({ due: false, reason: 'cap' })
  })
})
