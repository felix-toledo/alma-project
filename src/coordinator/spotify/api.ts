// The Spotify Web API client (spec 046 plan §5): bearer token, 20 s timeout, one wait on a 429, one refresh on a 401.
// It answers with a `SpotifyFailure` (the pure classifier's words), never with free text from Spotify.
import { classifySpotifyResponse } from '../../shared/spotify/failure'
import type { SpotifyFailure } from '../../shared/spotify/types'
import type { SpotifyAuthPort } from './auth'

export const SPOTIFY_API_ORIGIN = 'https://api.spotify.com'
const TIMEOUT_MS = 20_000
const MAX_WAIT_S = 5

export type SpotifyAuthForApi = Pick<SpotifyAuthPort, 'accessToken'>

export interface SpotifyRequest {
  method: 'GET' | 'PUT' | 'POST'
  path: string
  query?: Record<string, string>
  body?: unknown
}

export type SpotifyReply = { ok: true; json: unknown } | { ok: false; failure: SpotifyFailure }

export interface SpotifyApi {
  /** A cancelled run rejects (the agent ends the run); every other trouble is a `failure`. */
  call(request: SpotifyRequest, signal: AbortSignal): Promise<SpotifyReply>
}

export interface SpotifyApiDeps {
  auth: SpotifyAuthForApi
  fetch: typeof fetch
  sleep(ms: number, signal: AbortSignal): Promise<void>
}

const tokenFailure = (reason: 'relogin' | 'network' | 'error' | 'not-connected'): SpotifyFailure =>
  reason === 'relogin' ? { kind: 'relogin' } : reason === 'not-connected' ? { kind: 'notConnected' } : reason === 'network' ? { kind: 'unreachable' } : { kind: 'failed', reason: 'UNKNOWN' }

export function createSpotifyApi(deps: SpotifyApiDeps): SpotifyApi {
  type Raw = { status: number; json: unknown; retryAfterSec?: number } | 'unreachable'

  const send = async (request: SpotifyRequest, token: string, signal: AbortSignal): Promise<Raw> => {
    const url = new URL(request.path, SPOTIFY_API_ORIGIN)
    for (const [key, value] of Object.entries(request.query ?? {})) url.searchParams.set(key, value)
    const timeout = new AbortController()
    const timer = setTimeout(() => timeout.abort(), TIMEOUT_MS)
    try {
      const response = await deps.fetch(url, {
        method: request.method,
        headers: { authorization: `Bearer ${token}`, ...(request.body === undefined ? {} : { 'content-type': 'application/json' }) },
        ...(request.body === undefined ? {} : { body: JSON.stringify(request.body) }),
        redirect: 'manual',
        signal: AbortSignal.any([signal, timeout.signal])
      })
      const retry = Number(response.headers.get('retry-after'))
      const text = await response.text()
      let json: unknown
      if (text.trim()) {
        try {
          json = JSON.parse(text)
        } catch {
          // A reply cut short is not an empty answer; an unreadable error body is still classified by its status.
          if (response.status < 400) return 'unreachable'
        }
      }
      return { status: response.status, json, ...(response.headers.get('retry-after') && Number.isFinite(retry) && retry >= 0 ? { retryAfterSec: retry } : {}) }
    } catch {
      // The run's own cancellation is not a Spotify trouble.
      signal.throwIfAborted()
      return 'unreachable'
    } finally {
      clearTimeout(timer)
    }
  }

  return {
    async call(request, signal) {
      signal.throwIfAborted()
      let refreshed = false
      let waited = false
      let force = false
      for (;;) {
        const token = await deps.auth.accessToken(force ? { force: true } : undefined)
        if (!token.ok) return { ok: false, failure: tokenFailure(token.reason) }
        const raw = await send(request, token.token, signal)
        if (raw === 'unreachable') return { ok: false, failure: { kind: 'unreachable' } }
        if (raw.status === 401 && !refreshed) {
          refreshed = true
          force = true
          continue
        }
        if (raw.status === 429 && !waited && raw.retryAfterSec !== undefined && raw.retryAfterSec <= MAX_WAIT_S) {
          waited = true
          await deps.sleep(raw.retryAfterSec * 1000, signal)
          continue
        }
        const failure = classifySpotifyResponse({ status: raw.status, body: raw.json, retryAfterSec: raw.retryAfterSec })
        return failure ? { ok: false, failure } : { ok: true, json: raw.json }
      }
    }
  }
}

/** The real wait of AC-3.6: a cancelled run ends it at once. */
export const abortableSleep = (ms: number, signal: AbortSignal): Promise<void> =>
  new Promise((resolve, reject) => {
    signal.throwIfAborted()
    const onAbort = () => {
      clearTimeout(timer)
      reject(signal.reason)
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    signal.addEventListener('abort', onAbort, { once: true })
  })
