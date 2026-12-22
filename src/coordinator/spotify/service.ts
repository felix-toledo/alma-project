// What `request({ method: 'spotify.*' })` reaches (spec 046 plan §3.4): the client id, the login and the status. The rules are in `shared/spotify`.
import type { AuditEvent } from '../../shared/audit'
import { OAUTH_FIXED_PORT, loopbackRedirectUrl } from '../../shared/oauth'
import { isSpotifyClientId } from '../../shared/spotify/client-id'
import type { SpotifyStatus } from '../../shared/spotify/types'
import type { SpotifyAuthPort, SpotifyConnectError } from './auth'

export interface SpotifyService {
  status(): Promise<SpotifyStatus>
  saveClientId(id: string): Promise<{ ok: true; tokensCleared: boolean } | { ok: false; error: 'malformed-id' }>
  connect(): Promise<{ ok: true; displayName: string; sessionOnly?: true } | { ok: false; error: SpotifyConnectError }>
  cancel(): void
  disconnect(): Promise<void>
}

export interface SpotifyServiceDeps {
  auth: SpotifyAuthPort
  clientId(): string
  saveClientId(id: string): void
  /** False when the system cannot seal the tokens (they live in memory for the session). */
  persistent(): Promise<boolean>
  /** Identifiers only: an outcome and a reason code, never a token, a name or the client id. */
  audit(event: AuditEvent): void
  /** Keeps the synchronous `connected()` of the tools current (AC-3.9). */
  setConnected(on: boolean): void
}

export function createSpotifyService(deps: SpotifyServiceDeps): SpotifyService {
  const audit = (action: string, outcome: AuditEvent['outcome'], reason?: string): void => deps.audit({ action, actor: 'user', outcome, ...(reason ? { detail: { reason } } : {}) })

  return {
    async status() {
      const account = await deps.auth.account()
      return {
        clientSaved: !!deps.clientId(),
        connected: !!account,
        ...(account?.displayName ? { displayName: account.displayName } : {}),
        sessionOnly: !!account && !(await deps.persistent()),
        redirectUri: loopbackRedirectUrl(OAUTH_FIXED_PORT)
      }
    },

    async saveClientId(id) {
      const wanted = typeof id === 'string' ? id.trim().toLowerCase() : ''
      if (!isSpotifyClientId(wanted)) {
        audit('spotify.client', 'denied', 'malformed-id')
        return { ok: false, error: 'malformed-id' }
      }
      if (wanted === deps.clientId()) return { ok: true, tokensCleared: false }
      // The tokens belong to the old app: they would not refresh under another client id (AC-2.9).
      const hadLogin = !!(await deps.auth.account())
      deps.saveClientId(wanted)
      await deps.auth.forget()
      deps.setConnected(false)
      audit('spotify.client', 'ok')
      return { ok: true, tokensCleared: hadLogin }
    },

    async connect() {
      const result = await deps.auth.connect()
      if (!result.ok) {
        audit('spotify.connect', 'error', result.error)
        return result
      }
      deps.setConnected(true)
      audit('spotify.connect', 'ok')
      return { ok: true, displayName: result.displayName, ...(result.sessionOnly ? { sessionOnly: true as const } : {}) }
    },

    cancel() {
      deps.auth.cancel()
    },

    async disconnect() {
      try {
        await deps.auth.forget()
      } catch (error) {
        audit('spotify.disconnect', 'error', 'forget-failed')
        throw error
      }
      deps.setConnected(false)
      audit('spotify.disconnect', 'ok')
    }
  }
}
