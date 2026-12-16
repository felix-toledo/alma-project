import { ImapFlow, type SearchObject } from 'imapflow'
import { simpleParser } from 'mailparser'
import { createTransport } from 'nodemailer'
import * as z from 'zod/v4'
import type { Language } from '../../shared/i18n/language'
import { formatDateTime } from '../../shared/i18n/format'
import { translate, translateText } from '../../shared/i18n/messages'
import { type Choice, accountForRead, accountForSend, accountsForSearch, mergeSearch, type ResolvedAccount, type SearchLine } from '../../shared/mail/choose'
import { labelsOf, type MailSettingsPart, type MailView, personalView, usable } from '../../shared/mail/view'
import { defineTool, languageOf, ToolError, toolText, truncateMiddle, type ToolContext } from './types'
import { htmlToText } from './web'

// IMAP to read, SMTP to send, with each mailbox's app password (Gmail, Outlook, Yahoo or any provider). Spec 049: several accounts.
// ponytail: one IMAP connection per tool call and account; keep one open (IDLE) if new-mail triggers are ever added.

export interface SearchQuery {
  query?: string
  unreadOnly?: boolean
  sinceDays?: number
  folder?: string
  limit: number
}
export interface MailMessage {
  from: string
  to: string
  cc: string
  date: string
  subject: string
  messageId: string
  attachments: string
  text: string
}
export interface OutgoingMail {
  to: string
  cc?: string
  subject: string
  body: string
  inReplyTo?: string
}
export interface Header {
  from: string
  subject: string
  date: number
}
export interface Reply {
  uid: number
  date: number
  from: string
}

/** The seam over the network: tools and background checks talk to this, so tests never open a connection (spec 049 plan §3). */
export interface MailGateway {
  search(account: ResolvedAccount, query: SearchQuery, signal: AbortSignal): Promise<{ path: string; total: number; lines: SearchLine[] }>
  read(account: ResolvedAccount, uid: number, folder: string | undefined, signal: AbortSignal): Promise<MailMessage>
  send(account: ResolvedAccount, mail: OutgoingMail, signal: AbortSignal): Promise<{ messageId: string }>
  test(account: ResolvedAccount, signal: AbortSignal): Promise<void>
  headersSince(account: ResolvedAccount, since: number): Promise<Header[]>
  repliesSince(account: ResolvedAccount, to: string, since: number): Promise<Reply[]>
  body(account: ResolvedAccount, uid: number): Promise<string>
  recent(account: ResolvedAccount, limit: number, chars: number): Promise<RecentMail[]>
}
export interface RecentMail {
  from: string
  subject: string
  date: number
  body: string
}

/** Any one account may take this long in a call; the others do not wait for it beyond that (BR-10). */
const ACCOUNT_TIMEOUT_MS = 45_000

/** At least one complete account (016 AC-6.3): the tools are offered then and not otherwise. */
export function emailConfigured(settings: MailSettingsPart): boolean {
  return usable(personalView(settings)).accounts.length > 0
}

const isGmail = (host: string): boolean => /(^|\.)gmail\.com$/i.test(host)
const redact = (text: string, password: string): string => (password ? text.split(password).join('•••') : text)

/** An error the model and the person can read: never carries the password, always names the account (AC-4.8, AC-7.3). */
export function explain(error: unknown, account: Pick<ResolvedAccount, 'label' | 'password'>): ToolError {
  if (error instanceof ToolError) {
    const params = error.text.params && Object.fromEntries(Object.entries(error.text.params).map(([k, v]) => [k, typeof v === 'string' ? redact(v, account.password) : v]))
    return new ToolError(error.text.key, params as never)
  }
  const message = error instanceof Error ? error.message : String(error)
  const text = redact((error as { responseText?: string }).responseText ?? message, account.password)
  if (/auth|credentials|login|password|535|534/i.test(text)) return new ToolError('tool.email.authRejected', { error: text, account: account.label })
  return new ToolError('tool.email.cannotConnect', { error: text, account: account.label })
}

/** The password never crosses the network in clear: plain ports must upgrade with STARTTLS (no silent fallback), and TLS 1.2 is the floor. */
const TLS = { minVersion: 'TLSv1.2' as const }

