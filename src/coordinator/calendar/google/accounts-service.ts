// Accounts, their calendars and the sign-in flow (spec 053 groups 1 to 3). The rules are in `shared/calendar/google`; this is the shell.
import type { AuditEvent } from '../../../shared/audit'
import { canAddAccount } from '../../../shared/calendar/google/policy'
import type { ConnectError, GoogleAccess, GoogleAccount, GoogleCalendarChoice, GoogleCalendarRaw, SaveClientError } from '../../../shared/calendar/google/types'
import { isClientId } from '../../../shared/calendar/google/wizard'
import { CALENDAR_COLORS, MAX_ENABLED_CALENDARS, type CalendarEntry } from '../../../shared/calendar/types'
import { failureOf, type GoogleCalendarApi } from './api'
import type { GoogleAuthPort } from './auth'

export interface GoogleAccountsDeps {
  auth: GoogleAuthPort
  api: GoogleCalendarApi
  registry(): CalendarEntry[]
  saveRegistry(list: CalendarEntry[]): void
  accounts(): GoogleAccount[]
  saveAccounts(accounts: GoogleAccount[]): void
  saveClientId(clientId: string): void
  newId(): string
  audit(event: AuditEvent): void
  /** An account is healthy again, or gone: its calendars forget the status and the notice (AC-3.3). */
  settled(accountId: string, calendarIds: string[]): void
  /** The cache of these calendars is stale. */
  dropCache(calendarIds: string[]): void
}

export type ConnectReply = { ok: true; account: GoogleAccount; calendars: GoogleCalendarChoice[]; sessionOnly?: true } | { ok: false; error: ConnectError }

const writable = (raw: GoogleCalendarRaw): boolean => raw.accessRole === 'owner' || raw.accessRole === 'writer'
const choiceOf = (raw: GoogleCalendarRaw, chosen: boolean): GoogleCalendarChoice => ({ remoteId: raw.id, name: (raw.summaryOverride || raw.summary || raw.id).slice(0, 80), primary: !!raw.primary, readOnly: !writable(raw), chosen })

export class GoogleAccountsService {
  constructor(private readonly deps: GoogleAccountsDeps) {}

  async saveClient(clientId: string, clientSecret: string): Promise<{ ok: true; sessionOnly?: true } | { ok: false; error: SaveClientError }> {
    const id = clientId.trim()
    if (!isClientId(id)) return this.refuse('google.client', 'malformed-id')
    if (!clientSecret.trim()) return this.refuse('google.client', 'empty-secret')
    // Both are valid: the secret goes in first and the id after, so a failure in between never leaves an id without its secret (AC-1.5).
    const stored = await this.deps.auth.saveClient(clientSecret.trim()).catch(() => null)
    if (!stored) return this.refuse('google.client', 'no-secure-storage')
    const { sessionOnly } = stored
    this.deps.saveClientId(id)
    this.deps.audit({ action: 'calendar.google.client', actor: 'user', outcome: 'ok' })
    return sessionOnly ? { ok: true, sessionOnly: true } : { ok: true }
  }

  private refuse<E extends SaveClientError>(action: string, error: E): { ok: false; error: E } {
    this.deps.audit({ action, actor: 'user', outcome: 'error', detail: { reason: error } })
    return { ok: false, error }
  }

  private entriesOf(account: string): CalendarEntry[] {
    return this.deps.registry().filter((entry) => entry.kind === 'google' && entry.account === account)
  }

  private enabledCount(): number {
    return this.deps.registry().filter((entry) => entry.enabled).length
  }

  private async list(account: GoogleAccount): Promise<{ ok: true; raw: GoogleCalendarRaw[] } | { ok: false; error: ConnectError }> {
    const token = await this.deps.auth.accessToken(account)
    if (!token.ok) return { ok: false, error: token.reason === 'network' ? 'offline' : 'error' }
    try {
      return { ok: true, raw: await this.deps.api.listCalendars(token.token) }
    } catch (error) {
      return { ok: false, error: failureOf(error) === 'network' ? 'offline' : 'error' }
    }
  }

