import { describe, expect, it } from 'vitest'
import { cardOfCreate, cardOfDelete, cardOfUpdate } from '../src/shared/calendar/google/card'
import { EventInputSchema, EventPatchSchema, fromGoogleEvent, idempotencyKey, toGoogleBody } from '../src/shared/calendar/google/event'
import { canAddAccount, googleToolsAllowed, writeTarget } from '../src/shared/calendar/google/policy'
import { authorizationUrl, GOOGLE_SCOPES, scopesFor } from '../src/shared/calendar/google/scopes'
import { nextAccountStatus, shouldNotifyReconnect } from '../src/shared/calendar/google/status'
import { GOOGLE_GUIDE, isClientId } from '../src/shared/calendar/google/wizard'
import type { GoogleAccount } from '../src/shared/calendar/google/types'
import type { GoogleEventRaw } from '../src/shared/calendar/google/types'
import { toModelEvent } from '../src/shared/calendar/events'
import type { CalendarEntry } from '../src/shared/calendar/types'

const ZONE = 'Europe/Berlin'
const account = (over: Partial<GoogleAccount> = {}): GoogleAccount => ({ id: 'a1', address: 'ana@example.com', access: 'edit', ...over })
const entry = (over: Partial<CalendarEntry> = {}): CalendarEntry => ({ id: 'c1', kind: 'google', label: 'Work', color: 'accent', enabled: true, readOnly: false, account: 'a1', remoteId: 'primary', ...over })

describe('scopes and sign-in address', () => {
  it('AC-2.4 (053) scopes per access: read is calendar.readonly only, edit adds calendar.events, never gmail or the full calendar scope', () => {
    expect(scopesFor('read')).toEqual(['https://www.googleapis.com/auth/calendar.readonly'])
    expect(scopesFor('edit')).toEqual(['https://www.googleapis.com/auth/calendar.readonly', 'https://www.googleapis.com/auth/calendar.events'])
    for (const scope of [...GOOGLE_SCOPES.read, ...GOOGLE_SCOPES.edit]) {
      expect(scope).not.toMatch(/gmail|mail\.google/)
      expect(scope).not.toBe('https://www.googleapis.com/auth/calendar')
    }
  })

  it('AC-2.1 (053) the authorization URL has PKCE S256, access_type offline, prompt consent, state and the loopback redirect', () => {
    const url = new URL(authorizationUrl({ clientId: 'id.apps.googleusercontent.com', redirectUrl: 'http://127.0.0.1:5000/oauth/callback', state: 's1', challenge: 'ch', access: 'read', loginHint: 'ana@example.com' }))
    expect(url.origin + url.pathname).toBe('https://accounts.google.com/o/oauth2/v2/auth')
    const q = url.searchParams
    expect(q.get('response_type')).toBe('code')
    expect(q.get('code_challenge_method')).toBe('S256')
    expect(q.get('code_challenge')).toBe('ch')
    expect(q.get('access_type')).toBe('offline')
    expect(q.get('prompt')).toBe('consent')
    expect(q.get('state')).toBe('s1')
    expect(q.get('redirect_uri')).toBe('http://127.0.0.1:5000/oauth/callback')
    expect(q.get('scope')).toContain('calendar.readonly')
    // the account's address comes from its primary calendar: no openid or email scope is asked
    expect(q.get('scope')).not.toMatch(/openid|email|profile/)
    expect(q.get('login_hint')).toBe('ana@example.com')
  })
})

describe('who may write where', () => {
  it('AC-5.3 (053) writeTarget names not-named, disabled, read-only-calendar, read-only-account, not-google', () => {
    const accounts = [account(), account({ id: 'a2', access: 'read' })]
    expect(writeTarget(undefined, accounts)).toEqual({ ok: false, reason: 'not-named' })
    expect(writeTarget(entry({ enabled: false }), accounts)).toEqual({ ok: false, reason: 'disabled' })
    expect(writeTarget(entry({ kind: 'ical', account: undefined }), accounts)).toEqual({ ok: false, reason: 'not-google' })
    expect(writeTarget(entry({ account: 'a2' }), accounts)).toEqual({ ok: false, reason: 'read-only-account' })
    expect(writeTarget(entry({ account: 'gone' }), accounts)).toEqual({ ok: false, reason: 'read-only-account' })
    expect(writeTarget(entry({ readOnly: true }), accounts)).toEqual({ ok: false, reason: 'read-only-calendar' })
    expect(writeTarget(entry(), accounts)).toEqual({ ok: true })
  })

  it("AC-5.9 (053) googleToolsAllowed is true only for the owner's own agent in a desktop, attended conversation", () => {
    const base = { companyAgent: false, subagent: false, contact: false, channel: undefined, unattended: false }
    expect(googleToolsAllowed(base)).toBe(true)
    for (const channel of ['voice', 'whatsapp', 'telegram', 'remote', 'company'] as const) expect(googleToolsAllowed({ ...base, channel }), channel).toBe(false)
    expect(googleToolsAllowed({ ...base, companyAgent: true })).toBe(false)
    expect(googleToolsAllowed({ ...base, subagent: true })).toBe(false)
    expect(googleToolsAllowed({ ...base, unattended: true })).toBe(false)
    expect(googleToolsAllowed({ ...base, contact: true })).toBe(false)
  })

  it('AC-2.3 (053) canAddAccount refuses the same address in any case and the 51st enabled calendar counting both kinds', () => {
    expect(canAddAccount([account()], 'ANA@Example.com', 0, 1)).toBe('duplicate')
    expect(canAddAccount([account()], 'bo@example.com', 0, 1)).toBe('ok')
    expect(canAddAccount([], 'bo@example.com', 49, 1)).toBe('ok')
    expect(canAddAccount([], 'bo@example.com', 49, 2)).toBe('ceiling')
    expect(canAddAccount([], 'bo@example.com', 50, 1)).toBe('ceiling')
  })
})

