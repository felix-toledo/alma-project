import type { SpotifyFailure } from './types'

const REASON = /^[A-Z_]{2,40}$/

function errorOf(body: unknown): { reason?: string; message: string } {
  if (typeof body === 'string') return { message: body }
  const error = typeof body === 'object' && body !== null ? (body as { error?: unknown }).error : undefined
  if (typeof error === 'string') return { message: error }
  if (typeof error !== 'object' || error === null) return { message: '' }
  const { reason, message } = error as { reason?: unknown; message?: unknown }
  return { reason: typeof reason === 'string' ? reason : undefined, message: typeof message === 'string' ? message : '' }
}

/**
 * Pure: status and parsed body in, what it means out; `undefined` for success (plan §3.3). The `failed` kind carries only a code
 * from Spotify's documented reason list, never its free text (it could echo something private). The wait of a 429 is the client's.
 */
export function classifySpotifyResponse(r: { status: number; body: unknown; retryAfterSec?: number }): SpotifyFailure | undefined {
  if (r.status < 300) return undefined
  // The client never follows a redirect, so a 3xx is not an answer to trust.
  if (r.status < 400) return { kind: 'unreachable' }
  if (r.status === 401) return { kind: 'relogin' }
  if (r.status === 429) return { kind: 'busy' }
  if (r.status >= 500) return { kind: 'unreachable' }
  const { reason, message } = errorOf(r.body)
  if (reason === 'PREMIUM_REQUIRED') return { kind: 'premiumRequired' }
  if (reason === 'NO_ACTIVE_DEVICE') return { kind: 'noDevice' }
  if (reason === 'VOLUME_CONTROL_DISALLOW') return { kind: 'noVolume' }
  if (r.status === 403 && /(?:not|may not be) registered/i.test(message)) return { kind: 'notAllowed' }
  return { kind: 'failed', reason: reason && REASON.test(reason) ? reason : 'UNKNOWN' }
}
