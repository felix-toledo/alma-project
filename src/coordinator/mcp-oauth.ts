import { randomUUID } from 'node:crypto'
import { auth, discoverOAuthServerInfo, type OAuthClientProvider } from '@modelcontextprotocol/sdk/client/auth.js'
import type { OAuthClientInformationMixed, OAuthTokens } from '@modelcontextprotocol/sdk/shared/auth.js'
import type { McpManager } from './mcp'
import type { McpConnectPort } from './tools/types'
import { translate } from '../shared/i18n/messages'
import { type AuthorizeResult, type ListenResult, OAUTH_FIXED_PORT, classifyMcpFailure, credentialSlot, isAllowedOAuthUrl } from '../shared/oauth'
import type { HostRequest, McpLoginReason, OAuthHostReply } from '../shared/types'

const MAX_HOPS = 3
type FetchInput = Parameters<typeof fetch>[0]

function sameOrigin(a: string, b: string): boolean {
  try {
    return new URL(a).origin === new URL(b).origin
  } catch {
    return false
  }
}

/** Names the host only: a full URL could carry a code or a state. */
function refuse(url: string): Error {
  let where = 'invalid address'
  try {
    where = new URL(url).origin
  } catch {
    // keep the generic text
  }
  return new Error(translate('en', 'mcp.err.blockedAddress', { where }))
}

/** The refresh token inside a form-encoded token request, if this is one: concurrent calls with the same token share one request (AC-4.5). */
function refreshKey(url: string, init: RequestInit | undefined): string | undefined {
  if (init?.method?.toUpperCase() !== 'POST') return undefined
  const body = init.body
  const form = body instanceof URLSearchParams ? body : typeof body === 'string' ? new URLSearchParams(body) : undefined
  if (form?.get('grant_type') !== 'refresh_token') return undefined
  const token = form.get('refresh_token')
  return token ? `${url}\n${token}` : undefined
}

/**
 * Wraps the `fetch` handed to the SDK transport: every address (the server's own, metadata, registration, token, and every redirect
 * hop, at most 3) must pass `isAllowedOAuthUrl` (BR-13), and concurrent refreshes of one token send a single request.
 * `onRefreshTrouble` hears of a refresh that failed on the network or with a server-side status: the SDK hides that behind a
 * "log in again" path, and the caller must not mistake it for a grant that no longer works (AC-4.4).
 */
export function guardedFetch(serverUrl: string, base: typeof fetch, onRefreshTrouble?: () => void): typeof fetch {
  const inflight = new Map<string, Promise<Response>>()

  const follow = async (input: FetchInput, init: RequestInit | undefined): Promise<Response> => {
    let url = input instanceof Request ? input.url : String(input)
    let options: RequestInit = { ...init }
    for (let hop = 0; ; hop++) {
      // The server's own origin is what the person configured (it may be plain http); everything else needs the URL guard.
      if (!sameOrigin(url, serverUrl) && !isAllowedOAuthUrl(url, serverUrl)) throw refuse(url)
      const response = await base(url, { ...options, redirect: 'manual' })
      const location = response.status >= 300 && response.status < 400 ? response.headers.get('location') : null
      if (!location) return response
      if (hop >= MAX_HOPS) throw new Error(translate('en', 'mcp.err.tooManyRedirects'))
      const next = new URL(location, url)
      if (next.origin !== new URL(url).origin) {
        const headers = new Headers(options.headers)
        headers.delete('authorization')
        options = { ...options, headers }
      }
      if (response.status === 303 || ((response.status === 301 || response.status === 302) && options.method?.toUpperCase() === 'POST')) {
        options = { ...options, method: 'GET', body: undefined }
      }
      url = next.toString()
    }
  }

  return (async (input: FetchInput, init?: RequestInit) => {
    const key = refreshKey(input instanceof Request ? input.url : String(input), init)
    if (key === undefined) return follow(input, init)
    let shared = inflight.get(key)
    if (!shared) {
      shared = follow(input, init)
      shared.then(
        (response) => {
          if (response.status >= 500 || response.status === 408 || response.status === 429) onRefreshTrouble?.()
        },
        () => onRefreshTrouble?.()
      )
      inflight.set(key, shared)
      const forget = (): void => void inflight.delete(key)
      shared.then(forget, forget)
    }
    return (await shared).clone()
  }) as typeof fetch
}

