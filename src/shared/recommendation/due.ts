// Is a recommendation pass due (spec 057 AC-2.9)? One pure decision with the reason it says no.
import { generationCallWouldCross } from './cost'
import type { ApprovalMode } from '../types'
import type { RecommendationOrigin, SkipReason } from './model'
import { canRun, MAX_CARDS_RECOMMENDED, type RecommendationSettings } from './settings'

export interface DueFacts {
  settings: RecommendationSettings
  origin: RecommendationOrigin
  /** What the engine this pass follows just did: a pass follows only a pass or a dream that ran. */
  upstream: 'ran' | 'blocked' | 'skipped'
  cardsRecommended: number
  spentToday: number
  capUsd: number
  /** After a dream the night's cap holds too (AC-2.6). */
  nightSpent?: number
  nightCapUsd?: number
  estimateUsd: number
  approvalMode: ApprovalMode
  hasKey: boolean
  online: boolean
  initiativesOn: boolean
  heartbeatSourceOn: boolean
  dreamOn: boolean
}

export function isPassDue(f: DueFacts): { due: true } | { due: false; reason: SkipReason } {
  if (!canRun(f.settings, f.origin, { initiativesOn: f.initiativesOn, heartbeatSourceOn: f.heartbeatSourceOn, dreamOn: f.dreamOn })) return { due: false, reason: 'off' }
  if (f.approvalMode === 'blocked') return { due: false, reason: 'read-only' }
  if (!f.hasKey) return { due: false, reason: 'no-key' }
  if (!f.online) return { due: false, reason: 'offline' }
  // Nothing to say about an upstream that did not run: the pass simply does not exist.
  if (f.upstream !== 'ran') return { due: false, reason: 'none' }
  if (f.cardsRecommended >= MAX_CARDS_RECOMMENDED) return { due: false, reason: 'panel-full' }
  const night = f.nightCapUsd !== undefined ? { spent: f.nightSpent ?? 0, cap: f.nightCapUsd } : undefined
  if (generationCallWouldCross({ spentToday: f.spentToday, capUsd: f.capUsd, next: f.estimateUsd, night })) return { due: false, reason: 'cap' }
  return { due: true }
}
