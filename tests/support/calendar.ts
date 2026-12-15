import type { AuditEvent } from '../../src/shared/audit'
import type { RawEvent } from '../../src/shared/calendar/events'
import type { CalendarEntry } from '../../src/shared/calendar/types'
import { CalendarService, type CalendarCredentialPort, type CalendarServiceDeps } from '../../src/coordinator/calendar/service'
import type { CalendarSource, ProbeResult, SourceOutcome } from '../../src/coordinator/calendar/source-ical'

export const SENTINEL = 'https://sentinel.example.com/private/SENTINELKEY123/basic.ics'
export const ZONE = 'Europe/Berlin'

export const raw = (over: Partial<RawEvent> = {}): RawEvent => ({
  uid: 'u1',
  title: 'Dentist',
  start: { kind: 'instant', iso: '2026-03-10T14:00:00.000Z' },
  end: { kind: 'instant', iso: '2026-03-10T15:00:00.000Z' },
  status: 'confirmed',
  private: false,
  recurring: false,
  busy: true,
  ...over
})

export interface Harness {
  service: CalendarService
  registry: CalendarEntry[]
  slots: Map<string, string>
  audits: AuditEvent[]
  clock: { now: Date }
  fetchCalls: string[]
  /** What each address answers; unlisted addresses answer ok with no events. */
  answers: Map<string, SourceOutcome>
  probes: Map<string, ProbeResult>
  persistent: { value: boolean }
  saved: number
}

export function harness(over: Partial<CalendarServiceDeps> = {}): Harness {
  const h = { registry: [] as CalendarEntry[], slots: new Map<string, string>(), audits: [] as AuditEvent[], clock: { now: new Date('2026-03-10T12:00:00Z') }, fetchCalls: [] as string[], answers: new Map<string, SourceOutcome>(), probes: new Map<string, ProbeResult>(), persistent: { value: true }, saved: 0 } as Harness
  let n = 0
  const credentials: CalendarCredentialPort = {
    get: async (slot) => h.slots.get(slot) ?? null,
    set: async (slot, value) => void h.slots.set(slot, value),
    delete: async (slot) => void h.slots.delete(slot),
    persistent: async () => h.persistent.value
  }
  const source: CalendarSource = {
    probe: async (address) => h.probes.get(address) ?? { ok: true, name: 'Feed name' },
    fetch: async (_entry, address) => {
      h.fetchCalls.push(address)
      return h.answers.get(address) ?? { ok: true, events: [raw()], fetchedAt: h.clock.now.getTime() }
    }
  }
  h.service = new CalendarService({
    registry: () => h.registry,
    saveRegistry: (list) => {
      h.registry = list
      h.saved++
    },
    credentials,
    sources: { ical: source },
    now: () => h.clock.now,
    zone: () => ZONE,
    newId: () => `id${++n}`,
    audit: (event) => h.audits.push(event),
    ...over
  })
  return h
}