// ---------------------------------------------------------------------------
// The SDK auth provider (spec 051 plan §3.5)

/** What `main` does for the coordinator during a login; implemented over `host.request`, faked in tests. */
export interface OAuthHostPort {
  listen(loginId: string, port: 'any' | number): Promise<ListenResult>
  authorize(input: { loginId: string; url: string; state: string; serverUrl: string; strictState?: boolean }): Promise<AuthorizeResult>
  cancel(loginId: string): void
  credentials: {
    get(slot: string): Promise<string | null>
    set(slot: string, value: string): Promise<void>
    delete(slot: string): Promise<void>
    deleteWhere(prefix: string): Promise<void>
  }
}

/** The sealed payload of one slot (plan §4). The person's own client id and secret live in the server entry, never here. */
export interface StoredLogin {
  tokens?: OAuthTokens & { expires_at?: number }
  client?: OAuthClientInformationMixed
  /** Stays true after the tokens are dropped, so the row says "Log in again" and a fall is noticed. */
  hadLogin?: boolean
}

export async function readStored(host: OAuthHostPort, slot: string): Promise<StoredLogin> {
  try {
    const raw = await host.credentials.get(slot)
    const parsed: unknown = raw ? JSON.parse(raw) : {}
    return parsed && typeof parsed === 'object' ? (parsed as StoredLogin) : {}
  } catch {
    return {}
  }
}

export async function writeStored(host: OAuthHostPort, slot: string, value: StoredLogin): Promise<void> {
  await host.credentials.set(slot, JSON.stringify(value))
}

/** Thrown by the passive provider when the SDK wants the browser: only a login the person started may open it. */
export class LoginRequiredError extends Error {
  constructor() {
    super(translate('en', 'mcp.err.loginRequired'))
    this.name = 'LoginRequiredError'
  }
}

export interface AuthProviderOptions {
  mode: 'passive' | 'interactive'
  name: string
  serverUrl: string
  /** The person's own app (AC-6.1); absent means dynamic registration. */
  client?: { clientId: string; clientSecret?: string }
  /** Passive: a placeholder that is never sent anywhere (the SDK skips refresh without one). Interactive: from `oauth.listen`. */
  redirectUrl: string
  host: OAuthHostPort
  loginId: string
  now(): number
  /** Interactive only: told what the browser step ended with. */
  onAuthorization?(result: AuthorizeResult): void
}