  /** The sign-in the person asked for: a new account, or `reconnect` of an existing one (optionally upgrading its access, AC-2.7). */
  async connect(wanted: GoogleAccess | undefined, reconnect?: string): Promise<ConnectReply> {
    const existing = reconnect ? this.deps.accounts().find((a) => a.id === reconnect) : undefined
    if (reconnect && !existing) return { ok: false, error: 'error' }
    const access: GoogleAccess = wanted ?? existing?.access ?? 'read'
    const signed = await this.deps.auth.connect({ access, loginHint: existing?.address })
    if (!signed.ok) {
      this.deps.audit({ action: 'calendar.google.connect', actor: 'user', outcome: 'error', detail: { reason: signed.error } })
      return signed
    }
    // Until the address is known nothing is stored: the first read decides whose tokens these are.
    let raw: GoogleCalendarRaw[]
    try {
      raw = await this.deps.api.listCalendars(signed.accessToken)
    } catch (error) {
      return { ok: false, error: failureOf(error) === 'network' ? 'offline' : 'error' }
    }
    const address = (raw.find((c) => c.primary) ?? raw.find((c) => c.accessRole === 'owner' && c.id.includes('@')))?.id.toLowerCase()
    if (!address) return { ok: false, error: 'error' }
    const accounts = this.deps.accounts()
    if (existing) {
      if (existing.address.toLowerCase() !== address) return { ok: false, error: 'wrong-account' }
    } else {
      const verdict = canAddAccount(accounts, address, this.enabledCount(), 0)
      if (verdict !== 'ok') return { ok: false, error: verdict }
    }
    const sealed = await this.deps.auth.storeTokens(address, { refreshToken: signed.refreshToken, accessToken: signed.accessToken, expiresAt: signed.expiresAt }).catch(() => null)
    if (sealed === null) {
      this.deps.audit({ action: 'calendar.google.connect', actor: 'user', outcome: 'error', detail: { reason: 'no-secure-storage' } })
      return { ok: false, error: 'no-secure-storage' }
    }
    const account: GoogleAccount = existing ? { ...existing, access } : { id: this.deps.newId(), address, access }
    this.deps.saveAccounts(existing ? accounts.map((a) => (a.id === account.id ? account : a)) : [...accounts, account])
    this.sync(account, raw)
    this.deps.settled(account.id, this.entriesOf(account.id).map((e) => e.id))
    this.deps.audit({ action: 'calendar.google.connect', actor: 'user', target: account.id, outcome: 'ok', detail: { access, reconnect: !!existing } })
    const chosen = new Set(this.entriesOf(account.id).map((e) => e.remoteId))
    return { ok: true, account, calendars: raw.map((c) => choiceOf(c, chosen.has(c.id))), ...(sealed ? {} : { sessionOnly: true as const }) }
  }

  /** Keeps what is already chosen but follows Google's own read-only flag and the account's access (the person may have changed either). */
  private sync(account: GoogleAccount, raw: GoogleCalendarRaw[]): void {
    const byId = new Map(raw.map((c) => [c.id, c]))
    this.deps.saveRegistry(
      this.deps.registry().map((entry) => {
        if (entry.kind !== 'google' || entry.account !== account.id) return entry
        const remote = entry.remoteId ? byId.get(entry.remoteId) : undefined
        return remote ? { ...entry, readOnly: account.access !== 'edit' || !writable(remote) } : entry
      })
    )
  }

