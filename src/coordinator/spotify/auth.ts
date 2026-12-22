// The Spotify login (spec 046 plan §3.4): Authorization Code + PKCE, no client secret, over spec 051's loopback and sealed store.
// Nothing starts a login except `connect`, which only the person's click reaches.
import { createHash, randomBytes } from 'node:crypto'
import { OAUTH_FIXED_PORT, credentialSlot } from '../../shared/oauth'
import { SPOTIFY_ORIGIN, SPOTIFY_TOKEN_URL, spotifyAuthorizeUrl } from '../../shared/spotify/authorize'
import type { SpotifyConnectError } from '../../shared/spotify/types'
import { guardedFetch, type OAuthHostPort } from '../mcp-oauth'
import type { CalendarCredentialPort } from '../calendar/service'

export const spotifySlot = credentialSlot('spotify', 'account', SPOTIFY_ORIGIN)

export type { SpotifyConnectError }

export interface SpotifyAuthPort {
  /** Runs the login the person asked for and, only when it fully worked, seals the tokens. */
  connect(): Promise<{ ok: true; displayName: string; sessionOnly: boolean } | { ok: false; error: SpotifyConnectError }>
  /** A valid access token, refreshed (once, whatever the number of callers) when it expired (AC-2.5). */
  accessToken(opts?: { force?: boolean }): Promise<{ ok: true; token: string } | { ok: false; reason: 'relogin' | 'network' | 'error' | 'not-connected' }>
  /** Whose account is stored, or null when none is. */
  account(): Promise<{ displayName?: string } | null>
  /** Deletes the sealed tokens (AC-2.6). */
  forget(): Promise<void>
  cancel(): void
}

export type TokenResult = Awaited<ReturnType<SpotifyAuthPort['accessToken']>>

export interface SpotifyAuthDeps {
  host: Pick<OAuthHostPort, 'listen' | 'authorize' | 'cancel'>
  credentials: CalendarCredentialPort
  fetch: typeof fetch
  clientId(): string
  now(): number
  newId(): string
}

/** The sealed payload of the one account (plan §4). */
interface StoredTokens {
  refreshToken: string
  accessToken?: string
  expiresAt?: number
  displayName?: string
}

interface TokenBody {
  access_token?: string
  refresh_token?: string
  expires_in?: number
}

const b64url = (buf: Buffer): string => buf.toString('base64url')
const REFRESH_MARGIN_MS = 60_000
const ME_URL = 'https://api.spotify.com/v1/me'
// Worth trying again later, not a verdict on the login.
const transient = (status: number): boolean => status >= 500 || status === 408 || status === 429

