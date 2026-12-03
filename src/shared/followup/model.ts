// A follow-up as stored (spec 035 AC-8.2, §3.9): validated on read, the person's words cut at 500 characters.
import * as z from 'zod/v4'
import { defaultInitiativeSettings, type FollowupLimits } from '../initiative/settings'

export type { FollowupLimits }

/** Q19: the limits as decided; the person may edit them in the settings. */
export const FOLLOWUP_DEFAULTS: FollowupLimits = defaultInitiativeSettings().followupLimits

export const REQUEST_MAX_CHARS = 500
/** A fixed list (Q20, plan §12 O-14: vault notes are not a kind in v1). */
export const FOLLOWUP_KINDS = ['mail-reply', 'web-lookup'] as const
export type FollowupKind = (typeof FOLLOWUP_KINDS)[number]

// `accountId`: the mail account that sent it (spec 049); absent in follow-ups saved before, which read the default account.
const MailTarget = z.strictObject({ to: z.string().min(1), sentAt: z.number(), accountId: z.string().min(1).optional() })
const WebTarget = z.strictObject({ query: z.string().min(1), seenUrls: z.array(z.string()) })

export const FollowupRecordSchema = z
  .strictObject({
    id: z.string().min(1),
    kind: z.enum(FOLLOWUP_KINDS),
    /** The person's words. */
    request: z
      .string()
      .trim()
      .min(1)
      .transform((text) => text.slice(0, REQUEST_MAX_CHARS)),
    /** What counts as done, written by Alma. */
    doneWhen: z.string().trim().min(1),
    target: z.union([MailTarget, WebTarget]),
    everyMinutes: z.number().positive(),
    createdAt: z.number(),
    endsAt: z.number(),
    reportTo: z.strictObject({ threadId: z.string(), channel: z.enum(['telegram', 'whatsapp', 'voice', 'remote', 'company']).optional() }),
    urgent: z.boolean(),
    /** Alma's declaration that the person asked for it (plan §11 R-4). */
    asked: z.boolean(),
    lastCheckAt: z.number().optional(),
    checks: z.number().int().nonnegative(),
    judgments: z.number().int().nonnegative(),
    spentUsd: z.number().nonnegative(),
    capUsd: z.number().positive(),
    /** Judgments in a row that threw; the follow-up ends after a few. */
    failures: z.number().int().nonnegative().optional()
  })
  .refine((r) => (r.kind === 'mail-reply' ? 'to' in r.target : 'query' in r.target), { message: 'the target does not match the kind' })
export type FollowupRecord = z.infer<typeof FollowupRecordSchema>
