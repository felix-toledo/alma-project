import { describe, expect, it } from 'vitest'
import type { Card, RecommendationStoreState } from '../src/shared/recommendation/model'
import { panelView, resultLineOf, RESULT_LINE_MAX } from '../src/shared/recommendation/panel'
import { defaultRecommendationSettings } from '../src/shared/recommendation/settings'

const NOW = new Date(2026, 11, 15, 12, 0)
const on = { ...defaultRecommendationSettings(), enabled: true }
const card = (id: string, state: Card['state'], over: Partial<Card> = {}): Card => ({ id, itemKey: id, kind: 'mail', title: `title ${id}`, reason: `reason ${id}`, task: 'task', origin: 'dream', sources: [], state, createdAt: 1, ...over })
const store = (cards: Card[], over: Partial<RecommendationStoreState> = {}): RecommendationStoreState => ({ cards, history: [], spend: null, ...over })

describe('panelView', () => {
  it('AC-1.5 header shows spend and the last skip reason', () => {
    const today = '2026-12-15'
    const view = panelView(store([], { spend: { day: today, generationUsd: 0.04, doUsd: 0.75 }, lastSkip: 'cap' }), on, NOW)
    expect(view.header).toEqual({ generationUsd: 0.04, doUsd: 0.75, skip: 'cap' })
    // yesterday's spend is not today's
    expect(panelView(store([], { spend: { day: '2026-12-14', generationUsd: 1, doUsd: 1 } }), on, NOW).header).toEqual({ generationUsd: 0, doUsd: 0, skip: 'none' })
    // before 02:00 the day is still yesterday's
    expect(panelView(store([], { spend: { day: today, generationUsd: 1, doUsd: 1 } }), on, new Date(2026, 11, 16, 1, 0)).header.generationUsd).toBe(1)
    for (const skip of ['none', 'off', 'no-key', 'offline', 'read-only', 'cap', 'panel-full'] as const) expect(panelView(store([], { lastSkip: skip }), on, NOW).header.skip).toBe(skip)
  })
  it('AC-4.2 card actions by state', () => {
    const view = panelView(store([card('a', 'recommended'), card('b', 'running', { waitingApproval: true }), card('c', 'ready', { resultLine: 'done it' }), card('d', 'failed'), card('e', 'stopped'), card('f', 'capped'), card('g', 'interrupted'), card('h', 'done'), card('i', 'dismissed')]), on, NOW)
    expect(view.recommended.map((c) => [c.id, c.actions])).toEqual([['a', ['do', 'notNow', 'dismiss', 'never']]])
    const mine = Object.fromEntries(view.running.map((c) => [c.id, c]))
    expect(mine.b.actions).toEqual(['stop', 'openChat'])
    expect(mine.b.waitingApproval).toBe(true)
    expect(mine.c.actions).toEqual(['openChat', 'markDone', 'dismiss'])
    expect(mine.c.resultLine).toBe('done it')
    for (const [id, why] of [['d', 'failed'], ['e', 'stopped'], ['f', 'capped'], ['g', 'interrupted']] as const) {
      expect(mine[id].actions).toEqual(['do', 'dismiss'])
      expect(mine[id].endedReason).toBe(why)
    }
    // finished and dismissed cards are in no group
    expect(view.running.map((c) => c.id)).toEqual(['b', 'c', 'd', 'e', 'f', 'g'])
  })
  it('AC-4.3 empty and off', () => {
    expect(panelView(store([]), on, NOW)).toMatchObject({ off: false, empty: true })
    expect(panelView(store([]), defaultRecommendationSettings(), NOW)).toMatchObject({ off: true, empty: true })
    // off keeps showing the cards that exist (AC-1.6)
    const kept = panelView(store([card('a', 'recommended')]), defaultRecommendationSettings(), NOW)
    expect(kept).toMatchObject({ off: true, empty: false })
    expect(kept.recommended).toHaveLength(1)
  })
  it('AC-4.4 badge counts recommended and ready', () => {
    const cards = [card('a', 'recommended'), card('b', 'recommended'), card('c', 'ready'), card('d', 'running'), card('e', 'failed')]
    expect(panelView(store(cards), on, NOW).badge).toBe(3)
    expect(panelView(store([]), on, NOW).badge).toBe(0)
  })
  it('AC-4.5 result line is the last assistant text, cut, as text only', () => {
    expect(resultLineOf('  first\n\nsecond   line  ')).toBe('first second line')
    const cut = resultLineOf('x'.repeat(1000))
    expect(cut.length).toBe(RESULT_LINE_MAX)
    expect(cut.endsWith('…')).toBe(true)
    // markup stays literal text: the view never interprets it
    expect(resultLineOf('<img src=x onerror=alert(1)> hi')).toBe('<img src=x onerror=alert(1)> hi')
    expect(resultLineOf('a\u0000b‮c')).toBe('abc')
    expect(resultLineOf('')).toBe('')
  })
})

describe('panelView: the conversation of a card', () => {
  it('AC-4.2 a card with a conversation carries its id so Open chat can open it; one without carries none', () => {
    const view = panelView(store([card('a', 'running', { threadId: 'th1' }), card('b', 'recommended')]), on, NOW)
    expect(view.running[0].threadId).toBe('th1')
    expect(view.recommended[0]).not.toHaveProperty('threadId')
  })
})