/** Keeps an emitted 'error' from crashing the process. */
export function guardErrors(client: { on(event: 'error', listener: (error: Error) => void): unknown }): void {
  client.on('error', () => {})
}

async function withMailbox<T>(account: ResolvedAccount, folder: string | undefined, signal: AbortSignal | undefined, work: (client: ImapFlow, folder: string) => Promise<T>): Promise<T> {
  const { address, password, imapHost, imapPort } = account
  const client = new ImapFlow({ host: imapHost, port: imapPort, secure: imapPort === 993, doSTARTTLS: imapPort !== 993 ? true : undefined, tls: TLS, auth: { user: address, pass: password }, logger: false })
  // A socket error outside an awaited call (ETIMEDOUT while idle or logging out) is emitted as 'error': with no listener
  // Node throws it and the coordinator exits. The awaited call still rejects with it (spec 056, AC-4.1).
  guardErrors(client)
  const abort = (): void => client.close()
  signal?.addEventListener('abort', abort, { once: true })
  try {
    try {
      await client.connect()
    } catch (error) {
      throw explain(error, account)
    }
    try {
      // Gmail: search "All Mail" by default (its name is localized, so find it by role), elsewhere the inbox.
      let path = folder || 'INBOX'
      if (!folder && isGmail(imapHost)) path = (await client.list()).find((box) => box.specialUse === '\\All')?.path ?? 'INBOX'
      const lock = await client.getMailboxLock(path).catch(() => {
        throw new ToolError('tool.email.noFolder', { path, account: account.label })
      })
      try {
        return await work(client, path)
      } finally {
        lock.release()
      }
    } catch (error) {
      throw explain(error, account)
    } finally {
      await client.logout().catch(() => client.close())
    }
  } finally {
    signal?.removeEventListener('abort', abort)
  }
}

/** The moment a fetched message arrived (or was sent), in ms. */
const dateOf = (message: { internalDate?: Date | string; envelope?: { date?: Date | string } }): number => new Date(message.internalDate ?? message.envelope?.date ?? 0).getTime()

/** The readable text of a parsed mail: plain text first, then the html turned to text. */
const bodyOf = (mail: { text?: string; html?: string | false } | null): string => mail?.text?.trim() || (mail?.html ? htmlToText(mail.html).text : '')

const describeAddress = (list?: { name?: string; address?: string }[]): string =>
  (list ?? []).map((a) => (a.name ? `${a.name} <${a.address}>` : (a.address ?? ''))).join(', ')

/** Each account is searched in its own way: Gmail syntax on a Gmail host, subject, sender or body elsewhere (016 AC-4.1, AC-4.2). */
export function searchCriteria(imapHost: string, q: SearchQuery, now: number): SearchObject {
  const criteria: SearchObject = {}
  if (q.query && isGmail(imapHost)) criteria.gmraw = q.query
  else if (q.query) criteria.or = [{ subject: q.query }, { from: q.query }, { body: q.query }]
  if (q.unreadOnly) criteria.seen = false
  if (q.sinceDays) criteria.since = new Date(now - q.sinceDays * 86_400_000)
  if (!Object.keys(criteria).length) criteria.all = true
  return criteria
}

const smtp = (account: ResolvedAccount): ReturnType<typeof createTransport> =>
  createTransport({ host: account.smtpHost, port: account.smtpPort, secure: account.smtpPort === 465, requireTLS: account.smtpPort !== 465, tls: TLS, auth: { user: account.address, pass: account.password } })

/** The headers of the mail: In-Reply-To and References only when it answers another (016 AC-5.4). */
export function mailOptions(account: Pick<ResolvedAccount, 'address'>, mail: OutgoingMail): Record<string, unknown> {
  return { from: account.address, to: mail.to, cc: mail.cc, subject: mail.subject, text: mail.body, ...(mail.inReplyTo ? { inReplyTo: mail.inReplyTo, references: mail.inReplyTo } : {}) }
}

