import { addressKey, canAdd, isFetchableCalendarUrl } from '../../shared/calendar/address'
import { toModelEvent, mergeEvents, type ModelEvent, type RawEvent } from '../../shared/calendar/events'
import type { ListResult } from '../../shared/calendar/format'
import { nextAccountStatus } from '../../shared/calendar/google/status'
import { nextStatus } from '../../shared/calendar/status'
import { CACHE_MS, CALENDAR_COLORS, MAX_ENABLED_CALENDARS, MAX_EVENTS, type CalendarAddError, type CalendarColor, type CalendarEntry, type CalendarStatus, type CalendarView } from '../../shared/calendar/types'
import type { AuditEvent } from '../../shared/audit'
import type { CalendarSource } from './source-ical'

/** The sealed store of spec 051 as this service uses it. `persistent` is false when nothing can be sealed (AC-6.1). */
export interface CalendarCredentialPort {
  get(slot: string): Promise<string | null>
  set(slot: string, value: string): Promise<void>
  delete(slot: string): Promise<void>
  persistent(): Promise<boolean>
}

export interface CalendarServiceDeps {
  registry(): CalendarEntry[]
  saveRegistry(list: CalendarEntry[]): void
  credentials: CalendarCredentialPort
  /** Spec 053: the Google source needs no address (its tokens are sealed by the accounts), so it only reads. */
  sources: { ical: CalendarSource; google?: Pick<CalendarSource, 'fetch'> }
  now(): Date
  /** The PC's current IANA zone (BR-14). */
  zone(): string
  newId(): string
  /** Spec 053: the signed-in accounts, only to show their address in the list. */
  googleAccounts?(): { id: string; address: string; access?: string }[]
  audit(event: AuditEvent): void
}

export type AddResult = { ok: true; id: string; /** Set when nothing could be sealed: the address lives until Alma closes. */ sessionOnly?: true } | { ok: false; error: CalendarAddError }
export type UpdateResult = { ok: true } | { ok: false; error: 'unknown' | 'label' | 'ceiling' }

export interface EventsOptions {
  /** Ids or labels; omitted means every enabled calendar. */
  calendars?: string[]
}

const MAX_CACHED_RANGES = 8
// The slot needs no origin: the address is the secret, and the id alone must find it again.
const slotOf = (id: string): string => `ical:${id}@feed`

export class CalendarService {
  private readonly status = new Map<string, { status: CalendarStatus; fetchedAt?: number }>()
  /** Memory only (BR-15): `${id}|${from}|${to}` to the parsed events. */
  private readonly cache = new Map<string, { at: number; fetchedAt: number; events: RawEvent[] }>()

  constructor(private readonly deps: CalendarServiceDeps) {}

  zone(): string {
    return this.deps.zone()
  }

  list(): CalendarView[] {
    const accounts = this.deps.googleAccounts?.() ?? []
    return this.deps.registry().map((entry) => ({ ...entry, ...(entry.account ? { accountAddress: accounts.find((a) => a.id === entry.account)?.address } : {}), status: this.status.get(entry.id)?.status ?? 'ok', ...(this.status.get(entry.id)?.fetchedAt ? { fetchedAt: this.status.get(entry.id)?.fetchedAt } : {}) }))
  }

  private async address(id: string): Promise<string | null> {
    try {
      const raw = await this.deps.credentials.get(slotOf(id))
      const parsed: unknown = raw ? JSON.parse(raw) : null
      return parsed && typeof parsed === 'object' && typeof (parsed as { address?: unknown }).address === 'string' ? (parsed as { address: string }).address : null
    } catch {
      return null
    }
  }

  /** Checks an address typed by the person and returns its key, or why it cannot be used. `except` is the calendar being re-addressed. */
  private async accept(address: string, except?: string): Promise<{ ok: true; key: string } | { ok: false; error: CalendarAddError }> {
    const checked = isFetchableCalendarUrl(address)
    if (!checked.ok) return { ok: false, error: checked.error }
    const key = addressKey(checked.url)
    const others = this.deps.registry().filter((entry) => entry.id !== except)
    const keys: string[] = []
    for (const entry of others) {
      const other = await this.address(entry.id)
      const parsed = other ? isFetchableCalendarUrl(other) : null
      if (parsed?.ok) keys.push(addressKey(parsed.url))
    }
    const verdict = canAdd(others, key, keys)
    return verdict === 'ok' ? { ok: true, key } : { ok: false, error: verdict }
  }

