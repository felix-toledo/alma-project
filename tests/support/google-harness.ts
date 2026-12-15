import type { AuditEvent } from '../../src/shared/audit'
import { defaultCalendarSettings, type CalendarSettings } from '../../src/shared/calendar/settings'
import type { GoogleAccount } from '../../src/shared/calendar/google/types'
import type { CalendarEntry } from '../../src/shared/calendar/types'
import { GoogleAccountsService } from '../../src/coordinator/calendar/google/accounts-service'
import { createGoogleCalendarApi } from '../../src/coordinator/calendar/google/api'
import { createGoogleAuth } from '../../src/coordinator/calendar/google/auth'
import type { CalendarCredentialPort } from '../../src/coordinator/calendar/service'
import { fakeOAuthHost } from './oauth-host'
import { googleFake, type GoogleFake } from './google-fake'

export interface GoogleHarness {
  fake: GoogleFake
  host: ReturnType<typeof fakeOAuthHost>
  settings: CalendarSettings
  clock: { now: number }
  persistent: { value: boolean }
  audits: AuditEvent[]
  settled: string[]
  dropped: string[]
  auth: ReturnType<typeof createGoogleAuth>
  api: ReturnType<typeof createGoogleCalendarApi>
  accounts: GoogleAccountsService
  /** Signs a fake account in and picks its primary calendar. */
  signIn(access?: 'read' | 'edit'): Promise<GoogleAccount>
}

export function googleHarness(over: { authorize?: NonNullable<Parameters<typeof fakeOAuthHost>[0]>['authorize'] } = {}): GoogleHarness {
  const fake = googleFake()
  const host = fakeOAuthHost({ authorize: over.authorize ?? (async () => ({ ok: true, code: 'code-1' })) })
  const persistent = { value: true }
  const h = { fake, host, settings: defaultCalendarSettings(), clock: { now: Date.parse('2026-03-10T12:00:00Z') }, persistent, audits: [] as AuditEvent[], settled: [] as string[], dropped: [] as string[] } as GoogleHarness
  let n = 0
  const credentials: CalendarCredentialPort = {
    get: async (slot) => host.slots.get(slot) ?? null,
    set: async (slot, value) => void host.slots.set(slot, value),
    delete: async (slot) => void host.slots.delete(slot),
    persistent: async () => persistent.value
  }
  h.auth = createGoogleAuth({ host, credentials, fetch: fake.fetch, clientId: () => h.settings.google.clientId, now: () => h.clock.now, newId: () => `login${++n}` })
  h.api = createGoogleCalendarApi({ fetch: fake.fetch })
  h.accounts = new GoogleAccountsService({
    auth: h.auth,
    api: h.api,
    registry: () => h.settings.list,
    saveRegistry: (list: CalendarEntry[]) => void (h.settings = { ...h.settings, list }),
    accounts: () => h.settings.google.accounts,
    saveAccounts: (accounts) => void (h.settings = { ...h.settings, google: { ...h.settings.google, accounts } }),
    saveClientId: (clientId) => void (h.settings = { ...h.settings, google: { ...h.settings.google, clientId } }),
    newId: () => `id${++n}`,
    audit: (event) => h.audits.push(event),
    settled: (account) => void h.settled.push(account),
    dropCache: (ids) => void h.dropped.push(...ids)
  })
  h.signIn = async (access = 'edit') => {
    await h.accounts.saveClient('123-abc.apps.googleusercontent.com', 'GOCSPX-SENTINEL-client-secret')
    const reply = await h.accounts.connect(access)
    if (!reply.ok) throw new Error(`sign-in failed: ${reply.error}`)
    await h.accounts.choose(reply.account.id, [{ remoteId: 'ana@example.com' }])
    return reply.account
  }
  return h
}

import { CalendarService } from '../../src/coordinator/calendar/service'
import { createGoogleSource } from '../../src/coordinator/calendar/google/source'
import type { CalendarSource } from '../../src/coordinator/calendar/source-ical'
import { raw } from './calendar'

export interface ServiceHarness extends GoogleHarness {
  service: CalendarService
  notices: GoogleAccount[]
  ical: { events: ReturnType<typeof raw>[] }
}

/** The real calendar service with a Google source over the fake Google and an iCal source answering canned events. */
export function googleServiceHarness(): ServiceHarness {
  const h = googleHarness() as ServiceHarness
  h.notices = []
  h.ical = { events: [raw({ uid: 'ical1', title: 'From the feed' })] }
  const ical: CalendarSource = { probe: async () => ({ ok: true }), fetch: async () => ({ ok: true, events: h.ical.events, fetchedAt: h.clock.now }) }
  h.service = new CalendarService({
    registry: () => h.settings.list,
    saveRegistry: (list) => void (h.settings = { ...h.settings, list }),
    credentials: { get: async (slot) => h.host.slots.get(slot) ?? null, set: async (slot, value) => void h.host.slots.set(slot, value), delete: async (slot) => void h.host.slots.delete(slot), persistent: async () => h.persistent.value },
    sources: { ical, google: createGoogleSource({ auth: h.auth, api: h.api, accounts: () => h.settings.google.accounts, now: () => h.clock.now, onNeedsReconnect: (account) => void h.notices.push(account) }) },
    googleAccounts: () => h.settings.google.accounts,
    now: () => new Date(h.clock.now),
    zone: () => 'Europe/Berlin',
    newId: () => `s${Math.random()}`,
    audit: (event) => void h.audits.push(event)
  })
  return h
}