/** Sends and always closes the transport; a refusal is explained with the account's label (AC-4.8). */
export async function sendThrough(transport: Pick<ReturnType<typeof createTransport>, 'sendMail' | 'close'>, account: ResolvedAccount, mail: OutgoingMail): Promise<{ messageId: string }> {
  try {
    const sent = await transport.sendMail(mailOptions(account, mail))
    return { messageId: sent.messageId }
  } catch (error) {
    throw explain(error, account)
  } finally {
    transport.close()
  }
}

export const realMailGateway: MailGateway = {
  search: (account, q, signal) =>
    withMailbox(account, q.folder, signal, async (client, path) => {
      const uids = (await client.search(searchCriteria(account.imapHost, q, Date.now()), { uid: true })) || []
      const lines: SearchLine[] = []
      if (!uids.length) return { path, total: 0, lines }
      for await (const message of client.fetch(uids.slice(-q.limit), { envelope: true, flags: true, internalDate: true }, { uid: true })) {
        lines.push({ uid: message.uid, date: dateOf(message), from: describeAddress(message.envelope?.from), subject: message.envelope?.subject ?? '(no subject)', unread: !message.flags?.has('\\Seen') })
      }
      return { path, total: uids.length, lines: lines.reverse() }
    }),

  read: (account, uid, folder, signal) =>
    withMailbox(account, folder, signal, async (client) => {
      const message = await client.fetchOne(String(uid), { source: true }, { uid: true })
      if (!message || !message.source) throw new ToolError('tool.email.notFound', { uid })
      const mail = await simpleParser(message.source)
      const list = (value: typeof mail.to): string => (Array.isArray(value) ? value : value ? [value] : []).map((a) => a.text).join(', ')
      return {
        from: mail.from?.text ?? '',
        to: list(mail.to),
        cc: list(mail.cc),
        date: mail.date ? formatDateTime('en', mail.date, 'short') : '',
        subject: mail.subject ?? '(no subject)',
        messageId: mail.messageId ?? '',
        attachments: mail.attachments.map((a) => a.filename ?? 'attachment').join(', '),
        text: truncateMiddle(bodyOf(mail) || '(no text)', 20_000)
      }
    }),

  async send(account, mail) {
    return sendThrough(smtp(account), account, mail)
  },

  /** Logs in to both servers without reading or sending anything. */
  async test(account, signal) {
    await withMailbox(account, 'INBOX', signal, async () => undefined)
    const transport = smtp(account)
    try {
      await transport.verify()
    } catch (error) {
      throw explain(error, account)
    } finally {
      transport.close()
    }
  },

  /** Spec 035 AC-2.7 (the mail source): sender, subject and date of what arrived since a time. Only the envelope is fetched, never a body; at most the latest 50. */
  headersSince: (account, since) =>
    withMailbox(account, undefined, undefined, async (client) => {
      const uids = (await client.search({ since: new Date(since) }, { uid: true })) || []
      const found: Header[] = []
      if (!uids.length) return found
      for await (const message of client.fetch(uids.slice(-50), { envelope: true, internalDate: true }, { uid: true })) {
        const date = dateOf(message)
        // IMAP `since` is a whole day: the exact moment is filtered here.
        if (date >= since) found.push({ from: describeAddress(message.envelope?.from), subject: message.envelope?.subject ?? '', date })
      }
      return found
    }),

  /** Spec 035 (follow-ups): the headers of what one address sent since a time. Reads and nothing else (AC-8.4, AC-8.12). */
  repliesSince: (account, from, since) => {
    const address = /<([^>]+)>/.exec(from)?.[1] ?? from.trim()
    return withMailbox(account, undefined, undefined, async (client) => {
      const uids = (await client.search({ from: address, since: new Date(since) }, { uid: true })) || []
      const found: Reply[] = []
      if (!uids.length) return found
      for await (const message of client.fetch(uids.slice(-50), { envelope: true, internalDate: true }, { uid: true })) {
        found.push({ uid: message.uid, date: dateOf(message), from: describeAddress(message.envelope?.from) })
      }
      return found
    })
  },

  /** Spec 035: the text of one mail by uid, in the default folder. */
  body: (account, uid) =>
    withMailbox(account, undefined, undefined, async (client) => {
      const message = await client.fetchOne(String(uid), { source: true }, { uid: true })
      if (!message || !message.source) throw new ToolError('tool.email.notFound', { uid })
      const mail = await simpleParser(message.source)
      return truncateMiddle(bodyOf(mail) || '(no text)', 20_000)
    }),

  /**
   * Spec 057 AC-2.4: the newest messages of the default folder with the first characters of their text. Read only; nothing is marked or sent.
   * ponytail: each message's source is parsed to take 300 characters; a lighter body-part fetch if a mailbox makes the pass slow.
   */
  recent: (account, limit, chars) =>
    withMailbox(account, undefined, undefined, async (client) => {
      const uids = (await client.search({ all: true }, { uid: true })) || []
      const found: RecentMail[] = []
      if (!uids.length) return found
      for await (const message of client.fetch(uids.slice(-limit), { envelope: true, internalDate: true, source: true }, { uid: true })) {
        const mail = message.source ? await simpleParser(message.source) : null
        found.push({ from: describeAddress(message.envelope?.from), subject: message.envelope?.subject ?? '', date: dateOf(message), body: bodyOf(mail).replace(/\s+/g, ' ').slice(0, chars) })
      }
      return found.reverse()
    })
}

