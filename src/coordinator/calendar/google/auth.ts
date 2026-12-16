// The Google adapter over spec 051's pieces (spec 053 plan §3.3): loopback and browser through `OAuthHostPort`, the URL guard and
// sealed store as they are. Nothing here is MCP-specific and nothing starts a sign-in except `connect`, which only a click reaches (BR-5).
import { createHash, randomBytes } from 'node:crypto'
import { authorizationUrl, GOOGLE_ORIGIN, GOOGLE_REVOKE_URL, GOOGLE_TOKEN_URL } from '../../../shared/calendar/google/scopes'
import type { ConnectError, GoogleAccess, GoogleAccount } from '../../../shared/calendar/google/types'
import { credentialSlot } from '../../../shared/oauth'
import { guardedFetch, type OAuthHostPort } from '../../mcp-oauth'
import type { CalendarCredentialPort } from '../service'

export const tokenSlot = (address: string): string => credentialSlot('google', address, GOOGLE_ORIGIN)
export const CLIENT_SLOT = credentialSlot('google-client', 'app', GOOGLE_ORIGIN)

/** The sealed payload of one account. */
interface StoredTokens {
  refreshToken: string
  accessToken?: string
  expiresAt?: number
}

export type TokenResult = { ok: true; token: string } | { ok: false; reason: 'invalid_grant' | 'network' | 'error' }

export interface GoogleAuthPort {
  /** Starts the sign-in the person asked for. Saves nothing: the caller stores the tokens once it knows whose they are. */
  connect(i: { access: GoogleAccess; loginHint?: string }): Promise<{ ok: true; accessToken: string; refreshToken: string; expiresAt: number } | { ok: false; error: ConnectError }>
  /** A valid access token for the account, refreshed (once, whatever the number of callers) when it expired. */
  accessToken(account: GoogleAccount): Promise<TokenResult>
  revoke(account: GoogleAccount): Promise<'revoked' | 'local-only'>
  cancel(): void
  saveClient(clientSecret: string): Promise<{ sessionOnly: boolean }>
  hasClient(): Promise<boolean>
  /** Stores the tokens of an account, sealed. Returns false when only memory could hold them (AC-6.1). */
  storeTokens(address: string, tokens: { refreshToken: string; accessToken?: string; expiresAt?: number }): Promise<boolean>
  forget(address: string): Promise<void>
}

export interface GoogleAuthDeps {
  host: Pick<OAuthHostPort, 'listen' | 'authorize' | 'cancel'>
  credentials: CalendarCredentialPort
  fetch: typeof fetch
  clientId(): string
  now(): number
  newId(): string
}

const b64url = (buf: Buffer): string => buf.toString('base64url')
const REFRESH_MARGIN_MS = 60_000

