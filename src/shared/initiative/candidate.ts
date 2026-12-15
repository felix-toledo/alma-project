// A candidate initiative and its de-duplication key (spec 035 AC-2.3, AC-3.5).
import * as z from 'zod/v4'
import { DAY_START_HOUR, dayKey } from '../presence'
import { INITIATIVE_SOURCES } from './settings'

export { dayKey }

/** The model's fixed list (plan §12 O-11, proposed). */
export const HEARTBEAT_CATEGORIES: readonly string[] = ['reminder', 'routine', 'approval', 'company', 'notes', 'conversation', 'other']
/** One category per event source, added by code (Q7; plan §12 O-11, proposed). */
export const EVENT_CATEGORIES: readonly string[] = ['routine-finished', 'approval-pending', 'house-notice', 'mail', 'followup', 'contact-request', 'contact-inbox', 'contact-flood']
/** The fixed list of levels, from lowest; the threshold is `urgent` (plan §12 O-11, proposed). */
export const NOTABLE_LEVELS: readonly string[] = ['notable', 'urgent']
/** The lowest level that is sent as a notable message; below it an item is an ordinary candidate (AC-9.2, plan §12 O-11, proposed). */
export const NOTABLE_THRESHOLD = 'urgent'

/** What a model's words may be before they are shown as Alma's own (they come from text the person did not write). */
export const CANDIDATE_TEXT_MAX = 600
export const CANDIDATE_WHY_MAX = 200

// `contact` (spec 043): what the contacts source tells; it spends the day's allowance pool like a notable message and not the per-channel budget.
export const CANDIDATE_KINDS = ['initiative', 'notable', 'followup-result', 'approval-expired', 'contact', 'recommendation'] as const
export type CandidateKind = (typeof CANDIDATE_KINDS)[number]

const text = z.string().min(1)

export const CandidateSchema = z.strictObject({
  id: text,
  source: z.enum([...INITIATIVE_SOURCES, 'dream', 'followup', 'recommendation']),
  kind: z.enum(CANDIDATE_KINDS),
  itemKey: text,
  category: z.string().refine((c) => HEARTBEAT_CATEGORIES.includes(c) || EVENT_CATEGORIES.includes(c)),
  text,
  /** Fills `initiative.why`. */
  why: text,
  urgent: z.boolean().optional(),
  notable: z.strictObject({ level: z.string().refine((l) => NOTABLE_LEVELS.includes(l)), reason: text }).optional(),
  /** Routines and the house already notify the desktop themselves (plan §12 O-9). */
  desktopAlreadyNotified: z.boolean().optional(),
  /** A follow-up result: the conversation it came from (plan §10 G10). */
  threadId: z.string().optional(),
  /** Spec 043: the WhatsApp number an item belongs to (`whatsapp:company:<id>`); absent means the personal one. */
  space: z.string().optional(),
  /** A follow-up result: the person asked for the follow-up, so there is nothing to silence (plan §12 O-8). */
  asked: z.boolean().optional(),
  createdAt: z.number(),
  /** A deferred or folded candidate past this is dropped. */
  expiresAt: z.number().optional()
})
export type Candidate = z.infer<typeof CandidateSchema>

/** The next day start (02:00 local), when the day changes. */
export const dayEdge = (now: Date): number => new Date(now.getFullYear(), now.getMonth(), now.getDate() + (now.getHours() < DAY_START_HOUR ? 0 : 1), DAY_START_HOUR).getTime()

/** Source + item key + day (AC-3.5); the day starts at 02:00. */
export function dedupeKey(source: string, itemKey: string, now: Date): string {
  return `${source}|${itemKey}|${dayKey(now)}`
}

/** Whether the sent log already holds this item for the day: delivered, folded or answered, whatever the answer. */
export function isDuplicate(sent: readonly { source: string; itemKey: string; day: string }[], source: string, itemKey: string, now: Date): boolean {
  const day = dayKey(now)
  return sent.some((entry) => entry.source === source && entry.itemKey === itemKey && entry.day === day)
}
