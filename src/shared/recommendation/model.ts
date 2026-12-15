// The card, its states and the store's shape (spec 057). Types only; the rules live next to them.
export const RECOMMENDATION_KINDS = ['mail', 'notes', 'conversation', 'routine', 'research', 'other'] as const
export type RecommendationKind = (typeof RECOMMENDATION_KINDS)[number]

export type CardState = 'recommended' | 'running' | 'ready' | 'done' | 'failed' | 'stopped' | 'capped' | 'interrupted' | 'dismissed' | 'expired'
export type RecommendationOrigin = 'heartbeat' | 'dream'
export type SkipReason = 'none' | 'off' | 'no-key' | 'offline' | 'read-only' | 'cap' | 'panel-full'

export interface Card {
  id: string
  itemKey: string
  kind: RecommendationKind
  title: string
  reason: string
  task: string
  origin: RecommendationOrigin
  sources: RecommendationKind[]
  /** What the pass drew on, as data: sent to the run after the task, never shown as an instruction (AC-6.2). Absent on a card made before it existed. */
  evidence?: string
  state: CardState
  createdAt: number
  threadId?: string
  resultLine?: string
  waitingApproval?: boolean
  decidedAt?: number
  /** How a card left the panel when it was answered with a no: the windows of AC-3.3 differ. */
  answeredAs?: 'dismiss' | 'notNow' | 'never'
}

export interface RecommendationStoreState {
  cards: Card[]
  history: Card[]
  spend: { day: string; generationUsd: number; doUsd: number } | null
  lastSkip?: SkipReason
}
