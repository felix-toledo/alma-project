import * as z from 'zod/v4'
import { MAIL_ACCOUNT_LIMIT, MAIL_LABEL_MAX, type MailAccount, type MailAccountList } from './accounts'

/** What older versions kept: the `email` settings plus the password of `providers.email`. Any shape may arrive from disk. */
export interface OldMailbox {
  address?: unknown
  imapHost?: unknown
  imapPort?: unknown
  smtpHost?: unknown
  smtpPort?: unknown
  password?: unknown
}

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '')
const port = (value: unknown, fallback: number): number => (typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : fallback)

/** Spec 049 BR-8: today's mailbox becomes the first, default account. Its label is its address (BR-3); with no address there is no account and the orphan password is dropped. */
export function migrateMailbox(old: OldMailbox | undefined, id: string): { list: MailAccountList; secrets: Record<string, string> } {
  const address = text(old?.address)
  if (!address) return { list: { accounts: [], defaultId: '' }, secrets: {} }
  const password = typeof old?.password === 'string' ? old.password.trim() : ''
  return {
    list: {
      accounts: [{ id, label: address.slice(0, MAIL_LABEL_MAX), address, imapHost: text(old?.imapHost), imapPort: port(old?.imapPort, 993), smtpHost: text(old?.smtpHost), smtpPort: port(old?.smtpPort, 465) }],
      defaultId: id
    },
    secrets: password ? { [id]: password } : {}
  }
}

const storedAccount = z.object({ id: z.string().min(1), label: z.string(), address: z.string(), imapHost: z.string(), imapPort: z.number().int().positive(), smtpHost: z.string(), smtpPort: z.number().int().positive() })

/** The list as read from settings.json: what is not a well-formed account is dropped, and the default is always one of the accounts. */
export function sanitizeMailList(accounts: unknown, defaultId: unknown): MailAccountList {
  const seen = new Set<string>()
  const valid: MailAccount[] = []
  for (const item of Array.isArray(accounts) ? accounts : []) {
    const parsed = storedAccount.safeParse(item)
    if (!parsed.success || seen.has(parsed.data.id) || valid.length >= MAIL_ACCOUNT_LIMIT) continue
    seen.add(parsed.data.id)
    valid.push(parsed.data)
  }
  return { accounts: valid, defaultId: typeof defaultId === 'string' && seen.has(defaultId) ? defaultId : (valid[0]?.id ?? '') }
}
