import type { Choice } from './choose'
import { labelsOf, type MailView, usable } from './view'

/** Spec 035 over several accounts: which accounts the mail source reads and from when; each one keeps its own marker (BR-1: by id). */
export function mailCheckPlan(view: MailView, markers: Record<string, { lastOkAt?: number }>, now: number, intervalMs: number): Array<{ accountId: string; since: number }> {
  return usable(view).accounts.map((a) => ({ accountId: a.id, since: markers[a.id]?.lastOkAt ?? now - intervalMs }))
}

/** A removed account's marker goes with it (AC-5.3). */
export function pruneMarkers<T>(markers: Record<string, T>, view: MailView): Record<string, T> {
  const ids = new Set(view.accounts.map((a) => a.id))
  return Object.fromEntries(Object.entries(markers).filter(([id]) => ids.has(id)))
}

/** The account a follow-up reads: the one that sent the mail; none recorded = the default (AC-2.5). Missing or incomplete ends the follow-up, never another account (Q9). */
export function followupAccount(view: MailView, accountId: string | undefined): Choice<MailView['accounts'][number]> {
  const id = accountId ?? view.defaultId
  const found = id ? usable(view).accounts.find((a) => a.id === id) : undefined
  if (found) return { ok: true, value: found }
  const exists = !!id && view.accounts.some((a) => a.id === id)
  return { ok: false, usable: labelsOf(usable(view)), reason: exists ? 'incomplete' : 'unknown' }
}