describe('status', () => {
  it('AC-3.2 (053) invalid_grant is needs-reconnect and a network error is offline, tokens kept', () => {
    expect(nextAccountStatus('ok', { ok: false, reason: 'invalid_grant' })).toBe('needs-reconnect')
    expect(nextAccountStatus('offline', { ok: false, reason: 'invalid_grant' })).toBe('needs-reconnect')
    expect(nextAccountStatus('ok', { ok: false, reason: 'network' })).toBe('offline')
    // being offline says nothing about a revoked grant
    expect(nextAccountStatus('needs-reconnect', { ok: false, reason: 'network' })).toBe('needs-reconnect')
    expect(nextAccountStatus('ok', { ok: false, reason: 'forbidden' })).toBe('error')
    expect(nextAccountStatus('ok', { ok: false, reason: 'error' })).toBe('error')
    expect(nextAccountStatus('needs-reconnect', { ok: true })).toBe('ok')
  })

  it('AC-3.4 (053) a network failure after an error stays an error until a good call', () => {
    expect(nextAccountStatus('error', { ok: false, reason: 'network' })).toBe('error')
    expect(nextAccountStatus('offline', { ok: true })).toBe('ok')
  })

  it('AC-3.2 (053) one notice per account until reconnect or removal', () => {
    expect(shouldNotifyReconnect(new Set(), 'a1')).toBe(true)
    expect(shouldNotifyReconnect(new Set(['a1']), 'a1')).toBe(false)
    expect(shouldNotifyReconnect(new Set(['a1']), 'a2')).toBe(true)
  })
})

describe('event input', () => {
  const ok = { calendar: 'Work', title: 'Dentist', start: '2026-03-10T09:00', end: '2026-03-10T10:00' }

  it('AC-5.5 (053) EventInputSchema refuses a missing title, end before start, a date that does not exist, any attendees, reminders or conference key', () => {
    expect(EventInputSchema.safeParse(ok).success).toBe(true)
    expect(EventInputSchema.safeParse({ ...ok, allDay: false, location: 'Clinic' }).success).toBe(true)
    expect(EventInputSchema.safeParse({ ...ok, start: '2026-03-10', end: '2026-03-12', allDay: true }).success).toBe(true)
    const bad = [
      { ...ok, title: '' },
      { ...ok, title: '   ' },
      { calendar: 'Work', start: ok.start, end: ok.end },
      { ...ok, end: '2026-03-10T08:00' },
      { ...ok, end: ok.start },
      { ...ok, start: '2026-02-30T09:00', end: '2026-03-01T09:00' },
      { ...ok, start: '2026-03-10', end: '2026-03-09' },
      { ...ok, start: 'tomorrow' },
      { ...ok, start: '2026-03-10T09:00Z', end: '2026-03-10T10:00' },
      { ...ok, allDay: true },
      { ...ok, calendar: '' },
      { ...ok, attendees: [{ email: 'x@example.com' }] },
      { ...ok, reminders: { useDefault: false } },
      { ...ok, conferenceData: {} },
      { ...ok, attachments: [] }
    ]
    for (const input of bad) expect(EventInputSchema.safeParse(input).success, JSON.stringify(input)).toBe(false)
  })

  it('AC-5.5 (053) EventPatchSchema needs an event and at least one change and keeps the same refusals', () => {
    const base = { calendar: 'Work', eventId: 'abc123' }
    expect(EventPatchSchema.safeParse({ ...base, title: 'New' }).success).toBe(true)
    expect(EventPatchSchema.safeParse({ ...base, title: 'New', scope: 'series' }).success).toBe(true)
    for (const input of [base, { ...base, eventId: '' }, { ...base, title: '' }, { ...base, scope: 'all' }, { ...base, start: '2026-03-10T10:00', end: '2026-03-10T09:00' }, { ...base, title: 'x', attendees: [] }]) {
      expect(EventPatchSchema.safeParse(input).success, JSON.stringify(input)).toBe(false)
    }
  })

  it('AC-5.5 (053) toGoogleBody has no attendees, sends the zone and makes an all-day end exclusive', () => {
    const timed = toGoogleBody(EventInputSchema.parse({ ...ok, location: 'Clinic' }), ZONE)
    expect(timed).toEqual({ summary: 'Dentist', location: 'Clinic', start: { dateTime: '2026-03-10T09:00:00', timeZone: ZONE }, end: { dateTime: '2026-03-10T10:00:00', timeZone: ZONE } })
    const day = toGoogleBody(EventInputSchema.parse({ calendar: 'Work', title: 'Trip', start: '2026-03-10', end: '2026-03-12', allDay: true }), ZONE)
    expect(day.start).toEqual({ date: '2026-03-10' })
    expect(day.end).toEqual({ date: '2026-03-13' })
    expect(Object.keys(timed)).not.toContain('attendees')
  })
})