  private async seal(id: string, address: string): Promise<boolean> {
    await this.deps.credentials.set(slotOf(id), JSON.stringify({ address }))
    return this.deps.credentials.persistent()
  }

  async add(input: { address: string; label?: string }): Promise<AddResult> {
    const accepted = await this.accept(input.address)
    if (!accepted.ok) return this.refuse('calendar.add', accepted.error)
    const probe = await this.deps.sources.ical.probe(input.address.trim())
    if (!probe.ok) return this.refuse('calendar.add', probe.error)
    const id = this.deps.newId()
    const url = new URL(input.address.trim())
    const label = (input.label?.trim() || probe.name?.trim() || url.hostname).slice(0, 80)
    const sealed = await this.seal(id, input.address.trim()).catch(() => null)
    if (sealed === null) return this.refuse('calendar.add', 'no-secure-storage')
    const list = this.deps.registry()
    const color: CalendarColor = CALENDAR_COLORS[list.length % CALENDAR_COLORS.length]
    this.deps.saveRegistry([...list, { id, kind: 'ical', label, color, enabled: true, readOnly: true }])
    this.status.set(id, { status: 'ok' })
    this.deps.audit({ action: 'calendar.add', actor: 'user', target: id, outcome: 'ok', detail: { kind: 'ical' } })
    return sealed ? { ok: true, id } : { ok: true, id, sessionOnly: true }
  }

  async replaceAddress(id: string, address: string): Promise<AddResult> {
    if (!this.deps.registry().some((entry) => entry.id === id)) return { ok: false, error: 'not-a-calendar' }
    const accepted = await this.accept(address, id)
    if (!accepted.ok) return this.refuse('calendar.replace', accepted.error)
    const probe = await this.deps.sources.ical.probe(address.trim())
    if (!probe.ok) return this.refuse('calendar.replace', probe.error)
    const sealed = await this.seal(id, address.trim()).catch(() => null)
    if (sealed === null) return this.refuse('calendar.replace', 'no-secure-storage')
    this.dropCache(id)
    this.status.set(id, { status: 'ok' })
    this.deps.audit({ action: 'calendar.replace', actor: 'user', target: id, outcome: 'ok' })
    return sealed ? { ok: true, id } : { ok: true, id, sessionOnly: true }
  }

  update(id: string, patch: { label?: string; color?: CalendarColor; enabled?: boolean }): UpdateResult {
    const list = this.deps.registry()
    const current = list.find((entry) => entry.id === id)
    if (!current) return { ok: false, error: 'unknown' }
    const label = patch.label === undefined ? current.label : patch.label.trim().slice(0, 80)
    if (!label) return { ok: false, error: 'label' }
    const enabled = patch.enabled ?? current.enabled
    if (enabled && !current.enabled && list.filter((entry) => entry.enabled).length >= MAX_ENABLED_CALENDARS) return { ok: false, error: 'ceiling' }
    const color = patch.color && CALENDAR_COLORS.includes(patch.color) ? patch.color : current.color
    this.deps.saveRegistry(list.map((entry) => (entry.id === id ? { ...entry, label, color, enabled } : entry)))
    if (!enabled) this.dropCache(id)
    this.deps.audit({ action: 'calendar.update', actor: 'user', target: id, outcome: 'ok', detail: { enabled } })
    return { ok: true }
  }

  async remove(id: string): Promise<void> {
    await this.deps.credentials.delete(slotOf(id))
    this.dropCache(id)
    this.status.delete(id)
    this.deps.saveRegistry(this.deps.registry().filter((entry) => entry.id !== id))
    this.deps.audit({ action: 'calendar.remove', actor: 'user', target: id, outcome: 'ok' })
  }

  /** Called at quit and when the source is switched off: nothing of the feeds survives in memory. */
  dispose(): void {
    this.cache.clear()
  }

  /** A Google account was reconnected or removed: its calendars forget a failed status and their cache (spec 053 AC-3.3). */
  settle(ids: string[]): void {
    for (const id of ids) {
      this.status.delete(id)
      this.dropCache(id)
    }
  }

  /** A write changed this calendar: what was read from it is stale (spec 053 AC-5.2). */
  invalidate(id: string): void {
    this.dropCache(id)
  }

