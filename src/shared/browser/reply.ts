// The JSON in the `message` of a `browser.*` host reply: the boundary between main and the coordinator (spec 036).
import * as z from 'zod/v4'

export const browserErrorCode = z.enum(['no-page', 'in-use', 'bad-url', 'private', 'category', 'own-list', 'timeout', 'offline', 'dns', 'certificate', 'refused', 'load-failed', 'file', 'limit', 'no-vision', 'stale-ref', 'closed', 'cancelled', 'switch-off', 'entry-denied', 'needs-address'])
export type BrowserErrorCode = z.infer<typeof browserErrorCode>

/** What the engine's session says happened that the next result must mention (AC-3.4, AC-3.5, AC-3.7). */
export const browserNote = z.enum(['download', 'chooser', 'auth', 'dialog', 'protocol', 'non-get'])
export type BrowserNote = z.infer<typeof browserNote>

export const browserReply = z.discriminatedUnion('ok', [
  z.strictObject({
    ok: z.literal(true),
    url: z.string(),
    title: z.string(),
    outline: z.string(),
    notes: z.array(browserNote).default([]),
    scroll: z.strictObject({ percent: z.number(), more: z.boolean() }).optional()
  }),
  z.strictObject({ ok: z.literal(false), code: browserErrorCode, category: z.string().optional() })
])
export type BrowserReply = z.infer<typeof browserReply>