  /** The connect step's last move: the calendars the person ticked become calendars of Alma (Q14). Never switches one off. */
  async choose(accountId: string, picks: { remoteId: string; label?: string }[]): Promise<{ ok: true } | { ok: false; error: 'unknown' | 'ceiling' | 'offline' | 'error' }> {
    const account = this.deps.accounts().find((a) => a.id === accountId)
    if (!account) return { ok: false, error: 'unknown' }
    const listed = await this.list(account)
    if (!listed.ok) return { ok: false, error: listed.error === 'offline' ? 'offline' : 'error' }
    const byId = new Map(listed.raw.map((c) => [c.id, c]))
    const registry = this.deps.registry()
    const next = [...registry]
    let enabled = this.enabledCount()
    for (const pick of picks) {
      const remote = byId.get(pick.remoteId)
      if (!remote) continue
      const index = next.findIndex((e) => e.kind === 'google' && e.account === accountId && e.remoteId === pick.remoteId)
      if (index >= 0) {
        if (!next[index].enabled) {
          if (enabled >= MAX_ENABLED_CALENDARS) return { ok: false, error: 'ceiling' }
          enabled++
          next[index] = { ...next[index], enabled: true }
        }
        continue
      }
      if (enabled >= MAX_ENABLED_CALENDARS) return { ok: false, error: 'ceiling' }
      enabled++
      const label = (pick.label?.trim() || choiceOf(remote, false).name).slice(0, 80)
      next.push({ id: this.deps.newId(), kind: 'google', label, color: CALENDAR_COLORS[next.length % CALENDAR_COLORS.length], enabled: true, readOnly: account.access !== 'edit' || !writable(remote), account: accountId, remoteId: pick.remoteId })
    }
    this.deps.saveRegistry(next)
    this.deps.audit({ action: 'calendar.google.choose', actor: 'user', target: accountId, outcome: 'ok', detail: { picks: picks.length } })
    return { ok: true }
  }

  /** «Refresh the list» (AC-2.6): re-reads the account's calendars without a sign-in and changes none of the chosen ones. */
  async refreshList(accountId: string): Promise<{ ok: true; calendars: GoogleCalendarChoice[] } | { ok: false; error: 'unknown' | 'offline' | 'error' | 'needs-reconnect' }> {
    const account = this.deps.accounts().find((a) => a.id === accountId)
    if (!account) return { ok: false, error: 'unknown' }
    const token = await this.deps.auth.accessToken(account)
    if (!token.ok) return { ok: false, error: token.reason === 'invalid_grant' ? 'needs-reconnect' : token.reason === 'network' ? 'offline' : 'error' }
    let raw: GoogleCalendarRaw[]
    try {
      raw = await this.deps.api.listCalendars(token.token)
    } catch (error) {
      return { ok: false, error: failureOf(error) === 'network' ? 'offline' : 'error' }
    }
    this.sync(account, raw)
    const chosen = new Set(this.entriesOf(accountId).map((e) => e.remoteId))
    return { ok: true, calendars: raw.map((c) => choiceOf(c, chosen.has(c.id))) }
  }

  /** AC-3.1: local deletion always happens; Google is asked to revoke, best effort. The client id and secret stay. */
  async disconnect(accountId: string): Promise<{ ok: true; revoked: 'revoked' | 'local-only' } | { ok: false }> {
    const account = this.deps.accounts().find((a) => a.id === accountId)
    if (!account) return { ok: false }
    const revoked = await this.deps.auth.revoke(account)
    await this.deps.auth.forget(account.address)
    const gone = this.entriesOf(accountId).map((e) => e.id)
    this.deps.saveRegistry(this.deps.registry().filter((e) => !gone.includes(e.id)))
    this.deps.saveAccounts(this.deps.accounts().filter((a) => a.id !== accountId))
    this.deps.dropCache(gone)
    this.deps.settled(accountId, gone)
    this.deps.audit({ action: 'calendar.google.disconnect', actor: 'user', target: accountId, outcome: 'ok', detail: { revoked: revoked === 'revoked' } })
    return { ok: true, revoked }
  }

  /** Removing the last calendar of an account disconnects it (AC-3.1). Call after the calendar was removed. */
  async afterRemove(removed: CalendarEntry | undefined): Promise<void> {
    if (removed?.kind === 'google' && removed.account && this.entriesOf(removed.account).length === 0) await this.disconnect(removed.account)
  }
}
