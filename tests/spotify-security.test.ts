import { afterEach, describe, expect, it, vi } from 'vitest'
import { createSpotifyService } from '../src/coordinator/spotify/service'
import { ACCESS, REFRESH, spotifyAuthHarness } from './support/spotify-harness'

const CODE = 'CODE-SENTINEL-1'

afterEach(() => vi.restoreAllMocks())

describe('what never leaves the sealed slot (spec 046)', () => {
  it('BR-3 (046) no token, code, verifier or refresh token appears in settings, audit, tool results, errors or logs', async () => {
    const logged: string[] = []
    for (const level of ['log', 'info', 'warn', 'error', 'debug'] as const) vi.spyOn(console, level).mockImplementation((...a: unknown[]) => void logged.push(a.map(String).join(' ')))

    const h = spotifyAuthHarness({ authorize: async () => ({ ok: true, code: CODE }) })
    const audits: unknown[] = []
    const saved: string[] = []
    const service = createSpotifyService({
      auth: h.auth,
      clientId: () => h.state.clientId,
      saveClientId: (id) => void saved.push(id),
      persistent: async () => true,
      audit: (event) => void audits.push(event),
      setConnected: () => undefined
    })
    const seen: unknown[] = []
    let verifier = ''
    // a token endpoint that fails and echoes everything it was sent, as a careless server could
    h.fake.token = (form) => {
      verifier = form.get('code_verifier') ?? ''
      return { status: 400, json: { error: 'invalid_grant', error_description: `bad ${form.toString()}` } }
    }
    seen.push(await service.connect())
    h.fake.token = () => ({ json: { access_token: ACCESS, refresh_token: REFRESH, expires_in: 3600 } })
    seen.push(await service.connect(), await service.status(), await h.auth.accessToken(), await h.auth.account())
    h.clock.now += 7200_000
    h.fake.token = (form) => ({ status: 400, json: { error: 'invalid_grant', error_description: form.toString() } })
    seen.push(await h.auth.accessToken())
    await service.disconnect()

    const everything = JSON.stringify([seen.filter((r) => !(r as { token?: string }).token), audits, saved, logged])
    for (const secret of [CODE, REFRESH, verifier]) expect(everything).not.toContain(secret)
    expect(verifier.length).toBeGreaterThan(20)
    // the one place a token may be handed out is the access token the API client sends in a header
    expect(everything).not.toContain(ACCESS)
  })
})
