import type { HostRequest, OAuthHostReply } from '../../shared/types'
import type { CredentialStore } from './credentials'
import type { Loopback } from './loopback'

// Serves the coordinator's `oauth.*` and `credential.*` host requests (ADR 0024). Replies carry JSON in `message` (see `OAuthHostReply`).

export type OAuthRequest = Extract<HostRequest, { action: `oauth.${string}` | `credential.${string}` }>

export function isOAuthRequest(request: HostRequest): request is OAuthRequest {
  return request.action.startsWith('oauth.') || request.action.startsWith('credential.')
}

export function createOAuthHostHandler(deps: { loopback: Loopback; store: CredentialStore }): (request: OAuthRequest) => Promise<{ ok: boolean; message: string }> {
  const reply = (value: OAuthHostReply): { ok: boolean; message: string } => ({ ok: true, message: JSON.stringify(value) })
  return async (request) => {
    switch (request.action) {
      case 'oauth.listen':
        return reply(await deps.loopback.listen(request.loginId, request.port))
      case 'oauth.authorize':
        return reply(await deps.loopback.authorize(request))
      case 'oauth.cancel':
        deps.loopback.cancel(request.loginId)
        return { ok: true, message: '' }
      case 'credential.get': {
        const value = deps.store.get(request.slot)
        return { ok: value !== undefined, message: value ?? '' }
      }
      case 'credential.set':
        deps.store.set(request.slot, request.value)
        return { ok: true, message: '' }
      case 'credential.delete':
        deps.store.delete(request.slot)
        return { ok: true, message: '' }
      case 'credential.persistent':
        return { ok: deps.store.persistent, message: '' }
      case 'credential.deleteWhere':
        deps.store.deleteWhere(request.prefix)
        return { ok: true, message: '' }
    }
  }
}