const gatewayOf = (ctx: Pick<ToolContext, 'mail'>): MailGateway => ctx.mail ?? realMailGateway
const viewOf = (ctx: Pick<ToolContext, 'settings'>): MailView => personalView(ctx.settings)
const within = (ctx: Pick<ToolContext, 'signal'>): AbortSignal => AbortSignal.any([ctx.signal, AbortSignal.timeout(ACCOUNT_TIMEOUT_MS)])

/** An account that cannot be used is refused with the labels that can, before any connection or card (AC-3.6, AC-4.6). */
function refusal(view: MailView, failed: Extract<Choice<unknown>, { ok: false }>, ref?: string): ToolError {
  const labels = failed.usable.join(', ')
  switch (failed.reason) {
    case 'none':
      return new ToolError('tool.email.notConfigured')
    case 'unknown':
      return new ToolError('tool.email.accountUnknown', { account: ref ?? '', labels })
    case 'incomplete':
      return ref?.trim() ? new ToolError('tool.email.accountIncomplete', { account: ref, labels }) : new ToolError('tool.email.defaultIncomplete', { labels })
    case 'required':
      return new ToolError('tool.email.accountRequired', { labels: labelsOf(usable(view)).join(', ') })
  }
}

const accountField = z.string().optional()

export const emailSearchTool = defineTool({
  name: 'email_search',
  description:
    'Searches the user\'s mail accounts and returns the most recent mails (uid, date, sender, subject, whether read; each tagged with its account when several are searched). On Gmail, `query` accepts Gmail search syntax ("from:juan has:attachment newer_than:7d"). Read a whole one with email_read.',
  risk: 'read',
  standalone: true,
  schema: z.object({
    query: z.string().optional().describe('Text to search for (on Gmail, Gmail syntax). Empty = the latest mails'),
    unread_only: z.boolean().optional().describe('Only unread ones'),
    since_days: z.number().int().min(1).max(3650).optional().describe('Only from the last N days'),
    folder: z.string().optional().describe('IMAP folder (default: All Mail on Gmail, INBOX elsewhere)'),
    limit: z.number().int().min(1).max(50).optional().describe('How many (default 15), counted across all the accounts searched'),
    account: accountField.describe('Name (label) or address of one account to search; empty = every account')
  }),
  async run({ query, unread_only, since_days, folder, limit = 15, account }, ctx) {
    const view = viewOf(ctx)
    const chosen = accountsForSearch(view, account)
    if (!chosen.ok) throw refusal(view, chosen, account)
    const gateway = gatewayOf(ctx)
    const q: SearchQuery = { query, unreadOnly: unread_only, sinceDays: since_days, folder, limit }
    const settled = await Promise.all(
      chosen.value.map(async (a) => {
        try {
          return { a, found: await gateway.search(a, q, within(ctx)) }
        } catch (error) {
          return { a, error: explain(error, a) }
        }
      })
    )
    const answered = settled.flatMap((s) => (s.found ? [{ a: s.a, found: s.found }] : []))
    const failures = settled.flatMap((s) => (s.error ? [{ a: s.a, error: s.error }] : []))
    if (!answered.length) {
      if (failures.length === 1) throw failures[0].error
      throw new ToolError('tool.email.allFailed', { data: failures.map((f) => translate('en', 'tool.email.accountFailed', { account: f.a.label, error: f.error.message })).join('\n') })
    }
    const unreadMark = (line: SearchLine): string => (line.unread ? ' [unread]' : '')
    const text = (line: SearchLine): string => `uid ${line.uid} · ${formatDateTime('en', new Date(line.date), 'short')} · ${line.from} · «${line.subject}»${unreadMark(line)}`
    if (chosen.value.length === 1) {
      const { a, found } = answered[0]
      if (!found.lines.length) return toolText(ctx, 'tool.email.noMatches', { path: found.path, account: a.label })
      return toolText(ctx, 'tool.email.list', { account: a.label, path: found.path, total: found.total, shown: found.lines.length, data: found.lines.map(text).join('\n') })
    }
    const merged = mergeSearch(answered.map(({ a, found }) => ({ label: a.label, lines: found.lines })), limit)
    const failed = failures.map((f) => translate('en', 'tool.email.accountFailed', { account: f.a.label, error: f.error.message }))
    const accounts = answered.map((s) => s.a.label).join(', ')
    if (!merged.length) return toolText(ctx, 'tool.email.noMatchesMany', { accounts }) + (failed.length ? `\n${failed.join('\n')}` : '')
    const data = [...merged.map((line) => `[${line.account}] ${text(line)}`), ...(failed.length ? ['', ...failed] : [])].join('\n')
    return toolText(ctx, 'tool.email.listMany', { accounts, total: answered.reduce((sum, s) => sum + s.found.total, 0), shown: merged.length, data })
  }
})

