import * as z from 'zod/v4'

// Spec 049: the person's mail accounts. Pure rules; storage (main) and the tools (coordinator) only connect them.

export const MAIL_ACCOUNT_LIMIT = 5
export const MAIL_LABEL_MAX = 40
/** A port as the Mail tab's channel and the chat both accept it. */
export const mailPort = z.number().int().min(1).max(65_535)
/** The fields of an account a change may name. */
export const MAIL_FIELDS = ['label', 'address', 'imapHost', 'imapPort', 'smtpHost', 'smtpPort'] as const
export type MailField = (typeof MAIL_FIELDS)[number]

/** One mailbox over IMAP (read) and SMTP (send). The password is stored apart, by `id` (BR-1). */
export interface MailAccount {
  id: string
  label: string
  address: string
  imapHost: string
  imapPort: number
  smtpHost: string
  smtpPort: number
}
export type MailAccountInput = Omit<MailAccount, 'id'>
/** Oldest first; `defaultId` is '' only when the list is empty. */
export interface MailAccountList {
  accounts: MailAccount[]
  defaultId: string
}
export interface PublicMailAccount extends MailAccount {
  isDefault: boolean
  hasPassword: boolean
}
export type MailAccountError = 'label.empty' | 'label.tooLong' | 'label.taken' | 'limit' | 'unknown' | 'forbidden'
export type Result<T> = { ok: true; value: T } | { ok: false; error: MailAccountError; setting?: string }

/** For comparing labels only; what is stored is the trimmed label. */
export const normalizeLabel = (label: string): string => label.trim().toLowerCase()

export function validateLabel(label: string, accounts: readonly MailAccount[], selfId?: string): Result<string> {
  const trimmed = label.trim()
  if (!trimmed) return { ok: false, error: 'label.empty' }
  if (trimmed.length > MAIL_LABEL_MAX) return { ok: false, error: 'label.tooLong' }
  const key = normalizeLabel(trimmed)
  if (accounts.some((a) => a.id !== selfId && normalizeLabel(a.label) === key)) return { ok: false, error: 'label.taken' }
  return { ok: true, value: trimmed }
}

/** An incomplete account is kept but never used (BR-4). */
export const isComplete = (account: MailAccount, hasPassword: boolean): boolean => !!(account.address.trim() && account.imapHost.trim() && account.smtpHost.trim() && hasPassword)

export function addAccount(list: MailAccountList, input: MailAccountInput, id: string): Result<MailAccountList> {
  if (list.accounts.length >= MAIL_ACCOUNT_LIMIT) return { ok: false, error: 'limit' }
  const label = validateLabel(input.label, list.accounts)
  if (!label.ok) return label
  const accounts = [...list.accounts, { ...input, label: label.value, id }]
  return { ok: true, value: { accounts, defaultId: list.accounts.length && list.defaultId ? list.defaultId : id } }
}

export function updateAccount(list: MailAccountList, id: string, input: MailAccountInput): Result<MailAccountList> {
  if (!list.accounts.some((a) => a.id === id)) return { ok: false, error: 'unknown' }
  const label = validateLabel(input.label, list.accounts, id)
  if (!label.ok) return label
  return { ok: true, value: { ...list, accounts: list.accounts.map((a) => (a.id === id ? { ...input, label: label.value, id } : a)) } }
}

export function removeAccount(list: MailAccountList, id: string): MailAccountList {
  if (!list.accounts.some((a) => a.id === id)) return list
  const accounts = list.accounts.filter((a) => a.id !== id)
  return { accounts, defaultId: list.defaultId === id ? (accounts[0]?.id ?? '') : list.defaultId }
}

export function setDefault(list: MailAccountList, id: string): Result<MailAccountList> {
  return list.accounts.some((a) => a.id === id) ? { ok: true, value: { ...list, defaultId: id } } : { ok: false, error: 'unknown' }
}

export type ChatAccountChange = { kind: 'field'; id: string; field: MailField } | { kind: 'default'; id: string } | { kind: 'add' | 'remove' | 'other'; setting: string }

/**
 * What the chat may do to an account (spec 041 Q15, widening 049 Q11): edit a field or move the default. Only the label and
 * the default are ordinary; the others change where the saved password is sent, so they are `sensitive`. Adding and removing
 * an account stay in Settings, and the password is never a field: it is typed on the card.
 */
export function chatMayChange(change: ChatAccountChange): { ok: true; sensitive: boolean } | { ok: false; error: 'forbidden'; setting: string } {
  if (change.kind === 'add' || change.kind === 'remove' || change.kind === 'other') return { ok: false, error: 'forbidden', setting: change.setting }
  return { ok: true, sensitive: change.kind === 'field' && change.field !== 'label' }
}