export function createMcpAuthProvider(opts: AuthProviderOptions): OAuthClientProvider {
  const slot = credentialSlot('mcp', opts.name, opts.serverUrl)
  let verifier = ''
  const interactive = opts.mode === 'interactive'
  const provider: OAuthClientProvider = {
    ...(interactive
      ? {
          state: () => randomUUID(),
          async saveClientInformation(client: OAuthClientInformationMixed) {
            await writeStored(opts.host, slot, { ...(await readStored(opts.host, slot)), client })
          }
        }
      : {}),
    get redirectUrl() {
      return opts.redirectUrl
    },
    get clientMetadata() {
      return {
        client_name: 'alma',
        redirect_uris: [opts.redirectUrl],
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'],
        token_endpoint_auth_method: opts.client?.clientSecret ? 'client_secret_post' : 'none'
      }
    },
    async clientInformation() {
      if (opts.client) return { client_id: opts.client.clientId, ...(opts.client.clientSecret ? { client_secret: opts.client.clientSecret } : {}) }
      const client = (await readStored(opts.host, slot)).client
      // A registration made for another loopback port would be refused by strict services: register again.
      if (interactive && client && 'redirect_uris' in client && !client.redirect_uris?.includes(opts.redirectUrl)) return undefined
      return client
    },
    async tokens() {
      // A login starts from nothing: old tokens stay stored until the new ones replace them (AC-5.2).
      return interactive ? undefined : (await readStored(opts.host, slot)).tokens
    },
    async saveTokens(tokens) {
      const stored = await readStored(opts.host, slot)
      const expires_at = tokens.expires_in ? opts.now() + tokens.expires_in * 1000 : undefined
      // A refresh that does not rotate the refresh token keeps the old one.
      const refresh_token = tokens.refresh_token ?? stored.tokens?.refresh_token
      await writeStored(opts.host, slot, { ...stored, hadLogin: true, tokens: { ...tokens, ...(refresh_token ? { refresh_token } : {}), ...(expires_at ? { expires_at } : {}) } })
    },
    async invalidateCredentials(scope) {
      const stored = await readStored(opts.host, slot)
      if (scope === 'tokens' || scope === 'all') delete stored.tokens
      if (scope === 'client' || scope === 'all') delete stored.client
      await writeStored(opts.host, slot, stored)
    },
    async redirectToAuthorization(url) {
      if (!interactive) throw new LoginRequiredError()
      opts.onAuthorization?.(await opts.host.authorize({ loginId: opts.loginId, url: url.toString(), state: url.searchParams.get('state') ?? '', serverUrl: opts.serverUrl }))
    },
    saveCodeVerifier(value) {
      verifier = value
    },
    codeVerifier() {
      return verifier
    }
  }
  return provider
}

/** What agents are handed (BR-3): the model must not be able to log in, log out or touch a credential. */
export type McpToolPort = Pick<McpManager, 'toolSpecs' | 'has' | 'call'>

/** A plain object with only the tool methods, so nothing else is reachable even at run time. */
export function mcpToolPort(manager: McpToolPort): McpToolPort {
  return {
    toolSpecs: () => manager.toolSpecs(),
    has: (name) => manager.has(name),
    call: (name, input, signal) => manager.call(name, input, signal)
  }
}

/**
 * What only `connect_mcp` gets besides the tool port (spec 052): the state a saved server reached. It is a second object on
 * purpose: `McpToolPort` stays free of any login method (051 AC-3.12), and this one is handed to one tool whose card the person allowed.
 */
export function mcpConnectPort(manager: Pick<McpManager, 'waitFor' | 'startLogin'>): McpConnectPort {
  return { waitFor: (name, signal, ms) => manager.waitFor(name, signal, ms), startLogin: (name) => manager.startLogin(name) }
}

const REASONS = { denied: 'denied', 'timed-out': 'timed-out', cancelled: 'cancelled', 'browser-failed': 'browser-failed', 'bad-url': 'browser-failed', 'bad-state': 'cancelled' } as const

export type LoginOutcome = { ok: true } | { ok: false; reason?: McpLoginReason; error?: unknown }

