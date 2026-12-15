// The JSON in the `message` of a `browser.*` host reply: the boundary between main and the coordinator (spec 036, 037).
import * as z from 'zod/v4'

export const browserErrorCode = z.enum([
  'no-page', 'in-use', 'bad-url', 'private', 'category', 'own-list', 'timeout', 'offline', 'dns', 'certificate', 'refused', 'load-failed', 'file', 'limit', 'no-vision', 'stale-ref', 'closed', 'cancelled', 'switch-off', 'entry-denied', 'needs-address',
  // Spec 037: acting.
  'not-found', 'hidden', 'covered', 'disabled', 'not-text', 'key-refused', 'no-option', 'action-limit', 'window-hidden', 'use-submit', 'page-changed', 'handoff-timeout', 'secret-field', 'not-secret-field', 'upload-outside', 'upload-secret-name', 'upload-executable', 'upload-missing', 'no-actions', 'act-failed'
])
export type BrowserErrorCode = z.infer<typeof browserErrorCode>

/** What the engine's session says happened that the next result must mention (AC-3.4, AC-3.5, AC-3.7). */
export const browserNote = z.enum(['download', 'chooser', 'auth', 'dialog', 'protocol', 'non-get', 'download-refused'])
export type BrowserNote = z.infer<typeof browserNote>

/** The card of a submission or an upload, as `main` saw the page at that moment (spec 037 AC-2.2, AC-5.2). */
export const browserSnapshot = z.strictObject({
  id: z.string(),
  card: z.strictObject({
    origin: z.string(),
    pageTitle: z.string(),
    control: z.string(),
    destinationHost: z.string(),
    otherSite: z.boolean(),
    fields: z.array(z.strictObject({ label: z.string(), value: z.string() })),
    moreFields: z.number()
  }),
  pageHost: z.string(),
  enteredBlocked: z.boolean(),
  role: z.string(),
  /** A Do run's page is signed in with a saved login (057 AC-6.26). */
  signedIn: z.boolean().optional(),
  file: z.strictObject({ name: z.string(), size: z.number() }).optional()
})

export const browserReply = z.discriminatedUnion('ok', [
  z.strictObject({
    ok: z.literal(true),
    url: z.string(),
    title: z.string(),
    outline: z.string(),
    notes: z.array(browserNote).default([]),
    scroll: z.strictObject({ percent: z.number(), more: z.boolean() }).optional(),
    /** An action result: whether the page changed (037 AC-1.6). */
    changed: z.boolean().optional(),
    snapshot: browserSnapshot.optional(),
    /** `browser.secret.begin`: the request the sink waits for and the origin `main` took from the page (037 AC-3.10). */
    secret: z.strictObject({ requestId: z.string(), origin: z.string() }).optional(),
    handoff: z.literal('given-back').optional(),
    downloads: z.array(z.strictObject({ id: z.string(), name: z.string(), size: z.number() })).optional(),
    /** `browser.window`: whether a window is open and visible on the PC (037 AC-1.10). */
    window: z.strictObject({ open: z.boolean(), visible: z.boolean() }).optional()
  }),
  z.strictObject({ ok: z.literal(false), code: browserErrorCode, category: z.string().optional(), options: z.array(z.string()).optional(), limit: z.number().optional() })
])
export type BrowserReply = z.infer<typeof browserReply>