describe('google events', () => {
  const timed: GoogleEventRaw = { id: 'e1', status: 'confirmed', summary: 'Dentist', start: { dateTime: '2026-03-10T09:00:00+01:00', timeZone: ZONE }, end: { dateTime: '2026-03-10T10:00:00+01:00', timeZone: ZONE } }

  it('AC-4.1 (053) fromGoogleEvent: cancelled is dropped, all-day stays a date, timed keeps the zone', () => {
    expect(fromGoogleEvent({ ...timed, status: 'cancelled' }, ZONE)).toBeNull()
    const day = fromGoogleEvent({ id: 'd1', summary: 'Holiday', start: { date: '2026-03-10' }, end: { date: '2026-03-11' } }, ZONE)
    expect(day).toMatchObject({ start: { kind: 'date', date: '2026-03-10' }, end: { kind: 'date', date: '2026-03-11' }, status: 'confirmed' })
    const model = toModelEvent(day!, 'Work', ZONE)
    expect(model).toMatchObject({ allDay: true, start: '2026-03-10', end: '2026-03-10' })
    const t = fromGoogleEvent(timed, 'UTC')
    expect(t).toMatchObject({ uid: 'e1', title: 'Dentist', start: { kind: 'instant', iso: '2026-03-10T08:00:00.000Z' }, end: { kind: 'instant', iso: '2026-03-10T09:00:00.000Z' }, zone: ZONE, recurring: false, busy: true })
    expect(fromGoogleEvent({ ...timed, recurringEventId: 'series', transparency: 'transparent' }, ZONE)).toMatchObject({ recurring: true, busy: false })
    expect(fromGoogleEvent({ id: 'x', start: { dateTime: '2026-03-10T09:00:00+01:00' }, end: { dateTime: '2026-03-10T10:00:00+01:00' } }, ZONE)).toMatchObject({ title: '' })
    expect(fromGoogleEvent({ id: 'x' }, ZONE)).toBeNull()
  })

  it('AC-4.2 (053) a private or confidential event is "Private event" with times only', () => {
    for (const visibility of ['private', 'confidential'] as const) {
      const raw = fromGoogleEvent({ ...timed, visibility, summary: 'Secret therapy', location: 'Home', description: 'notes', attendees: [{ email: 'x@y.z' }], hangoutLink: 'https://meet.google.com/x', attachments: [{}] } as never, ZONE)!
      expect(raw.private).toBe(true)
      const model = toModelEvent(raw, 'Work', ZONE)!
      expect(model.title).toBe('Private event')
      expect(JSON.stringify(model)).not.toMatch(/therapy|Home|notes|x@y\.z|meet\.google/)
    }
    expect(fromGoogleEvent({ ...timed, visibility: 'public' }, ZONE)?.private).toBe(false)
  })

  it('AC-5.6 (053) idempotencyKey is stable for the same call and valid as a Google event id', () => {
    const call = { callId: 'toolu_1', calendar: 'Work', title: 'Dentist', start: '2026-03-10T09:00' }
    const key = idempotencyKey(call)
    expect(idempotencyKey({ ...call })).toBe(key)
    expect(key).toMatch(/^[a-v0-9]{5,1024}$/)
    expect(idempotencyKey({ ...call, callId: 'toolu_2' })).not.toBe(key)
    expect(idempotencyKey({ ...call, title: 'Other' })).not.toBe(key)
    expect(idempotencyKey({ ...call, start: '2026-03-11T09:00' })).not.toBe(key)
  })
})

