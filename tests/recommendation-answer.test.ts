import { describe, expect, it } from 'vitest'
import { reenable } from '../src/shared/initiative/feedback'
import type { Card } from '../src/shared/recommendation/model'
import { applyRecommendationAnswer, answerCard, removeKindCards } from '../src/shared/recommendation/answer'

const NOW = 1_800_000_000_000
const key = 'recommendation:mail'
const card = (over: Partial<Card> = {}): Card => ({ id: 'c', itemKey: 'k', kind: 'mail', title: 't', reason: 'r', task: 'k', origin: 'dream', sources: [], state: 'recommended', createdAt: NOW, ...over })

describe('applyRecommendationAnswer', () => {
  it('AC-5.1 dismiss', () => {
    const prev = { [key]: { notNowStreak: 1, silenced: false } }
    const out = applyRecommendationAnswer(prev, 'mail', 'dismiss', NOW)
    expect(out.feedback).toEqual(prev)
    expect(out.dismissUntil).toBe(NOW + 10 * 86_400_000)
    expect(out.removeKind).toBeUndefined()
  })
  it('AC-5.2 not now', () => {
    const one = applyRecommendationAnswer({}, 'mail', 'notNow', NOW)
    expect(one.feedback[key]).toEqual({ notNowStreak: 1, silenced: false })
    const two = applyRecommendationAnswer(one.feedback, 'mail', 'notNow', NOW)
    expect(two.feedback[key]).toEqual({ notNowStreak: 2, silenced: true })
  })
  it('AC-5.3 never this kind', () => {
    const out = applyRecommendationAnswer({}, 'mail', 'never', NOW)
    expect(out.feedback[key].silenced).toBe(true)
    expect(out.removeKind).toBe('mail')
    expect(Object.keys(out.feedback)).toEqual([key])
    expect(reenable(out.feedback[key])).toEqual({ notNowStreak: 0, silenced: false })
    const cards = [card({ id: 'a' }), card({ id: 'b', kind: 'notes' }), card({ id: 'c', state: 'running' }), card({ id: 'd', state: 'ready' })]
    const removed = removeKindCards(cards, 'mail', NOW)
    expect(removed.keep.map((c) => c.id)).toEqual(['b', 'c', 'd'])
    expect(removed.removed).toEqual([{ ...card({ id: 'a' }), state: 'dismissed', answeredAs: 'never', decidedAt: NOW }])
  })
  it('AC-5.4 Do is useful', () => {
    const prev = { [key]: { notNowStreak: 1, silenced: false } }
    expect(applyRecommendationAnswer(prev, 'mail', 'do', NOW).feedback[key]).toEqual({ notNowStreak: 0, silenced: false })
    // it never lifts a silence
    expect(applyRecommendationAnswer({ [key]: { notNowStreak: 2, silenced: true } }, 'mail', 'do', NOW).feedback[key].silenced).toBe(true)
  })
})

describe('answerCard', () => {
  it('AC-5.5 the stop-on-silence rule does not apply', () => {
    // five answers in a row of "not now" on five kinds' worth of cards never pauses anything: no channel state exists here
    let feedback = {}
    for (let i = 0; i < 6; i++) {
      const out = answerCard(card({ id: `c${i}`, kind: 'notes' }), 'dismiss', feedback, NOW, 0)
      if ('refused' in out) throw new Error('refused')
      feedback = out.feedback
    }
    expect(feedback).toEqual({})
  })
  it('AC-5.6 the effect of an answer is one pure function', () => {
    const notNow = answerCard(card(), 'notNow', {}, NOW, 0)
    expect(notNow).toEqual({ card: { ...card(), state: 'dismissed', answeredAs: 'notNow', decidedAt: NOW }, feedback: { [key]: { notNowStreak: 1, silenced: false } } })
    const never = answerCard(card(), 'never', {}, NOW, 0)
    expect(never).toMatchObject({ card: { state: 'dismissed', answeredAs: 'never' }, removeKind: 'mail' })
    const dismiss = answerCard(card({ state: 'ready' }), 'dismiss', {}, NOW, 0)
    expect(dismiss).toMatchObject({ card: { state: 'dismissed', answeredAs: 'dismiss', decidedAt: NOW }, feedback: {} })
    const doIt = answerCard(card(), 'do', { [key]: { notNowStreak: 1, silenced: false } }, NOW, 0)
    expect(doIt).toMatchObject({ card: { state: 'running' }, feedback: { [key]: { notNowStreak: 0 } } })
    // a repeated tap on an answered card does nothing
    expect(answerCard(dismiss && 'card' in dismiss ? dismiss.card : card(), 'dismiss', {}, NOW, 0)).toEqual({ refused: 'wrong-state' })
    expect(answerCard(card({ state: 'running' }), 'do', {}, NOW, 0)).toEqual({ refused: 'wrong-state' })
    expect(answerCard(card({ state: 'ready' }), 'notNow', {}, NOW, 0)).toEqual({ refused: 'wrong-state' })
    // a third Do is refused and the feedback is not touched
    expect(answerCard(card(), 'do', {}, NOW, 2)).toEqual({ refused: 'too-many' })
    // a clock edge: 02:00 does not matter here, only the stamp is taken from `now`
    expect(answerCard(card(), 'notNow', {}, 0, 0)).toMatchObject({ card: { decidedAt: 0 } })
  })
})
