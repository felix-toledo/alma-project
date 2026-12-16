import { describe, expect, it } from 'vitest'
import { hostCalendarCredentials } from '../src/coordinator/calendar/credentials'
import { ChooseRequestSchema, ConnectRequestSchema } from '../src/shared/calendar/google/request'
import { googleHarness, googleServiceHarness } from './support/google-harness'

const failing = (h: ReturnType<typeof googleHarness>): void => {
  h.host.slots.set = () => {
    throw new Error('GOCSPX-SENTINEL-client-secret sealed store failed')
  }
}

describe('050/053 a failed seal is a clean error, never a saved account', () => {
  it('AC-6.1 (050) the credential port throws a fixed code, with no secret text, when the host refuses set or delete', async () => {
    const credentials = hostCalendarCredentials(async () => ({ ok: false, message: 'SECRET-TEXT' }))
    await expect(credentials.set('ical:x@feed', 'v')).rejects.toThrow('credential-store-failed')
    await expect(credentials.set('ical:x@feed', 'v')).rejects.not.toThrow(/SECRET-TEXT/)
    await expect(credentials.delete('ical:x@feed')).rejects.toThrow('credential-store-failed')
  })

  it('AC-6.1 (053) connect does not save the account when the tokens could not be sealed', async () => {
    const h = googleHarness()
    await h.accounts.saveClient('123-abc.apps.googleusercontent.com', 'GOCSPX-SENTINEL-client-secret')
    failing(h)
    expect(await h.accounts.connect('edit')).toEqual({ ok: false, error: 'no-secure-storage' })
    expect(h.settings.google.accounts).toEqual([])
  })

  it('AC-6.1 (053) saveClient reports no-secure-storage and saves no client id when the secret could not be sealed', async () => {
    const h = googleHarness()
    failing(h)
    expect(await h.accounts.saveClient('123-abc.apps.googleusercontent.com', 'GOCSPX-SENTINEL-client-secret')).toEqual({ ok: false, error: 'no-secure-storage' })
    expect(h.settings.google.clientId).toBe('')
  })

  it('AC-6.1 (050) add does not register the calendar when its address could not be sealed', async () => {
    const h = googleServiceHarness()
    failing(h)
    expect(await h.service.add({ address: 'https://cal.example.com/feed.ics' })).toEqual({ ok: false, error: 'no-secure-storage' })
    expect(h.settings.list).toEqual([])
  })
})

describe('053 the window payloads are validated at the boundary', () => {
  it('AC-2.7 (053) an access other than read or edit is refused', () => {
    expect(ConnectRequestSchema.safeParse({ access: 'admin' }).success).toBe(false)
    expect(ConnectRequestSchema.safeParse({ access: 'edit', account: 'a1' }).success).toBe(true)
    expect(ConnectRequestSchema.safeParse({}).success).toBe(true)
  })

  it('AC-2.4 (053) picks must be a list of remote ids', () => {
    expect(ChooseRequestSchema.safeParse({ account: 'a1', picks: 'x' }).success).toBe(false)
    expect(ChooseRequestSchema.safeParse({ account: 'a1', picks: [{ remoteId: 5 }] }).success).toBe(false)
    expect(ChooseRequestSchema.safeParse({ account: 'a1', picks: [{ remoteId: 'ana@example.com', label: 'Ana' }] }).success).toBe(true)
  })
})