export const emailReadTool = defineTool({
  name: 'email_read',
  description: 'Reads a whole mail (sender, recipients, date, subject, text and attachment names) by its uid from email_search. Pass the same folder and the same account as in the search.',
  risk: 'read',
  standalone: true,
  schema: z.object({
    uid: z.number().int().positive().describe('uid returned by email_search'),
    folder: z.string().optional().describe('The same folder as the search (empty = the default)'),
    account: accountField.describe('The account the mail was found in (label or address); needed when there are several accounts')
  }),
  async run({ uid, folder, account }, ctx) {
    const view = viewOf(ctx)
    const chosen = accountForRead(view, account)
    if (!chosen.ok) throw refusal(view, chosen, account)
    const a = chosen.value
    const mail = await gatewayOf(ctx).read(a, uid, folder, within(ctx)).catch((error: unknown) => Promise.reject(explain(error, a)))
    // Cc, Message-ID and attachments only appear when the mail has them, so they are built here and slot into the key.
    const cc = mail.cc ? `\nCc: ${mail.cc}` : ''
    const rest = `${mail.messageId ? `\nMessage-ID: ${mail.messageId}` : ''}${mail.attachments ? `\nAttachments: ${mail.attachments}` : ''}`
    return toolText(ctx, 'tool.email.read', { account: a.label, from: mail.from, to: mail.to, cc, date: mail.date, subject: mail.subject, rest, data: mail.text })
  }
})

/** The approval text of a send: the account it leaves from comes first (AC-4.4), then To, Cc and Subject. */
export function sendPreview(account: { label: string; address: string } | undefined, language: Language, mail: { to: string; cc?: string; subject: string; body: string }): string {
  // A line break in a header field would start a fake line (a second "From:") on the card; it is shown flat.
  const line = (key: 'preview.from' | 'preview.to' | 'preview.cc' | 'preview.subject', value: string): string => `${translate(language, key)}: ${value.replace(/[\r\n]+/g, ' ')}`
  const from = account ? `${line('preview.from', `${account.label} <${account.address}>`)}\n` : ''
  return `${from}${line('preview.to', mail.to)}${mail.cc ? `\n${line('preview.cc', mail.cc)}` : ''}\n${line('preview.subject', mail.subject)}\n\n${mail.body}`
}