export function createSpotifyAuth(deps: SpotifyAuthDeps): SpotifyAuthPort {
  const guarded = guardedFetch(SPOTIFY_ORIGIN, deps.fetch)
  let loginId: string | undefined
  let refreshing: Promise<TokenResult> | undefined
  let refreshingForced = false

  const readStored = async (): Promise<StoredTokens | null> => {
    try {
      const raw = await deps.credentials.get(spotifySlot)
      const parsed = raw ? (JSON.parse(raw) as StoredTokens) : null
      return parsed?.refreshToken ? parsed : null
    } catch {
      return null
    }
  }

  const refresh = async (force: boolean): Promise<TokenResult> => {
    const stored = await readStored()
    if (!stored) return { ok: false, reason: 'not-connected' }
    if (!force && stored.accessToken && stored.expiresAt && stored.expiresAt - REFRESH_MARGIN_MS > deps.now()) return { ok: true, token: stored.accessToken }
    const result = await tokenCall({ grant_type: 'refresh_token', refresh_token: stored.refreshToken })
    // A disconnect during the network call deleted the slot: writing back would bring the login back. A new login that replaced it
    // is not ours to touch either, and its tokens are the ones to use.
    const current = await readStored()
    if (!current) return result.ok ? { ok: true, token: result.body.access_token as string } : { ok: false, reason: 'not-connected' }
    if (current.refreshToken !== stored.refreshToken) return refresh(false)
    if (result.ok) {
      const next: StoredTokens = { ...stored, refreshToken: result.body.refresh_token ?? stored.refreshToken, accessToken: result.body.access_token, expiresAt: deps.now() + (result.body.expires_in ?? 3600) * 1000 }
      try {
        await deps.credentials.set(spotifySlot, JSON.stringify(next))
      } catch {
        // The token still works for this call; the next one refreshes again.
      }
      return { ok: true, token: result.body.access_token as string }
    }
    if (result.error === 'offline') return { ok: false, reason: 'network' }
    // Rejected: the grant is gone, so nothing stored is of any use (AC-2.5).
    await deps.credentials.delete(spotifySlot).catch(() => undefined)
    return { ok: false, reason: 'relogin' }
  }

  /** One call to the token endpoint. The body is never passed on: it could echo the code (BR-3). */
  const tokenCall = async (form: Record<string, string>): Promise<{ ok: true; body: TokenBody } | { ok: false; error: 'offline' | 'rejected' }> => {
    try {
      const response = await guarded(SPOTIFY_TOKEN_URL, {
        method: 'POST',
        body: new URLSearchParams({ client_id: deps.clientId(), ...form }),
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        signal: AbortSignal.timeout(20_000)
      })
      if (transient(response.status)) return { ok: false, error: 'offline' }
      const json = (await response.json().catch(() => ({}))) as TokenBody
      return response.ok && json.access_token ? { ok: true, body: json } : { ok: false, error: 'rejected' }
    } catch {
      return { ok: false, error: 'offline' }
    }
  }

  /** Who the token belongs to. A 403 here is a user not added to the person's own app (AC-2.8). */
  const whoAmI = async (accessToken: string): Promise<{ ok: true; name: string } | { ok: false; error: 'not-allowed' | 'offline' | 'error' }> => {
    try {
      const response = await guarded(ME_URL, { headers: { authorization: `Bearer ${accessToken}` }, signal: AbortSignal.timeout(20_000) })
      if (response.status === 403) return { ok: false, error: 'not-allowed' }
      if (transient(response.status)) return { ok: false, error: 'offline' }
      const json = (await response.json().catch(() => ({}))) as { display_name?: unknown; id?: unknown }
      const name = typeof json.display_name === 'string' && json.display_name ? json.display_name : typeof json.id === 'string' ? json.id : ''
      return response.ok && name ? { ok: true, name: name.slice(0, 200) } : { ok: false, error: 'error' }
    } catch {
      return { ok: false, error: 'offline' }
    }
  }

  return {
    async connect() {
      const clientId = deps.clientId()
      if (!clientId) return { ok: false, error: 'no-client' }
      // The loopback port is one: a second login would only fight the first for it.
      if (loginId) return { ok: false, error: 'port-busy' }
      const id = deps.newId()
      loginId = id
      try {
        const listened = await deps.host.listen(id, OAUTH_FIXED_PORT)
        if (!listened.ok) return { ok: false, error: 'port-busy' }
        const verifier = b64url(randomBytes(32))
        const state = b64url(randomBytes(16))
        const url = spotifyAuthorizeUrl({ clientId, redirectUrl: listened.redirectUrl, state, challenge: b64url(createHash('sha256').update(verifier).digest()) })
        const result = await deps.host.authorize({ loginId: id, url, state, serverUrl: SPOTIFY_ORIGIN, strictState: true })
        if (!result.ok) return { ok: false, error: result.reason === 'timed-out' ? 'timeout' : result.reason === 'bad-url' ? 'error' : result.reason }
        const exchanged = await tokenCall({ grant_type: 'authorization_code', code: result.code, code_verifier: verifier, redirect_uri: listened.redirectUrl })
        if (!exchanged.ok) return { ok: false, error: exchanged.error === 'offline' ? 'offline' : 'error' }
        if (!exchanged.body.refresh_token) return { ok: false, error: 'error' }
        const accessToken = exchanged.body.access_token as string
        // Stored only after /me answered: a user who cannot use the app leaves nothing behind (AC-2.8).
        const me = await whoAmI(accessToken)
        if (!me.ok) return me
        const stored: StoredTokens = { refreshToken: exchanged.body.refresh_token, accessToken, expiresAt: deps.now() + (exchanged.body.expires_in ?? 3600) * 1000, displayName: me.name }
        await deps.credentials.set(spotifySlot, JSON.stringify(stored))
        return { ok: true, displayName: me.name, sessionOnly: !(await deps.credentials.persistent()) }
      } catch {
        // A refused write must not be reported as a login that worked.
        return { ok: false, error: 'error' }
      } finally {
        deps.host.cancel(id)
        if (loginId === id) loginId = undefined
      }
    },

    accessToken(opts) {
      const force = opts?.force === true
      // A forced call asks for a token Spotify has not just refused; a plain refresh already on the wire does not count.
      if (refreshing && (!force || refreshingForced)) return refreshing
      const before = refreshing
      const run: Promise<TokenResult> = (before ? before.catch(() => undefined).then(() => refresh(force)) : refresh(force)).finally(() => {
        if (refreshing === run) refreshing = undefined
      })
      refreshing = run
      refreshingForced = force
      return run
    },

    async account() {
      const stored = await readStored()
      return stored ? { displayName: stored.displayName } : null
    },

    async forget() {
      await deps.credentials.delete(spotifySlot)
    },

    cancel() {
      if (loginId) deps.host.cancel(loginId)
    }
  }
}
