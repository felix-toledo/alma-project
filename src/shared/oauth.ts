// OAuth rules shared by `main`, the coordinator and the window (spec 051). Pure and browser-safe; nothing here knows about MCP (AC-9.6).
import { isPrivateHost } from './private-host'

export const OAUTH_CALLBACK_PATH = '/oauth/callback'
export const OAUTH_LOGIN_TIMEOUT_MS = 300_000
/** The one port of a login with the person's own app: they register this address once, so the number must not change. */
export const OAUTH_FIXED_PORT = 47615

/** The address the service sends the browser back to: always on this PC, never `localhost`, never another scheme (BR-4). */
export function loopbackRedirectUrl(port: number): string {
  return `http://127.0.0.1:${port}${OAUTH_CALLBACK_PATH}`
}

export type AuthorizeResult = { ok: true; code: string } | { ok: false; reason: 'denied' | 'timed-out' | 'cancelled' | 'browser-failed' | 'bad-url' | 'bad-state' }
export type ListenResult = { ok: true; redirectUrl: string } | { ok: false; reason: 'port-busy' }

export type CallbackVerdict =
  | { kind: 'code'; code: string }
  | { kind: 'denied'; error: string }
  | { kind: 'reject'; status: 400 | 404 | 405 }

const MAX_CALLBACK_URL = 4096

/** What the loopback listener does with one request; a `reject` keeps it waiting for the right one (AC-3.4). */
export function validateCallback(input: { method: string; url: string; expectedState: string }): CallbackVerdict {
  if (input.url.length > MAX_CALLBACK_URL) return { kind: 'reject', status: 400 }
  let url: URL
  try {
    url = new URL(input.url, 'http://127.0.0.1')
  } catch {
    return { kind: 'reject', status: 400 }
  }
  if (url.pathname !== OAUTH_CALLBACK_PATH) return { kind: 'reject', status: 404 }
  if (input.method !== 'GET') return { kind: 'reject', status: 405 }
  const one = (key: string): string | undefined | null => {
    const all = url.searchParams.getAll(key)
    return all.length === 0 ? undefined : all.length === 1 ? all[0] : null
  }
  const state = one('state')
  if (!state || state !== input.expectedState) return { kind: 'reject', status: 400 }
  const error = one('error')
  if (error === null) return { kind: 'reject', status: 400 }
  if (error) return { kind: 'denied', error }
  const code = one('code')
  if (!code) return { kind: 'reject', status: 400 }
  return { kind: 'code', code }
}

/**
 * Spec 046 AC-2.3: a request to the callback whose `state` is missing or not the one this login made. Only a login that asks for it
 * (`strictState`) ends on it; MCP and Google keep waiting (051 AC-3.4). A stray path, another method or a broken URL is not it.
 */
export function isWrongState(input: { method: string; url: string; expectedState: string }): boolean {
  if (input.method !== 'GET' || input.url.length > MAX_CALLBACK_URL) return false
  let url: URL
  try {
    url = new URL(input.url, 'http://127.0.0.1')
  } catch {
    return false
  }
  if (url.pathname !== OAUTH_CALLBACK_PATH) return false
  const states = url.searchParams.getAll('state')
  return states.length !== 1 || states[0] !== input.expectedState
}

/** BR-13: a URL taken from a server's metadata is `https` and public, unless the server itself is private: then only that same host (any scheme). */
export function isAllowedOAuthUrl(candidate: string, serverUrl: string): boolean {
  let url: URL
  let server: URL
  try {
    url = new URL(candidate)
    server = new URL(serverUrl)
  } catch {
    return false
  }
  if (url.username || url.password) return false
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return false
  if (isPrivateHost(server.hostname)) return url.hostname === server.hostname
  return url.protocol === 'https:' && !isPrivateHost(url.hostname)
}

/** `<kind>:<name>@<origin>`: the name is escaped so no name can imitate another name or origin (BR-6). */
export function credentialSlotPrefix(kind: string, name: string): string {
  return `${encodeURIComponent(kind)}:${encodeURIComponent(name)}@`
}

export function credentialSlot(kind: string, name: string, serverUrl: string): string {
  return credentialSlotPrefix(kind, name) + new URL(serverUrl).origin
}

export function slotOrigin(slot: string): string {
  return slot.slice(slot.indexOf('@') + 1)
}

export type McpFailureKind = 'needs-login' | 'rejected-credentials' | 'registration-rejected' | 'network-or-server' | 'other'
export interface FailureContext {
  phase: 'connect' | 'refresh' | 'login' | 'call'
  hasAuthHeader: boolean
  hadTokens: boolean
}

const NETWORK_CODES = new Set(['ECONNREFUSED', 'ENOTFOUND', 'ETIMEDOUT', 'ECONNRESET', 'EAI_AGAIN', 'EHOSTUNREACH', 'ENETUNREACH', 'UND_ERR_CONNECT_TIMEOUT'])
const GRANT_CODES = new Set(['invalid_grant', 'invalid_client', 'unauthorized_client'])

