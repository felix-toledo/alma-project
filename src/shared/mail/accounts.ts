// Spec 049: the person's mail accounts. Pure rules; storage (main) and the tools (coordinator) only connect them.

export const MAIL_ACCOUNT_LIMIT = 5
export const MAIL_LABEL_MAX = 40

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
export const isComplete = (account: MailAccount, hasPassword: boolean): boolean => !!(account.address && account.imapHost && account.smtpHost && hasPassword)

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

export type ChatAccountChange = { kind: 'rename'; id: string; label: string } | { kind: 'default'; id: string } | { kind: 'other'; setting: string }

/** Q11: from the chat only a rename or moving the default; an address, server, port or password could send the saved password elsewhere. */
export function chatMayChange(change: ChatAccountChange): Result<ChatAccountChange> {
  return change.kind === 'other' ? { ok: false, error: 'forbidden', setting: change.setting } : { ok: true, value: change }
}
