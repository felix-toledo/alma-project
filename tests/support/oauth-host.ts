import { join } from 'node:path'
import type { OAuthHostPort } from '../../src/coordinator/mcp-oauth'
import { createCredentialStore } from '../../src/main/oauth/credentials'
import { createLoopback } from '../../src/main/oauth/loopback'
import { OAUTH_LOGIN_TIMEOUT_MS } from '../../src/shared/oauth'

/** An in-memory `OAuthHostPort`: credentials in a map, `authorize` supplied by the test (default: the login never gets a browser). */
export function fakeOAuthHost(over: Partial<Pick<OAuthHostPort, 'listen' | 'authorize'>> = {}): OAuthHostPort & { slots: Map<string, string>; calls: string[] } {
  const slots = new Map<string, string>()
  const calls: string[] = []
  return {
    slots,
    calls,
    listen: async (loginId, port) => {
      calls.push('listen')
      return over.listen ? over.listen(loginId, port) : { ok: true, redirectUrl: 'http://127.0.0.1:1/oauth/callback' }
    },
    authorize: async (input) => {
      calls.push('authorize')
      return over.authorize ? over.authorize(input) : { ok: false, reason: 'cancelled' }
    },
    cancel: () => {
      calls.push('cancel')
    },
    credentials: {
      get: async (slot) => slots.get(slot) ?? null,
      set: async (slot, value) => void slots.set(slot, value),
      delete: async (slot) => void slots.delete(slot),
      deleteWhere: async (prefix) => {
        for (const slot of [...slots.keys()]) if (slot.startsWith(prefix)) slots.delete(slot)
      }
    }
  }
}

/** What the person's browser would do after accepting: follow the consent page and read the redirect it points at. */
export async function followConsent(url: string): Promise<{ code?: string; state?: string; error?: string }> {
  const consent = await fetch(url, { redirect: 'manual' })
  const back = new URL(consent.headers.get('location') ?? 'http://127.0.0.1/')
  return { code: back.searchParams.get('code') ?? undefined, state: back.searchParams.get('state') ?? undefined, error: back.searchParams.get('error') ?? undefined }
}

const seal = (text: string): string => `enc:${Buffer.from(text.split('').reverse().join('')).toString('base64')}`
const open = (cipher: string): string => Buffer.from(cipher.slice(4), 'base64').toString().split('').reverse().join('')

/** The real listener and the real credential store (sealed with a reversible fake) behind the port the coordinator uses, the way main serves it over `host.request`. */
export function realOAuthHost(dir: string, openExternal: (url: string) => Promise<void>): { host: OAuthHostPort; credentialFile: string } {
  const credentialFile = join(dir, 'oauth-credentials.json')
  const store = createCredentialStore({ file: credentialFile, seal, open })
  const loopback = createLoopback({
    openExternal,
    timeoutMs: OAUTH_LOGIN_TIMEOUT_MS,
    setTimer: setTimeout,
    clearTimer: (handle) => clearTimeout(handle as NodeJS.Timeout),
    pageText: () => 'ok'
  })
  return {
    credentialFile,
    host: {
      listen: (id, port) => loopback.listen(id, port),
      authorize: (input) => loopback.authorize(input),
      cancel: (id) => loopback.cancel(id),
      credentials: {
        get: async (slot) => store.get(slot) ?? null,
        set: async (slot, value) => store.set(slot, value),
        delete: async (slot) => store.delete(slot),
        deleteWhere: async (prefix) => store.deleteWhere(prefix)
      }
    }
  }
}
