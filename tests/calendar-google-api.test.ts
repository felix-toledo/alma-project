import { describe, expect, it } from 'vitest'
import { GoogleApiError } from '../src/coordinator/calendar/google/api'
import { googleHarness } from './support/google-harness'
import { ACCESS } from './support/google-fake'

describe('the Calendar API client (spec 053)', () => {
  it('listCalendars and listEvents read through the fixture server with a bearer token', async () => {
    const h = googleHarness()
    h.fake.events.set('ana@example.com', [{ id: 'e1', summary: 'A', start: { dateTime: '2026-03-10T09:00:00+01:00' }, end: { dateTime: '2026-03-10T10:00:00+01:00' } }])
    expect((await h.api.listCalendars('tok')).map((c) => c.id)).toEqual(['ana@example.com'])
    const events = await h.api.listEvents('tok', 'ana@example.com', { from: new Date('2026-03-10T00:00:00Z'), to: new Date('2026-03-11T00:00:00Z') })
    expect(events.map((e) => e.id)).toEqual(['e1'])
    const url = h.fake.calls.find((c) => c.includes('/events'))
    expect(url).toContain('GET https://www.googleapis.com/calendar/v3/calendars/ana%40example.com/events')
  })

  it('errors carry a reason and never Google\'s text', async () => {
    const h = googleHarness()
    for (const [mode, reason] of [['401', 'invalid_grant'], ['403', 'forbidden'], ['500', 'network'], ['offline', 'network']] as const) {
      h.fake.mode.api = mode
      const error = await h.api.listCalendars(ACCESS).catch((e: unknown) => e)
      expect(error).toBeInstanceOf(GoogleApiError)
      expect((error as GoogleApiError).reason).toBe(reason)
      expect((error as Error).message).not.toContain(ACCESS)
    }
  })
})
