// What the person's answers do to a card and to the kind's feedback (spec 057 group 5). Reuses the machinery of 035.
import { applyAnswer, type CategoryRecord } from '../initiative/feedback'
import type { Card, RecommendationKind } from './model'
import { DISMISS_DAYS } from './settings'
import { transition } from './state'

export type RecommendationAnswer = 'do' | 'dismiss' | 'notNow' | 'never'
/** 035's per-category records; a kind lives there as `recommendation:<kind>` so it cannot collide with an initiative category (AC-5.3). */
export type FeedbackState = Record<string, CategoryRecord>

const FRESH: CategoryRecord = { notNowStreak: 0, silenced: false }
export const silenceKey = (kind: RecommendationKind): string => `recommendation:${kind}`

export function applyRecommendationAnswer(
  prev: FeedbackState,
  kind: RecommendationKind,
  answer: RecommendationAnswer,
  now: number
): { feedback: FeedbackState; removeKind?: RecommendationKind; dismissUntil?: number } {
  // Dismiss touches no streak and no silence (AC-5.1); it only blocks the item for a while.
  if (answer === 'dismiss') return { feedback: prev, dismissUntil: now + DISMISS_DAYS * 86_400_000 }
  const mapped = answer === 'do' ? 'useful' : answer
  const id = silenceKey(kind)
  const feedback = { ...prev, [id]: applyAnswer(prev[id] ?? FRESH, mapped) }
  return answer === 'never' ? { feedback, removeKind: kind } : { feedback }
}

/** AC-5.3: the cards of the kind still waiting go; running and ready ones are untouched. */
export function removeKindCards(cards: readonly Card[], kind: RecommendationKind, now: number): { keep: Card[]; removed: Card[] } {
  const keep: Card[] = []
  const removed: Card[] = []
  for (const card of cards) {
    if (card.kind === kind && card.state === 'recommended') removed.push({ ...card, state: 'dismissed', answeredAs: 'never', decidedAt: now })
    else keep.push(card)
  }
  return { keep, removed }
}

/** An answer on one card: the next card, the feedback and, for "never", the kind to clear. A repeated tap is refused and changes nothing. */
export function answerCard(
  card: Card,
  answer: RecommendationAnswer,
  feedback: FeedbackState,
  now: number,
  doRunsRunning: number
): { card: Card; feedback: FeedbackState; removeKind?: RecommendationKind } | { refused: 'wrong-state' | 'too-many' } {
  const next = transition(card.state, answer === 'do' ? 'do' : answer, { doRunsRunning })
  if (typeof next === 'object') return next
  const effect = applyRecommendationAnswer(feedback, card.kind, answer, now)
  const moved: Card = answer === 'do' ? { ...card, state: next } : { ...card, state: next, answeredAs: answer, decidedAt: now }
  return { card: moved, feedback: effect.feedback, ...(effect.removeKind ? { removeKind: effect.removeKind } : {}) }
}