/** The error and its `cause` chain, outermost first (bounded; a cycle ends it). */
function causeChain(error: unknown): Record<string, unknown>[] {
  const chain: Record<string, unknown>[] = []
  let current: unknown = error
  while (current && typeof current === 'object' && chain.length < 8 && !chain.includes(current as Record<string, unknown>)) {
    chain.push(current as Record<string, unknown>)
    current = (current as { cause?: unknown }).cause
  }
  return chain
}

function judge(e: Record<string, unknown>, ctx: FailureContext): McpFailureKind | undefined {
  const name = typeof e.name === 'string' ? e.name : ''
  const message = typeof e.message === 'string' ? e.message : ''
  const oauth = typeof e.errorCode === 'string' ? e.errorCode : /\b(invalid_grant|invalid_client|unauthorized_client)\b/.exec(message)?.[1]
  const status = typeof e.status === 'number' ? e.status : typeof e.code === 'number' ? e.code : undefined
  if (name === 'LoginRequiredError' || /must be saveable for dynamic registration/i.test(message)) return 'needs-login'
  if (oauth && GRANT_CODES.has(oauth) && ctx.phase !== 'login') return 'needs-login'
  if (ctx.phase === 'login' && (name === 'RegistrationError' || name === 'InvalidClientMetadataError' || /dynamic client registration/i.test(message))) return 'registration-rejected'
  if (name === 'UnauthorizedError' || status === 401) return ctx.hasAuthHeader ? 'rejected-credentials' : 'needs-login'
  if (typeof e.code === 'string' && NETWORK_CODES.has(e.code)) return 'network-or-server'
  if (name === 'TimeoutError' || name === 'AbortError' || message === 'fetch failed') return 'network-or-server'
  if (status !== undefined && (status >= 500 || status === 408 || status === 429)) return 'network-or-server'
  return undefined
}

/** Tells apart "log in again", "your key was refused", "the service refused Alma" and "try again later" (AC-9.3). Duck-typed: the SDK is not imported here. */
export function classifyMcpFailure(error: unknown, ctx: FailureContext): McpFailureKind {
  for (const e of causeChain(error).reverse()) {
    const kind = judge(e, ctx)
    if (kind) return kind
  }
  return 'other'
}

/** Strips known secret values (as written, JSON-escaped and URL-encoded) from text that may become a status, an error or a log line (AC-8.2). */
export function redactSecrets(text: string, secrets: readonly string[]): string {
  const forms = new Set<string>()
  for (const secret of secrets) {
    if (!secret) continue
    forms.add(secret)
    forms.add(JSON.stringify(secret).slice(1, -1))
    forms.add(encodeURIComponent(secret))
    forms.add(new URLSearchParams({ k: secret }).toString().slice(2))
  }
  let out = text
  for (const form of [...forms].sort((a, b) => b.length - a.length)) out = out.split(form).join('***')
  return out
}

/** Structural on purpose: `McpServerStatus` (a later task) satisfies it, and this module stays free of MCP types. */
export interface ServerStateLike {
  name?: string
  state: string
  login?: { hadLogin: boolean }
}

/**
 * Which servers just fell to `needs-login` after having been logged in, and so deserve one notice per app session (AC-4.6, Q10).
 * A server seen for the first time, one that never had a login, or one already noticed says nothing; the set forgets a server
 * once it stops needing login or disappears, so a later fall is noticed again.
 */
export function loginNotices(
  prev: readonly ServerStateLike[],
  next: readonly ServerStateLike[],
  noticed: ReadonlySet<string>
): { names: string[]; noticed: Set<string> } {
  const before = new Map(prev.map((s) => [s.name, s.state]))
  const names: string[] = []
  const kept = new Set<string>()
  for (const s of next) {
    if (s.state !== 'needs-login' || !s.name) continue
    if (noticed.has(s.name)) kept.add(s.name)
    else if (s.login?.hadLogin && before.has(s.name) && before.get(s.name) !== 'needs-login') {
      names.push(s.name)
      kept.add(s.name)
    }
  }
  return { names, noticed: kept }
}


export function mcpSidebarSummary(servers: readonly ServerStateLike[]): { connected: number; failing: number; needsLogin: number } {
  const count = (state: string): number => servers.filter((s) => s.state === state).length
  return { connected: count('connected'), failing: count('error'), needsLogin: count('needs-login') }
}

/** Wait before each automatic reconnection of a remote server that is down (Q8): 5 s, 30 s, 2 min, 10 min, then it stops. */
export const MCP_RETRY_DELAYS_MS = [5_000, 30_000, 120_000, 600_000] as const

export function nextRetryDelay(attempt: number): number | undefined {
  return Number.isInteger(attempt) ? MCP_RETRY_DELAYS_MS[attempt] : undefined
}

/** Only a remote server that is unreachable or failing server-side is retried; a login or a refused key needs the person (AC-7.1). */
export function shouldAutoRetry(config: { type: string; enabled: boolean }, kind: string): boolean {
  return config.type === 'http' && config.enabled && kind === 'network-or-server'
}
