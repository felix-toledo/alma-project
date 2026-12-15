import type { ThreadChannel } from '../../types'
import { MAX_ENABLED_CALENDARS, type CalendarEntry } from '../types'
import type { GoogleAccount } from './types'

export type WriteTargetVerdict = { ok: true } | { ok: false; reason: 'not-named' | 'disabled' | 'read-only-calendar' | 'read-only-account' | 'not-google' }

/** AC-5.3: where an event may be written, and which of the reasons says no. Checked before any card is shown. */
export function writeTarget(entry: CalendarEntry | undefined, accounts: readonly GoogleAccount[]): WriteTargetVerdict {
  if (!entry) return { ok: false, reason: 'not-named' }
  if (!entry.enabled) return { ok: false, reason: 'disabled' }
  if (entry.kind !== 'google') return { ok: false, reason: 'not-google' }
  const account = accounts.find((a) => a.id === entry.account)
  if (!account || account.access !== 'edit') return { ok: false, reason: 'read-only-account' }
  if (entry.readOnly) return { ok: false, reason: 'read-only-calendar' }
  return { ok: true }
}

/** AC-5.9: the write tools are for the owner's own agent in a desktop, attended conversation; the read tool also reaches the channels, these do not. */
export function googleToolsAllowed(ctx: { companyAgent: boolean; subagent: boolean; contact: boolean; channel: ThreadChannel | undefined; unattended: boolean }): boolean {
  return !ctx.companyAgent && !ctx.subagent && !ctx.contact && !ctx.unattended && ctx.channel === undefined
}

/** AC-2.3: the same address twice (any case) is a duplicate; the 50 ceiling counts the enabled calendars of both kinds plus the ones being ticked. */
export function canAddAccount(accounts: readonly GoogleAccount[], address: string, enabledCalendars: number, picks: number): 'ok' | 'duplicate' | 'ceiling' {
  const wanted = address.trim().toLowerCase()
  if (accounts.some((a) => a.address.trim().toLowerCase() === wanted)) return 'duplicate'
  if (enabledCalendars + picks > MAX_ENABLED_CALENDARS) return 'ceiling'
  return 'ok'
}
