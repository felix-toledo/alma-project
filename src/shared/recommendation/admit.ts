// What enters the panel (spec 057 group 3): one pure decision per recommendation, with the reason it says no.
import { dayKey } from '../initiative/candidate'
import { neutral } from '../initiative/frame'
import { dropScheduled, type ScheduledItem } from '../initiative/scheduled'
import type { Card, RecommendationOrigin } from './model'
import { RecommendationDraftSchema } from './schema'
import { DISMISS_DAYS, EXPIRY_DAYS, MAX_CARDS_RECOMMENDED } from './settings'

export type DropReason = 'silenced' | 'duplicate' | 'dismissed' | 'not-now-today' | 'scheduled' | 'full' | 'invalid'

export interface AdmitContext {
  /** Cards still on the person's side: any state but done, dismissed or expired. */
  live: readonly Card[]
  history: readonly Card[]
  /** `recommendation:<kind>` entries of the feedback store (AC-5.3). */
  silenced: ReadonlySet<string>
  scheduled: readonly ScheduledItem[]
  origin: RecommendationOrigin
  now: number
  id: string
}

const DAY_MS = 86_400_000

// Card words come from a model that read untrusted text: one clean line, no control or bidi characters, no closing tag for the data frame.
const oneLine = (text: string): string => neutral(text.replace(/\s+/g, ' ').replace(/[\p{Cc}\p{Cf}]/gu, '').trim())
const block = (text: string): string => neutral(text.replace(/\r\n?/g, '\n').replace(/\t/g, ' ').replace(/(?!\n)[\p{Cc}\p{Cf}]/gu, '').trim())

export function admit(input: unknown, ctx: AdmitContext): { admit: Card } | { drop: DropReason } {
  const parsed = RecommendationDraftSchema.safeParse(input)
  if (!parsed.success) return { drop: 'invalid' }
  const evidence = parsed.data.evidence === undefined ? '' : block(parsed.data.evidence)
  const draft = { ...parsed.data, title: oneLine(parsed.data.title), reason: oneLine(parsed.data.reason), task: block(parsed.data.task) }
  if (!draft.title || !draft.reason || !draft.task) return { drop: 'invalid' }
  // Manual rules beat the model (AC-3.2).
  if (ctx.silenced.has(`recommendation:${draft.kind}`)) return { drop: 'silenced' }
  const same = (card: Card): boolean => card.itemKey === draft.itemKey && card.kind === draft.kind
  if (ctx.live.some(same)) return { drop: 'duplicate' }
  const now = new Date(ctx.now)
  for (const card of ctx.history.filter(same)) {
    if (card.decidedAt === undefined) continue
    // A clock moved back gives a negative age: still inside the window.
    if (card.answeredAs === 'dismiss' && ctx.now - card.decidedAt < DISMISS_DAYS * DAY_MS) return { drop: 'dismissed' }
    if (card.answeredAs === 'notNow' && dayKey(new Date(card.decidedAt)) === dayKey(now)) return { drop: 'not-now-today' }
  }
  // Reuses the scheduled-item rules of 035 (AC-3.4): the kind stands for the candidate's category.
  if (dropScheduled([{ itemKey: draft.itemKey, category: draft.kind, text: `${draft.title} ${draft.task}` }], ctx.scheduled, now).length === 0) return { drop: 'scheduled' }
  if (ctx.live.filter((card) => card.state === 'recommended').length >= MAX_CARDS_RECOMMENDED) return { drop: 'full' }
  return {
    admit: { id: ctx.id, itemKey: draft.itemKey, kind: draft.kind, title: draft.title, reason: draft.reason, task: draft.task, origin: ctx.origin, sources: draft.sources, ...(evidence ? { evidence } : {}), state: 'recommended', createdAt: ctx.now }
  }
}

/** AC-2.7: drafts are admitted in the order returned; what does not fit is dropped, never queued. */
export function admitAll(drafts: readonly unknown[], ctx: Omit<AdmitContext, 'id'> & { id?: string }, newId: (index: number) => string): { admitted: Card[]; dropped: DropReason[] } {
  const admitted: Card[] = []
  const dropped: DropReason[] = []
  drafts.forEach((draft, index) => {
    const verdict = admit(draft, { ...ctx, live: [...ctx.live, ...admitted], id: newId(index) })
    if ('admit' in verdict) admitted.push(verdict.admit)
    else dropped.push(verdict.drop)
  })
  return { admitted, dropped }
}

/** AC-3.6: only an unanswered `recommended` card expires; running and ready never do. Nothing is pushed. */
export function expire(cards: readonly Card[], now: number): { keep: Card[]; expired: Card[] } {
  const keep: Card[] = []
  const expired: Card[] = []
  for (const card of cards) {
    if (card.state === 'recommended' && now - card.createdAt > EXPIRY_DAYS * DAY_MS) expired.push({ ...card, state: 'expired', decidedAt: now })
    else keep.push(card)
  }
  return { keep, expired }
}

/** AC-3.8: the sent log's line for an admitted card. It is no push (no channel) and holds none of the card's words. */
export function sentEntryOf(card: Card, now: number) {
  return { id: card.id, source: 'recommendation' as const, itemKey: card.itemKey, category: card.kind, kind: 'recommendation' as const, day: dayKey(new Date(now)), at: now, channels: [] as never[] }
}
