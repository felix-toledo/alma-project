// What the Tareas recomendadas panel shows (spec 057 group 4): one pure view of the store, so the JSX holds no rule.
import { dayKey } from '../initiative/candidate'
import type { Card, CardState, RecommendationKind, RecommendationStoreState, SkipReason } from './model'
import type { RecommendationSettings } from './settings'

export type CardAction = 'do' | 'notNow' | 'dismiss' | 'never' | 'stop' | 'openChat' | 'markDone'
export type EndedReason = 'failed' | 'stopped' | 'capped' | 'interrupted'

export interface CardView {
  id: string
  kind: RecommendationKind
  state: CardState
  title: string
  reason: string
  /** What the Do run will be asked, exactly: what the person reads is what runs (AC-6.2). */
  task: string
  actions: CardAction[]
  waitingApproval?: boolean
  resultLine?: string
  endedReason?: EndedReason
  /** The conversation the Do made, so Open chat can open it. */
  threadId?: string
}

export interface PanelView {
  /** Cards waiting for an answer. */
  recommended: CardView[]
  /** The person's own list: running, ready, and the ones that ended without a result. */
  running: CardView[]
  badge: number
  header: { generationUsd: number; doUsd: number; skip: SkipReason }
  /** The master switch is off: the panel says so and offers it (AC-1.1); existing cards still show (AC-1.6). */
  off: boolean
  empty: boolean
}

export const RESULT_LINE_MAX = 280

/** AC-4.5: the last assistant text as one short line of plain text; the view renders it as text, never as markup. */
export function resultLineOf(text: string): string {
  const line = text.replace(/\s+/g, ' ').replace(/[\p{Cc}\p{Cf}]/gu, '').trim()
  if (line.length <= RESULT_LINE_MAX) return line
  // Never cut between the two halves of an emoji.
  const end = /[\uD800-\uDBFF]/.test(line[RESULT_LINE_MAX - 2]) ? RESULT_LINE_MAX - 2 : RESULT_LINE_MAX - 1
  return `${line.slice(0, end)}…`
}

function viewOf(card: Card): CardView | null {
  const base = { id: card.id, kind: card.kind, state: card.state, title: card.title, reason: card.reason, task: card.task, ...(card.threadId ? { threadId: card.threadId } : {}) }
  switch (card.state) {
    case 'recommended':
      return { ...base, actions: ['do', 'notNow', 'dismiss', 'never'] }
    case 'running':
      return { ...base, actions: ['stop', 'openChat'], ...(card.waitingApproval ? { waitingApproval: true } : {}) }
    case 'ready':
      return { ...base, actions: ['openChat', 'markDone', 'dismiss'], ...(card.resultLine ? { resultLine: card.resultLine } : {}) }
    case 'failed':
    case 'stopped':
    case 'capped':
    case 'interrupted':
      return { ...base, actions: ['do', 'dismiss'], endedReason: card.state, ...(card.resultLine ? { resultLine: card.resultLine } : {}) }
    default:
      return null
  }
}

export function panelView(state: RecommendationStoreState, settings: RecommendationSettings, now: Date): PanelView {
  const views = state.cards.flatMap((card) => {
    const view = viewOf(card)
    return view ? [view] : []
  })
  const recommended = views.filter((view) => view.state === 'recommended')
  const running = views.filter((view) => view.state !== 'recommended')
  const today = state.spend?.day === dayKey(now) ? state.spend : null
  return {
    recommended,
    running,
    badge: views.filter((view) => view.state === 'recommended' || view.state === 'ready').length,
    header: { generationUsd: today?.generationUsd ?? 0, doUsd: today?.doUsd ?? 0, skip: state.lastSkip ?? 'none' },
    off: !settings.enabled,
    empty: views.length === 0
  }
}

