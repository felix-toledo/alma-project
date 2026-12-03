import { normalizeLabel } from './accounts'
import { labelsOf, type MailView, type ResolvedAccount, usable } from './view'

export type { ResolvedAccount }
type Reason = 'unknown' | 'incomplete' | 'required' | 'none'
export type Choice<T> = { ok: true; value: T } | { ok: false; usable: string[]; reason: Reason }

export interface SearchLine {
  uid: number
  date: number
  from: string
  subject: string
  unread: boolean
}
export type TaggedLine = SearchLine & { account: string }

const fail = (view: MailView, reason: Reason): { ok: false; usable: string[]; reason: Reason } => ({ ok: false, usable: labelsOf(usable(view)), reason })

/** Q13: an account is named by label (no case, no spaces at the ends) or by address. An incomplete one is found but not usable. */
function named(view: MailView, ref: string): Choice<ResolvedAccount> {
  const key = normalizeLabel(ref)
  const found = view.accounts.find((a) => normalizeLabel(a.label) === key || a.address.toLowerCase() === key)
  if (!found) return fail(view, 'unknown')
  const ok = usable(view).accounts.find((a) => a.id === found.id)
  return ok ? { ok: true, value: ok } : fail(view, 'incomplete')
}

export function accountsForSearch(view: MailView, ref?: string): Choice<ResolvedAccount[]> {
  if (ref?.trim()) {
    const one = named(view, ref)
    return one.ok ? { ok: true, value: [one.value] } : one
  }
  const all = usable(view).accounts
  return all.length ? { ok: true, value: [...all] } : fail(view, 'none')
}

/** A uid exists only inside one account, so with several the model has to say which (AC-3.5). */
export function accountForRead(view: MailView, ref?: string): Choice<ResolvedAccount> {
  if (ref?.trim()) return named(view, ref)
  const all = usable(view).accounts
  if (!all.length) return fail(view, 'none')
  return all.length === 1 ? { ok: true, value: all[0] } : fail(view, 'required')
}

/** Q1 and Q7: no account means the default; a reply names the account it was read from when there are several. Nothing falls back from an incomplete default (BR-4). */
export function accountForSend(view: MailView, ref: string | undefined, inReplyTo: boolean): Choice<ResolvedAccount> {
  if (ref?.trim()) return named(view, ref)
  const all = usable(view).accounts
  if (!all.length) return fail(view, 'none')
  if (all.length === 1) return { ok: true, value: all[0] }
  if (inReplyTo) return fail(view, 'required')
  const main = all.find((a) => a.id === view.defaultId)
  return main ? { ok: true, value: main } : fail(view, 'incomplete')
}

/** Q6: newest first across accounts, `limit` applies to the merged list; equal dates keep account order, then the higher uid. */
export function mergeSearch(perAccount: ReadonlyArray<{ label: string; lines: ReadonlyArray<SearchLine> }>, limit: number): TaggedLine[] {
  return perAccount
    .flatMap(({ label, lines }, index) => lines.map((line) => ({ ...line, account: label, index })))
    .sort((a, b) => b.date - a.date || a.index - b.index || b.uid - a.uid)
    .slice(0, limit)
    .map(({ index: _index, ...line }) => line)
}