describe('cards', () => {
  const input = EventInputSchema.parse({ calendar: 'Work', title: 'Dentist', start: '2026-03-10T09:00', end: '2026-03-10T10:00', location: 'Clinic' })
  const before = toModelEvent({ uid: 'e1', title: 'Dentist', start: { kind: 'instant', iso: '2026-03-10T08:00:00.000Z' }, end: { kind: 'instant', iso: '2026-03-10T09:00:00.000Z' }, status: 'confirmed', private: false, recurring: false, busy: true, location: 'Clinic' }, 'Work', ZONE)!

  it('AC-5.1 (053) the create card lists calendar, title, start and end in the person\'s zone, location', () => {
    const card = cardOfCreate(input, 'Work', ZONE)
    expect(card).toMatchObject({ action: 'create', calendar: 'Work', title: 'Dentist' })
    expect(card.rows).toEqual([
      { field: 'title', after: 'Dentist' },
      { field: 'start', after: `2026-03-10 09:00 (${ZONE})` },
      { field: 'end', after: `2026-03-10 10:00 (${ZONE})` },
      { field: 'location', after: 'Clinic' }
    ])
    expect(cardOfCreate({ ...input, location: undefined }, 'Work', ZONE).rows.map((r) => r.field)).toEqual(['title', 'start', 'end'])
    expect(cardOfCreate({ ...input, start: '2026-03-10T09:00+02:00', end: '2026-03-10T10:00+02:00' }, 'Work', ZONE).rows[1].after).toBe(`2026-03-10 08:00 (${ZONE})`)
  })

  it('AC-5.4 (053) the update card shows each changed field old to new and a recurring event says occurrence or series, default occurrence', () => {
    const patch = EventPatchSchema.parse({ calendar: 'Work', eventId: 'e1', title: 'Dentist 2', start: '2026-03-10T10:00', end: '2026-03-10T11:00' })
    const card = cardOfUpdate(before, patch, 'Work', ZONE)
    expect(card.action).toBe('update')
    expect(card.rows).toEqual([
      { field: 'title', before: 'Dentist', after: 'Dentist 2' },
      { field: 'start', before: `2026-03-10 09:00 (${ZONE})`, after: `2026-03-10 10:00 (${ZONE})` },
      { field: 'end', before: `2026-03-10 10:00 (${ZONE})`, after: `2026-03-10 11:00 (${ZONE})` }
    ])
    expect(card.recurring).toBeUndefined()
    const same = cardOfUpdate(before, EventPatchSchema.parse({ calendar: 'Work', eventId: 'e1', title: 'Dentist', location: 'Home' }), 'Work', ZONE)
    expect(same.rows).toEqual([{ field: 'location', before: 'Clinic', after: 'Home' }])
    const series = { ...before, recurring: true }
    expect(cardOfUpdate(series, patch, 'Work', ZONE).recurring).toEqual({ scope: 'occurrence' })
    expect(cardOfUpdate(series, { ...patch, scope: 'series' }, 'Work', ZONE).recurring).toEqual({ scope: 'series' })
  })

  it('AC-5.4 (053) the delete card names the event', () => {
    const card = cardOfDelete(before, 'Work', 'occurrence')
    expect(card).toMatchObject({ action: 'delete', calendar: 'Work', title: 'Dentist' })
    expect(card.rows.map((r) => r.field)).toEqual(['start', 'end', 'location'])
    expect(card.recurring).toBeUndefined()
    expect(cardOfDelete({ ...before, recurring: true }, 'Work', 'series').recurring).toEqual({ scope: 'series' })
  })
})

describe('wizard', () => {
  it('AC-1.4 (053) isClientId accepts a Google client id and refuses spaces, JSON and other text', () => {
    expect(isClientId('123456-abc.apps.googleusercontent.com')).toBe(true)
    expect(isClientId('  123456-abc.apps.googleusercontent.com  ')).toBe(true)
    for (const text of ['', 'abc', '123 456.apps.googleusercontent.com', '{"installed":{"client_id":"1.apps.googleusercontent.com"}}', 'https://x.apps.googleusercontent.com', '.apps.googleusercontent.com']) expect(isClientId(text), text).toBe(false)
  })

  it('AC-1.1 (053) the guide is data: an intro, the simpler way and one title/do/next per step', () => {
    expect(GOOGLE_GUIDE.steps.length).toBeGreaterThanOrEqual(6)
    for (const step of GOOGLE_GUIDE.steps) expect(Object.keys(step).sort()).toEqual(['do', 'next', 'title'])
  })
})
