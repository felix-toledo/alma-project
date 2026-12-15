import { describe, expect, it } from 'vitest'
import type { Card, CardState } from '../src/shared/recommendation/model'
import { type CardEvent, pruneHistory, transition } from '../src/shared/recommendation/state'

const STATES: CardState[] = ['recommended', 'running', 'ready', 'done', 'failed', 'stopped', 'capped', 'interrupted', 'dismissed', 'expired']
const EVENTS: CardEvent[] = ['do', 'finish', 'fail', 'stop', 'cap', 'restart', 'done', 'dismiss', 'notNow', 'never', 'expire']
const free = { doRunsRunning: 0 }

// Every allowed pair; every other one is refused.
const ALLOWED: Record<string, CardState> = {
  'recommended:do': 'running',
  'failed:do': 'running',
  'stopped:do': 'running',
  'capped:do': 'running',
  'interrupted:do': 'running',
  'running:finish': 'ready',
  'running:fail': 'failed',
  'running:stop': 'stopped',
  'running:cap': 'capped',
  'running:restart': 'interrupted',
  'ready:done': 'done',
  'recommended:dismiss': 'dismissed',
  'ready:dismiss': 'dismissed',
  'failed:dismiss': 'dismissed',
  'stopped:dismiss': 'dismissed',
  'capped:dismiss': 'dismissed',
  'interrupted:dismiss': 'dismissed',
  'recommended:notNow': 'dismissed',
  'recommended:never': 'dismissed',
  'recommended:expire': 'expired'
}

describe('transition', () => {
  it('AC-6.16 every pair of state and event', () => {
    for (const state of STATES) {
      for (const event of EVENTS) {
        const expected = ALLOWED[`${state}:${event}`]
        expect(transition(state, event, free), `${state} + ${event}`).toEqual(expected ?? { refused: 'wrong-state' })
      }
    }
  })
  it('AC-6.16 a double press and a restart', () => {
    expect(transition('running', 'do', free)).toEqual({ refused: 'wrong-state' })
    expect(transition('done', 'done', free)).toEqual({ refused: 'wrong-state' })
    // a third Do is refused, and the refusal does not depend on the state's other rules
    expect(transition('recommended', 'do', { doRunsRunning: 2 })).toEqual({ refused: 'too-many' })
    expect(transition('recommended', 'do', { doRunsRunning: 1 })).toBe('running')
    expect(transition('ready', 'do', { doRunsRunning: 2 })).toEqual({ refused: 'wrong-state' })
  })
})

describe('endings and history', () => {
  const card = (id: string, decidedAt: number | undefined): Card => ({ id, itemKey: id, kind: 'other', title: 't', reason: 'r', task: 'k', origin: 'dream', sources: [], state: 'done', createdAt: 0, ...(decidedAt !== undefined ? { decidedAt } : {}) })
  const NOW = 200 * 86_400_000
  it('AC-4.6 endings without a result say why', () => {
    for (const [event, state] of [['fail', 'failed'], ['stop', 'stopped'], ['cap', 'capped'], ['restart', 'interrupted']] as const) {
      expect(transition('running', event, free)).toBe(state)
      // offers Do again and Dismiss
      expect(transition(state, 'do', free)).toBe('running')
      expect(transition(state, 'dismiss', free)).toBe('dismissed')
    }
    // a run never stays in running: every event that applies to it moves it
    for (const event of EVENTS) {
      const next = transition('running', event, free)
      if (typeof next === 'string') expect(next).not.toBe('running')
    }
  })
  it('AC-6.6 Stop moves a running card to stopped and AC-6.9 a restart to interrupted', () => {
    expect(transition('running', 'stop', free)).toBe('stopped')
    expect(transition('running', 'restart', free)).toBe('interrupted')
    expect(transition('ready', 'restart', free)).toEqual({ refused: 'wrong-state' })
  })
  it('AC-4.7 Mark as done leaves the panel and the history keeps 90 days', () => {
    expect(transition('ready', 'done', free)).toBe('done')
    const kept = card('kept', NOW - 90 * 86_400_000)
    const old = card('old', NOW - 91 * 86_400_000)
    expect(pruneHistory([kept, old, card('undated', undefined)], NOW).map((c) => c.id)).toEqual(['kept', 'undated'])
    // a clock moved back keeps everything
    expect(pruneHistory([card('future', NOW + 1000)], NOW)).toHaveLength(1)
  })
})