export function createGoogleAuth(deps: GoogleAuthDeps): GoogleAuthPort {
  const guarded = guardedFetch(GOOGLE_ORIGIN, deps.fetch)
  const refreshing = new Map<string, Promise<TokenResult>>()
  let loginId: string | undefined

  const readJson = async <T>(slot: string): Promise<T | null> => {
    try {
      const raw = await deps.credentials.get(slot)
      return raw ? (JSON.parse(raw) as T) : null
    } catch {
      return null
    }
  }
  const secretOf = async (): Promise<string> => (await readJson<{ clientSecret?: string }>(CLIENT_SLOT))?.clientSecret ?? ''

  /** One call to the token endpoint. Errors become codes: Google's text is never passed on (it could echo a secret). */
  const tokenCall = async (form: Record<string, string>): Promise<{ ok: true; body: { access_token?: string; refresh_token?: string; expires_in?: number } } | { ok: false; reason: 'invalid_grant' | 'invalid_client' | 'network' | 'error' }> => {
    const secret = await secretOf()
    const body = new URLSearchParams({ client_id: deps.clientId(), ...(secret ? { client_secret: secret } : {}), ...form })
    try {
      const response = await guarded(GOOGLE_TOKEN_URL, { method: 'POST', body, headers: { 'content-type': 'application/x-www-form-urlencoded' }, signal: AbortSignal.timeout(20_000) })
      if (response.status >= 500 || response.status === 408 || response.status === 429) return { ok: false, reason: 'network' }
      const json = (await response.json().catch(() => ({}))) as { error?: string; access_token?: string; refresh_token?: string; expires_in?: number }
      if (response.ok && json.access_token) return { ok: true, body: json }
      if (json.error === 'invalid_grant') return { ok: false, reason: 'invalid_grant' }
      if (json.error === 'invalid_client' || json.error === 'unauthorized_client') return { ok: false, reason: 'invalid_client' }
      return { ok: false, reason: 'error' }
    } catch {
      return { ok: false, reason: 'network' }
    }
  }

  // A disconnect during the network call deletes the slot: writing back would resurrect the refresh token (AC-3.1).
  const stillStored = async (slot: string): Promise<boolean> => !!(await readJson<StoredTokens>(slot))?.refreshToken

  const refresh = async (account: GoogleAccount): Promise<TokenResult> => {
    const slot = tokenSlot(account.address)
    const stored = await readJson<StoredTokens>(slot)
    if (!stored?.refreshToken) return { ok: false, reason: 'invalid_grant' }
    if (stored.accessToken && stored.expiresAt && stored.expiresAt - REFRESH_MARGIN_MS > deps.now()) return { ok: true, token: stored.accessToken }
    const result = await tokenCall({ grant_type: 'refresh_token', refresh_token: stored.refreshToken })
    if (result.ok) {
      const next: StoredTokens = { refreshToken: result.body.refresh_token ?? stored.refreshToken, accessToken: result.body.access_token, expiresAt: deps.now() + (result.body.expires_in ?? 3600) * 1000 }
      if (await stillStored(slot)) await deps.credentials.set(slot, JSON.stringify(next))
      return { ok: true, token: next.accessToken as string }
    }
    if (result.reason === 'invalid_grant' || result.reason === 'invalid_client') {
      // The grant is gone: the access token must not be used again; the refresh token stays so a reconnect replaces it (AC-3.2).
      if (await stillStored(slot)) await deps.credentials.set(slot, JSON.stringify({ refreshToken: stored.refreshToken }))
      return { ok: false, reason: 'invalid_grant' }
    }
    return { ok: false, reason: result.reason }
  }

  return {
    async connect({ access, loginHint }) {
      const clientId = deps.clientId()
      if (!clientId || !(await secretOf())) return { ok: false, error: 'no-client' }
      const id = deps.newId()
      loginId = id
      const listened = await deps.host.listen(id, 'any')
      if (!listened.ok) return { ok: false, error: 'port-busy' }
      const verifier = b64url(randomBytes(32))
      const state = b64url(randomBytes(16))
      const url = authorizationUrl({ clientId, redirectUrl: listened.redirectUrl, state, challenge: b64url(createHash('sha256').update(verifier).digest()), access, loginHint })
      try {
        const result = await deps.host.authorize({ loginId: id, url, state, serverUrl: GOOGLE_ORIGIN })
        if (!result.ok) return { ok: false, error: result.reason === 'denied' || result.reason === 'timed-out' || result.reason === 'cancelled' ? result.reason : 'error' }
        const exchanged = await tokenCall({ grant_type: 'authorization_code', code: result.code, code_verifier: verifier, redirect_uri: listened.redirectUrl })
        if (!exchanged.ok) return { ok: false, error: exchanged.reason === 'invalid_client' ? 'invalid-client' : exchanged.reason === 'network' ? 'offline' : 'error' }
        if (!exchanged.body.refresh_token) return { ok: false, error: 'error' }
        return { ok: true, accessToken: exchanged.body.access_token as string, refreshToken: exchanged.body.refresh_token, expiresAt: deps.now() + (exchanged.body.expires_in ?? 3600) * 1000 }
      } finally {
        deps.host.cancel(id)
        if (loginId === id) loginId = undefined
      }
    },

    accessToken(account) {
      const key = account.id
      let shared = refreshing.get(key)
      if (!shared) {
        shared = refresh(account).finally(() => refreshing.delete(key))
        refreshing.set(key, shared)
      }
      return shared
    },

    async revoke(account) {
      const stored = await readJson<StoredTokens>(tokenSlot(account.address))
      if (!stored?.refreshToken) return 'local-only'
      try {
        const response = await guarded(GOOGLE_REVOKE_URL, { method: 'POST', body: new URLSearchParams({ token: stored.refreshToken }), headers: { 'content-type': 'application/x-www-form-urlencoded' }, signal: AbortSignal.timeout(10_000) })
        return response.ok ? 'revoked' : 'local-only'
      } catch {
        return 'local-only'
      }
    },

    cancel() {
      if (loginId) deps.host.cancel(loginId)
    },

    async saveClient(clientSecret) {
      await deps.credentials.set(CLIENT_SLOT, JSON.stringify({ clientSecret }))
      return { sessionOnly: !(await deps.credentials.persistent()) }
    },

    async hasClient() {
      return !!deps.clientId() && !!(await secretOf())
    },

    async storeTokens(address, tokens) {
      await deps.credentials.set(tokenSlot(address), JSON.stringify(tokens))
      return deps.credentials.persistent()
    },

    async forget(address) {
      await deps.credentials.delete(tokenSlot(address))
    }
  }
}
