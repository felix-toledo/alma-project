// The life of a card (spec 057 AC-6.16): one pure table of the allowed moves; every other pair is refused.
import type { Card, CardState } from './model'
import { HISTORY_DAYS, MAX_DO_RUNS } from './settings'

export type CardEvent = 'do' | 'finish' | 'fail' | 'stop' | 'cap' | 'restart' | 'done' | 'dismiss' | 'notNow' | 'never' | 'expire'

const ENDED_WITHOUT_RESULT: readonly CardState[] = ['failed', 'stopped', 'capped', 'interrupted']

const MOVES: Record<CardEvent, Partial<Record<CardState, CardState>>> = {
  do: { recommended: 'running', failed: 'running', stopped: 'running', capped: 'running', interrupted: 'running' },
  finish: { running: 'ready' },
  fail: { running: 'failed' },
  stop: { running: 'stopped' },
  cap: { running: 'capped' },
  restart: { running: 'interrupted' },
  done: { ready: 'done' },
  // Dismiss is offered on a card that is waiting or finished, never on one that is running (Stop is).
  dismiss: Object.fromEntries(['recommended', 'ready', ...ENDED_WITHOUT_RESULT].map((state) => [state, 'dismissed'])),
  notNow: { recommended: 'dismissed' },
  never: { recommended: 'dismissed' },
  expire: { recommended: 'expired' }
}

export function transition(state: CardState, event: CardEvent, ctx: { doRunsRunning: number }): CardState | { refused: 'wrong-state' | 'too-many' } {
  const next = MOVES[event][state]
  if (next === undefined) return { refused: 'wrong-state' }
  if (event === 'do' && ctx.doRunsRunning >= MAX_DO_RUNS) return { refused: 'too-many' }
  return next
}

/** BR-22: done, dismissed and expired cards are kept 90 days; a card without a date is kept (nothing to measure). */
export function pruneHistory(history: readonly Card[], now: number): Card[] {
  return history.filter((card) => card.decidedAt === undefined || now - card.decidedAt <= HISTORY_DAYS * 86_400_000)
}
