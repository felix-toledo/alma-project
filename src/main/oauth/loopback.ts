import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { type AuthorizeResult, type ListenResult, isAllowedOAuthUrl, isWrongState, loopbackRedirectUrl, validateCallback } from '../../shared/oauth'

// The listener that receives the browser's redirect after the person accepts (ADR 0024). Bound to 127.0.0.1 only, one
// accepted callback per login. Knows nothing about what the login is for (AC-9.6).

export type { AuthorizeResult }

export interface Loopback {
  listen(loginId: string, port: 'any' | number): Promise<ListenResult>
  /** `strictState` (spec 046 AC-2.3): a callback with a wrong or missing state ends the login; without it the listener keeps waiting. */
  authorize(input: { loginId: string; url: string; state: string; serverUrl: string; strictState?: boolean }): Promise<AuthorizeResult>
  cancel(loginId: string): void
}

export interface LoopbackDeps {
  openExternal(url: string): Promise<void>
  timeoutMs: number
  setTimer(fn: () => void, ms: number): unknown
  clearTimer(handle: unknown): void
  /** The short page the browser tab shows, in the person's language. */
  pageText(kind: 'done' | 'denied' | 'error'): string
}

interface Listener {
  server: Server
  state?: string
  strict?: boolean
  finish?: (result: AuthorizeResult) => void
}

const escapeHtml = (text: string): string => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
const page = (text: string): string => `<!doctype html><meta charset="utf-8"><title>Alma</title><body style="font-family:sans-serif;margin:4rem"><p>${escapeHtml(text)}</p>`

export function createLoopback(deps: LoopbackDeps): Loopback {
  const listeners = new Map<string, Listener>()

  const close = (loginId: string): void => {
    const listener = listeners.get(loginId)
    if (!listener) return
    listeners.delete(loginId)
    listener.server.close()
    listener.server.closeAllConnections()
  }

  return {
    async listen(loginId, port) {
      close(loginId)
      const server = createServer((req, res) => {
        const current = listeners.get(loginId)
        const request = { method: req.method ?? '', url: req.url ?? '', expectedState: current?.state ?? '' }
        const verdict = validateCallback(request)
        const headers = { 'content-type': 'text/html; charset=utf-8', connection: 'close' }
        if (current?.strict && isWrongState(request)) {
          res.writeHead(400, headers).end(page(deps.pageText('error')), () => listeners.get(loginId)?.finish?.({ ok: false, reason: 'bad-state' }))
        } else if (verdict.kind === 'code') {
          // Close only after the page is flushed, or the tab shows a broken connection.
          res.writeHead(200, headers).end(page(deps.pageText('done')), () => listeners.get(loginId)?.finish?.({ ok: true, code: verdict.code }))
        } else if (verdict.kind === 'denied') {
          res.writeHead(200, headers).end(page(deps.pageText('denied')), () => listeners.get(loginId)?.finish?.({ ok: false, reason: 'denied' }))
        } else {
          // Keep waiting: the right request may still come (AC-3.4).
          res.writeHead(verdict.status, headers).end(page(deps.pageText('error')))
        }
      })
      const bound = await new Promise<number | undefined>((resolve) => {
        server.once('error', () => resolve(undefined))
        server.listen(port === 'any' ? 0 : port, '127.0.0.1', () => resolve((server.address() as AddressInfo).port))
      })
      if (bound === undefined) return { ok: false, reason: 'port-busy' }
      listeners.set(loginId, { server })
      return { ok: true, redirectUrl: loopbackRedirectUrl(bound) }
    },

    authorize({ loginId, url, state, serverUrl, strictState }) {
      const listener = listeners.get(loginId)
      if (!listener) return Promise.resolve({ ok: false, reason: 'cancelled' })
      if (!isAllowedOAuthUrl(url, serverUrl)) {
        close(loginId)
        return Promise.resolve({ ok: false, reason: 'bad-url' })
      }
      listener.state = state
      listener.strict = strictState === true
      return new Promise<AuthorizeResult>((resolve) => {
        const timer = deps.setTimer(() => listener.finish?.({ ok: false, reason: 'timed-out' }), deps.timeoutMs)
        listener.finish = (result) => {
          deps.clearTimer(timer)
          close(loginId)
          resolve(result)
        }
        deps.openExternal(url).catch(() => listener.finish?.({ ok: false, reason: 'browser-failed' }))
      })
    },

    cancel(loginId) {
      const listener = listeners.get(loginId)
      if (listener?.finish) listener.finish({ ok: false, reason: 'cancelled' })
      else close(loginId)
    }
  }
}