  private dropCache(id: string): void {
    for (const key of [...this.cache.keys()]) if (key.startsWith(`${id}|`)) this.cache.delete(key)
  }

  private refuse(action: string, error: CalendarAddError): { ok: false; error: CalendarAddError } {
    this.deps.audit({ action, actor: 'user', outcome: 'error', detail: { reason: error } })
    return { ok: false, error }
  }

  /** Enabled calendars only (AC-2.2, BR-6). A calendar that fails is reported by label and the others still return (AC-3.4). */
  async eventsBetween(range: { from: Date; to: Date }, opts: EventsOptions = {}, signal: AbortSignal = new AbortController().signal): Promise<ListResult> {
    const all = this.deps.registry()
    const wanted = opts.calendars?.map((name) => name.trim().toLowerCase())
    const considered = all.filter((entry) => entry.enabled && (!wanted?.length || wanted.includes(entry.id.toLowerCase()) || wanted.includes(entry.label.toLowerCase())))
    const zone = this.deps.zone()
    const settled = await Promise.all(considered.map((entry) => this.read(entry, range, signal)))
    const failures: ListResult['failures'] = []
    const sources: ListResult['sources'] = []
    const groups: { label: string; events: ModelEvent[] }[] = []
    settled.forEach((outcome, index) => {
      const entry = considered[index]
      if (!outcome.ok) {
        failures.push({ label: entry.label, reason: outcome.reason })
        return
      }
      const access = this.deps.googleAccounts?.().find((a) => a.id === entry.account)?.access
      sources.push({ label: entry.label, kind: entry.kind, fetchedAt: outcome.fetchedAt, editable: entry.kind === 'google' && !entry.readOnly && access === 'edit' })
      groups.push({ label: entry.label, events: outcome.events.flatMap((raw) => toModelEvent(raw, entry.label, zone) ?? []) })
    })
    const merged = mergeEvents(groups, MAX_EVENTS, zone)
    return { events: merged.events, truncated: merged.truncated, failures, sources, calendarsConnected: all.length, calendarsConsidered: considered.length }
  }

  private async read(entry: CalendarEntry, range: { from: Date; to: Date }, signal: AbortSignal): Promise<{ ok: true; events: RawEvent[]; fetchedAt: number } | { ok: false; reason: 'offline' | 'error' | 'needs-reconnect' }> {
    const key = `${entry.id}|${range.from.getTime()}|${range.to.getTime()}`
    const now = this.deps.now().getTime()
    const hit = this.cache.get(key)
    if (hit && now - hit.at < CACHE_MS) return { ok: true, events: hit.events, fetchedAt: hit.fetchedAt }
    // An iCal calendar with no address (a session-only one that did not survive a restart) needs the person to give it again.
    const address = entry.kind === 'google' ? '' : await this.address(entry.id)
    const source = this.deps.sources[entry.kind]
    const outcome = address !== null && source ? await source.fetch(entry, address, range, signal) : ({ ok: false, reason: 'error' } as const)
    const prev = this.status.get(entry.id)?.status ?? 'ok'
    if (outcome.ok) {
      this.status.set(entry.id, { status: nextStatus(prev, { ok: true }), fetchedAt: outcome.fetchedAt })
      this.cache.set(key, { at: now, fetchedAt: outcome.fetchedAt, events: outcome.events })
      while (this.cache.size > MAX_CACHED_RANGES * Math.max(1, this.deps.registry().length)) this.cache.delete(this.cache.keys().next().value as string)
      return { ok: true, events: outcome.events, fetchedAt: outcome.fetchedAt }
    }
    // The person cancelled the run: that says nothing about the calendar, so its status stays as it was (AC-6.3).
    if (signal.aborted) return { ok: false, reason: outcome.reason }
    const next =
      entry.kind === 'google'
        ? nextAccountStatus(prev, { ok: false, reason: outcome.reason === 'needs-reconnect' ? 'invalid_grant' : outcome.reason === 'offline' ? 'network' : 'error' })
        : nextStatus(prev, { ok: false, reason: outcome.reason === 'needs-reconnect' ? 'error' : outcome.reason })
    this.status.set(entry.id, { status: next, fetchedAt: this.status.get(entry.id)?.fetchedAt })
    return { ok: false, reason: outcome.reason }
  }
}
