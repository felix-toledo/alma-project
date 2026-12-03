// The follow-up tool's input and the words that describe a follow-up to the person (spec 035 AC-8.2, AC-8.9). Pure; both languages come from the dictionaries.
import * as z from 'zod/v4'
import { formatDateTime, formatUsd } from '../i18n/format'
import type { Language } from '../i18n/language'
import { translate } from '../i18n/messages'
import { FOLLOWUP_KINDS, type FollowupKind, type FollowupRecord } from './model'

export const FollowupToolInput = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('create'),
    kind: z.enum(FOLLOWUP_KINDS).describe('mail-reply: wait for an answer to a mail you sent. web-lookup: look something up again later (a product, a ticket)'),
    request: z.string().min(1).describe("The person's own words that asked for it, or the nearest thing they said"),
    done_when: z.string().min(1).describe('What counts as done, in one sentence'),
    to: z.string().optional().describe('mail-reply: the address you sent the mail to'),
    account: z.string().optional().describe('mail-reply: the account (label or address) the mail was sent from; empty = the default account'),
    query: z.string().optional().describe('web-lookup: what to search for'),
    every_minutes: z.number().optional().describe('How often to check. A reply: 5 at the fastest. A web look-up: 60 at the fastest, or later (a day is 1440)'),
    life_hours: z.number().optional().describe('How long to keep checking. 24 when you give none; 168 at most'),
    urgent: z.boolean().optional().describe('The person asked to be told even at night'),
    asked: z.boolean().describe('true only when the person explicitly asked to be told or to have it watched; false when you decided it on your own')
  }),
  z.strictObject({ action: z.literal('list') }),
  z.strictObject({ action: z.literal('cancel'), id: z.string().min(1) })
])
export type FollowupToolInput = z.infer<typeof FollowupToolInput>
export type FollowupCreateInput = Extract<FollowupToolInput, { action: 'create' }>

/** What the settings list and the live event carry. */
export interface FollowupView {
  id: string
  kind: FollowupKind
  /** The address a reply is awaited from, or the search words. */
  target: string
  /** What it checks, in the app language. */
  what: string
  everyMinutes: number
  endsAt: number
  lastCheckAt?: number
  spentUsd: number
}

export type CreateResult =
  | { created: true; view: FollowupView; clamped: ('interval' | 'life')[] }
  | { created: false; reason: 'limit-active' | 'bad-kind' | 'over-allowance' | 'bad-target' | 'off' | 'read-only' }

/** What `follow_up` needs from the coordinator (injected, so a test fakes it). */
export interface FollowupHost {
  create(input: FollowupCreateInput, at: { threadId: string; channel?: string }): CreateResult
  list(): FollowupView[]
  cancel(id: string): boolean
}

/** What a follow-up checks, in the words of a language. */
export function whatOf(kind: FollowupKind, target: string, language: Language): string {
  return kind === 'mail-reply' ? translate(language, 'followup.what.mail', { to: target }) : translate(language, 'followup.what.web', { query: target })
}

export const targetOf = (record: Pick<FollowupRecord, 'target'>): string => ('to' in record.target ? record.target.to : record.target.query)

export const followupWhat = (record: Pick<FollowupRecord, 'kind' | 'target'>, language: Language): string => whatOf(record.kind, targetOf(record), language)

/** "every 5 minutes", "every hour", "every 2 days": the largest whole unit. */
export function everyText(minutes: number, language: Language): string {
  if (minutes % 1440 === 0) return translate(language, 'followup.every.days', { count: minutes / 1440 })
  if (minutes % 60 === 0) return translate(language, 'followup.every.hours', { count: minutes / 60 })
  return translate(language, 'followup.every.minutes', { count: minutes })
}

export function viewOf(record: FollowupRecord, language: Language): FollowupView {
  return { id: record.id, kind: record.kind, target: targetOf(record), what: followupWhat(record, language), everyMinutes: record.everyMinutes, endsAt: record.endsAt, ...(record.lastCheckAt !== undefined ? { lastCheckAt: record.lastCheckAt } : {}), spentUsd: record.spentUsd }
}

/** The line of AC-8.2: what it will check, how often and until when. */
export function createdText(view: FollowupView, language: Language): string {
  return translate(language, 'followup.created', { what: view.what, every: everyText(view.everyMinutes, language), until: formatDateTime(language, view.endsAt, 'short') })
}

/** One line of the settings list (AC-8.9): what, how often, until when, last check and cost so far, in the app language. */
export function followupRow(view: FollowupView, language: Language): { what: string; cadence: string; until: string; last: string; cost: string } {
  return {
    what: whatOf(view.kind, view.target, language),
    cadence: everyText(view.everyMinutes, language),
    until: translate(language, 'followup.settings.until', { time: formatDateTime(language, view.endsAt, 'short') }),
    last: view.lastCheckAt === undefined ? translate(language, 'followup.settings.never') : translate(language, 'followup.settings.last', { time: formatDateTime(language, view.lastCheckAt, 'short') }),
    cost: translate(language, 'followup.settings.cost', { cost: formatUsd(language, view.spentUsd) })
  }
}