/** One login the person started: listen, discover, register, open the browser, exchange the code. Credentials are stored by the provider. */
export async function performLogin(opts: {
  name: string
  serverUrl: string
  client?: { clientId: string; clientSecret?: string }
  host: OAuthHostPort
  loginId: string
  fetch: typeof fetch
  now(): number
}): Promise<LoginOutcome> {
  const listened = await opts.host.listen(opts.loginId, opts.client ? OAUTH_FIXED_PORT : 'any')
  if (!listened.ok) return { ok: false, reason: 'port-busy' }
  let authorization: AuthorizeResult | undefined
  const provider = createMcpAuthProvider({ ...opts, mode: 'interactive', redirectUrl: listened.redirectUrl, onAuthorization: (result) => (authorization = result) })
  // A client the provider could not find means this login had to register one (spec 051 AC-6.2).
  let registering = false
  const clientInformation = provider.clientInformation.bind(provider)
  provider.clientInformation = async () => {
    const client = await clientInformation()
    if (!client) registering = true
    return client
  }
  const fetchFn = guardedFetch(opts.serverUrl, opts.fetch)
  try {
    const first = await auth(provider, { serverUrl: opts.serverUrl, fetchFn })
    if (first === 'REDIRECT') {
      if (!authorization?.ok) return { ok: false, reason: authorization ? REASONS[authorization.reason] : 'cancelled' }
      await auth(provider, { serverUrl: opts.serverUrl, authorizationCode: authorization.code, fetchFn })
    }
    return { ok: true }
  } catch (error) {
    const kind = classifyMcpFailure(error, { phase: 'login', hasAuthHeader: false, hadTokens: false })
    // Before the browser step, with no client yet, anything the service answers other than "unreachable" is its refusal to register.
    return kind === 'registration-rejected' || (kind === 'other' && registering && !authorization) ? { ok: false, reason: 'registration-rejected', error } : { ok: false, error }
  } finally {
    opts.host.cancel(opts.loginId)
  }
}

/** Asks the service to forget a token. Never throws and never blocks a logout (Q5): a service that cannot or will not is fine. */
export async function revokeBestEffort(opts: { revocationEndpoint?: string; token: string; clientId?: string; fetch: typeof fetch }): Promise<void> {
  if (!opts.revocationEndpoint) return
  try {
    const body = new URLSearchParams({ token: opts.token, token_type_hint: 'refresh_token', ...(opts.clientId ? { client_id: opts.clientId } : {}) })
    await opts.fetch(opts.revocationEndpoint, { method: 'POST', body, signal: AbortSignal.timeout(10_000) })
  } catch {
    // best effort
  }
}

/** The service's published revocation address, or undefined when it has none or cannot be reached. */
export async function discoverRevocationEndpoint(serverUrl: string, fetchFn: typeof fetch): Promise<string | undefined> {
  try {
    const info = await discoverOAuthServerInfo(serverUrl, { fetchFn })
    const endpoint = (info.authorizationServerMetadata as { revocation_endpoint?: string } | undefined)?.revocation_endpoint
    return endpoint
  } catch {
    return undefined
  }
}

/** The `OAuthHostPort` over the host requests `main` serves (`src/main/oauth/host.ts`). */
export function hostOAuthPort(request: (request: HostRequest) => Promise<{ ok: boolean; message: string }>): OAuthHostPort {
  const reply = async (r: HostRequest): Promise<OAuthHostReply> => {
    try {
      return JSON.parse((await request(r)).message) as OAuthHostReply
    } catch {
      return { ok: false, reason: 'cancelled' }
    }
  }
  return {
    async listen(loginId, port) {
      const result = await reply({ action: 'oauth.listen', loginId, port })
      return 'redirectUrl' in result ? { ok: true, redirectUrl: result.redirectUrl } : { ok: false, reason: 'port-busy' }
    },
    async authorize(input) {
      const result = await reply({ action: 'oauth.authorize', ...input })
      if ('code' in result) return { ok: true, code: result.code }
      return { ok: false, reason: 'reason' in result && result.reason !== 'port-busy' ? result.reason : 'cancelled' }
    },
    cancel(loginId) {
      void request({ action: 'oauth.cancel', loginId })
    },
    credentials: {
      async get(slot) {
        const result = await request({ action: 'credential.get', slot })
        return result.ok ? result.message : null
      },
      async set(slot, value) {
        await request({ action: 'credential.set', slot, value })
      },
      async delete(slot) {
        await request({ action: 'credential.delete', slot })
      },
      async deleteWhere(prefix) {
        await request({ action: 'credential.deleteWhere', prefix })
      }
    }
  }
}