export const emailSendTool = defineTool({
  name: 'email_send',
  description:
    'Sends a mail from one of the user\'s accounts (the default one unless `account` names another). The user sees the mail and its account and approves every send. To reply to a mail, pass its Message-ID (from email_read) in in_reply_to, the account it was read from in account, and use "Re: …" as the subject.',
  risk: 'publish',
  standalone: true,
  schema: z.object({
    to: z.string().min(3).describe('Recipients, separated by comma'),
    subject: z.string().min(1),
    body: z.string().min(1).describe('Text of the mail (plain text)'),
    cc: z.string().optional(),
    in_reply_to: z.string().optional().describe('Message-ID of the mail being replied to'),
    account: accountField.describe('Name (label) or address of the account to send from; empty = the default account')
  }),
  async validate({ account, in_reply_to }, ctx) {
    const view = viewOf(ctx)
    const chosen = accountForSend(view, account, !!in_reply_to)
    if (!chosen.ok) throw refusal(view, chosen, account)
  },
  async preview({ to, cc, subject, body, account, in_reply_to }, ctx) {
    let from: ResolvedAccount | undefined
    try {
      const chosen = accountForSend(viewOf(ctx), account, !!in_reply_to)
      from = chosen.ok ? chosen.value : undefined
    } catch {
      from = undefined
    }
    return { note: sendPreview(from, languageOf(ctx), { to, cc, subject, body }) }
  },
  async run({ to, cc, subject, body, in_reply_to, account }, ctx) {
    const view = viewOf(ctx)
    const chosen = accountForSend(view, account, !!in_reply_to)
    if (!chosen.ok) throw refusal(view, chosen, account)
    const a = chosen.value
    const sent = await gatewayOf(ctx)
      .send(a, { to, cc, subject, body, inReplyTo: in_reply_to }, within(ctx))
      .catch((error: unknown) => Promise.reject(explain(error, a)))
    return toolText(ctx, 'tool.email.sent', { to, account: a.label, id: sent.messageId })
  }
})

/** Settings → Mail → "Probar": only this account is tried, nothing is read or sent; the answer says what kind of failure it was (AC-1.7, AC-8.7). */
export async function testAccount(view: MailView, accountId: string, language: Language, gateway: MailGateway = realMailGateway): Promise<{ ok: boolean; kind: 'ok' | 'login' | 'connect'; text: string }> {
  const account = view.accounts.find((a) => a.id === accountId)
  if (!account) return { ok: false, kind: 'connect', text: translate(language, 'tool.email.unknownTest') }
  try {
    await gateway.test(account, AbortSignal.timeout(ACCOUNT_TIMEOUT_MS))
    return { ok: true, kind: 'ok', text: translate(language, 'tool.email.connected', { address: account.address }) }
  } catch (error) {
    const failure = explain(error, account)
    // The person reads this one, so it goes out in their language rather than the model's English.
    return { ok: false, kind: failure.text.key === 'tool.email.authRejected' ? 'login' : 'connect', text: translateText(language, failure.text) }
  }
}

// The read-only members the follow-ups and the mail source use (spec 035 BR-13): they have no way to send. The composition root passes the gateway; the default is the real one.
export const mailRepliesSince = (account: ResolvedAccount, from: string, since: number, gateway: MailGateway = realMailGateway): Promise<Reply[]> => gateway.repliesSince(account, from, since)
export const mailHeadersSince = (account: ResolvedAccount, since: number, gateway: MailGateway = realMailGateway): Promise<Header[]> => gateway.headersSince(account, since)
export const mailBody = (account: ResolvedAccount, uid: number, gateway: MailGateway = realMailGateway): Promise<string> => gateway.body(account, uid)
export const mailRecent = (account: ResolvedAccount, limit: number, chars: number, gateway: MailGateway = realMailGateway): Promise<RecentMail[]> => gateway.recent(account, limit, chars)

export const emailTools = [emailSearchTool, emailReadTool, emailSendTool]
