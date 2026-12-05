import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { getDefaultEnvironment, StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import type { AuditEvent } from '../shared/audit'
import type { McpLoginView, McpServerConfig, McpServerStatus } from '../shared/types'
import type { Language } from '../shared/i18n/language'
import { translate } from '../shared/i18n/messages'
import { OAUTH_FIXED_PORT, classifyMcpFailure, credentialSlot, credentialSlotPrefix, loopbackRedirectUrl, nextRetryDelay, redactSecrets, shouldAutoRetry, type McpFailureKind } from '../shared/oauth'
import { createMcpAuthProvider, discoverRevocationEndpoint, guardedFetch, performLogin, readStored, revokeBestEffort, type OAuthHostPort, type StoredLogin } from './mcp-oauth'
import { ToolError } from './tools/types'
import type { ToolSpec } from './providers/types'

interface McpTool {
  qualifiedName: string
  server: string
  name: string
  description: string
  inputSchema: Record<string, unknown>
}

interface ServerEntry {
  configKey: string
  config: McpServerConfig
  /** The last refresh failed on the network or with a 5xx: not a reason to ask for a login. */
  refreshTrouble?: boolean
  client?: Client
  retryTimer?: unknown
  status: McpServerStatus
  tools: McpTool[]
}

/** Provider tool names allow [a-zA-Z0-9_-] and OpenAI caps them at 64 characters. */
function qualify(server: string, tool: string): string {
  const clean = (s: string): string => s.replace(/[^a-zA-Z0-9_-]/g, '_')
  return `mcp__${clean(server)}__${clean(tool)}`.slice(0, 64)
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** Connects to the user's MCP servers and exposes their tools to agents. */
/** The status of a server whose connection closed, in the app language. */
export function closedStatus(name: string, language: Language): McpServerStatus {
  return { name, state: 'error', error: translate(language, 'mcp.closed'), tools: [] }
}

/** What the OAuth login needs from outside; every part is optional so stdio-only callers and tests need none. */
export interface McpDeps {
  host?: OAuthHostPort
  fetch?: typeof fetch
  now?: () => number
  /** One line in the audit trail: the server name and an outcome, never a URL, code, state or token (AC-8.1). */
  audit?: (event: AuditEvent) => void
  /** How long `startLogin` watches for a login that fails right away (browser or listener); tests shorten it. */
  loginStartMs?: number
  /** Timers for the automatic reconnection (spec 051 AC-7.1); tests drive them by hand. */
  scheduler?: { set(fn: () => void, ms: number): unknown; clear(handle: unknown): void }
}

const originOf = (config: McpServerConfig): string | undefined => {
  try {
    return config.type === 'http' ? new URL(config.url).origin : undefined
  } catch {
    return undefined
  }
}

const hasAuthHeader = (config: McpServerConfig): boolean => config.type === 'http' && Object.keys(config.headers ?? {}).some((key) => key.toLowerCase() === 'authorization')

/** Every value that must never reach an error text or a status. */
function secretsOf(config: McpServerConfig, stored: StoredLogin): string[] {
  const values = Object.values((config.type === 'stdio' ? config.env : config.headers) ?? {})
  if (config.type === 'http' && config.clientSecret) values.push(config.clientSecret)
  const { tokens, client } = stored
  for (const secret of [tokens?.access_token, tokens?.refresh_token, client && 'client_secret' in client ? client.client_secret : undefined]) if (secret) values.push(secret)
  return values
}

/** The fixed address is shown only to someone who has their own app, or needs one (AC-6.3). */
const loginView = (stored: StoredLogin, config: McpServerConfig, over: Partial<McpLoginView> = {}): McpLoginView => {
  const needsOwnApp = over.needsOwnApp ?? false
  return {
    waiting: false,
    hadLogin: Boolean(stored.hadLogin || stored.tokens),
    loggedIn: Boolean(stored.tokens),
    needsOwnApp,
    ...(config.type === 'http' && (config.clientId || needsOwnApp) ? { redirectUrl: loopbackRedirectUrl(OAUTH_FIXED_PORT) } : {}),
    ...over
  }
}

export class McpManager {
  private servers = new Map<string, ServerEntry>()

  constructor(
    private onStatus: (servers: McpServerStatus[]) => void,
    private language: () => Language = () => 'es',
    private deps: McpDeps = {}
  ) {}

  statuses(): McpServerStatus[] {
    return [...this.servers.values()].map((entry) => entry.status)
  }

  private waiters = new Set<() => void>()

  /**
   * The state a server reaches after it was saved (spec 052 AC-7.3): the first one that is not `connecting`, or while the
   * entry is not there yet, or is the closing of the one it replaces. After `ms` or an abort, whatever it is (a server
   * still connecting reads as `connecting`). A login is never waited for: `needs-login` is already final.
   */
  waitFor(name: string, signal: AbortSignal, ms: number): Promise<McpServerStatus> {
    const current = (): McpServerStatus => this.servers.get(name)?.status ?? { name, state: 'connecting', tools: [] }
    const settled = (): boolean => {
      const state = this.servers.get(name)?.status.state
      return state !== undefined && state !== 'connecting' && state !== 'disabled'
    }
    return new Promise((resolve) => {
      let timer: ReturnType<typeof setTimeout> | undefined
      const finish = (): void => {
        if (timer) clearTimeout(timer)
        this.waiters.delete(check)
        signal.removeEventListener('abort', finish)
        resolve(current())
      }
      const check = (): void => {
        if (settled()) finish()
      }
      if (signal.aborted || settled()) return resolve(current())
      this.waiters.add(check)
      signal.addEventListener('abort', finish)
      timer = setTimeout(finish, ms)
    })
  }

  toolSpecs(): ToolSpec[] {
    return this.allTools().map((tool) => ({
      name: tool.qualifiedName,
      description: `[MCP ${tool.server}] ${tool.description}`.slice(0, 1024),
      inputSchema: tool.inputSchema
    }))
  }

  has(qualifiedName: string): boolean {
    return this.allTools().some((tool) => tool.qualifiedName === qualifiedName)
  }

  private allTools(): McpTool[] {
    return [...this.servers.values()].flatMap((entry) => (entry.status.state === 'connected' ? entry.tools : []))
  }

  /** Brings connections in line with the configuration: connect new or changed servers, close removed ones. */
  async sync(configs: Record<string, McpServerConfig>, force = false): Promise<void> {
    const work: Promise<void>[] = []
    for (const [name, entry] of this.servers) {
      if (!configs[name]) {
        this.servers.delete(name)
        work.push(this.close(entry), this.forgetLogin(name))
      }
    }
    for (const [name, config] of Object.entries(configs)) {
      const configKey = JSON.stringify(config)
      const existing = this.servers.get(name)
      if (existing && existing.configKey === configKey && !force) continue
      if (existing) work.push(this.close(existing))
      // A login belongs to one name at one origin: another address starts from nothing (spec 051 AC-3.10).
      const moved = existing && originOf(existing.config) && originOf(existing.config) !== originOf(config)
      work.push((moved ? this.forgetLogin(name) : Promise.resolve()).then(() => this.connect(name, config, configKey, 0)))
    }
    this.emit()
    await Promise.all(work)
  }

  private async connect(name: string, config: McpServerConfig, configKey: string, attempt = 0): Promise<void> {
    const entry: ServerEntry = { configKey, config, tools: [], status: { name, state: 'connecting', tools: [] } }
    if (!config.enabled) entry.status.state = 'disabled'
    this.servers.set(name, entry)
    this.emit()
    if (!config.enabled) return

    const client = new Client({ name: 'alma', version: '0.1.0' })
    // A server with its own Authorization header never starts OAuth (spec 051 AC-2.1); one without may need a login.
    const host = config.type === 'http' && !hasAuthHeader(config) ? this.deps.host : undefined
    let slot: string | undefined
    let stored: StoredLogin = {}
    try {
      slot = config.type === 'http' && host ? credentialSlot('mcp', name, config.url) : undefined
      stored = host && slot ? await readStored(host, slot) : {}
      const transport =
        config.type === 'stdio'
          ? new StdioClientTransport({
              command: config.command,
              args: config.args ?? [],
              env: { ...getDefaultEnvironment(), ...config.env },
              cwd: config.cwd || undefined,
              stderr: 'pipe'
            })
          : new StreamableHTTPClientTransport(new URL(config.url), {
              requestInit: { headers: config.headers ?? {} },
              ...(host
                ? {
                    fetch: guardedFetch(config.url, this.deps.fetch ?? fetch, () => (entry.refreshTrouble = true)),
                    authProvider: createMcpAuthProvider({
                      mode: 'passive',
                      name,
                      serverUrl: config.url,
                      client: config.clientId ? { clientId: config.clientId, clientSecret: config.clientSecret } : undefined,
                      redirectUrl: loopbackRedirectUrl(OAUTH_FIXED_PORT),
                      host,
                      loginId: '',
                      now: this.deps.now ?? Date.now
                    })
                  }
                : {})
            })
      // A cold `npx` install of a big package (monday-api-mcp) takes ~40 s on this machine: 30 s timed it out every time.
      await client.connect(transport, { timeout: config.type === 'stdio' ? 120_000 : 30_000 })
      const allow = config.tools?.length ? new Set(config.tools) : undefined
      const tools = (await client.listTools()).tools.filter((tool) => !allow || allow.has(tool.name))
      if (this.servers.get(name) !== entry) {
        await client.close()
        return
      }
      entry.client = client
      entry.tools = tools.map((tool) => ({
        qualifiedName: qualify(name, tool.name),
        server: name,
        name: tool.name,
        description: tool.description ?? tool.name,
        inputSchema: tool.inputSchema as Record<string, unknown>
      }))
      entry.status = {
        name,
        state: 'connected',
        tools: tools.map((tool) => ({ name: tool.name, description: tool.description })),
        ...(host && slot ? { login: loginView(await readStored(host, slot), config) } : {})
      }
      client.onclose = () => {
        if (this.servers.get(name) === entry && entry.status.state === 'connected') {
          entry.status = closedStatus(name, this.language())
          this.retryLater(entry, name, 'network-or-server', 0)
          this.emit()
        }
      }
    } catch (error) {
      await client.close().catch(() => {})
      if (this.servers.get(name) === entry) {
        const judged = classifyMcpFailure(error, { phase: 'connect', hasAuthHeader: hasAuthHeader(config), hadTokens: Boolean(stored.tokens) })
        const kind = judged === 'needs-login' && entry.refreshTrouble ? 'network-or-server' : judged
        if (kind === 'needs-login' && host) {
          if (stored.tokens) this.record('mcp.login', name, 'error', 'refresh-failed')
          entry.status = { name, state: 'needs-login', tools: [], login: loginView(stored, config) }
        } else {
          const text = kind === 'rejected-credentials' ? translate(this.language(), 'mcp.credentialsRejected') : redactSecrets(describeError(error), secretsOf(config, stored))
          entry.status = { name, state: 'error', error: text, tools: [] }
          this.retryLater(entry, name, kind, attempt)
        }
      }
    }
    this.emit()
  }

  /** An http server that failed or dropped for a network or server reason is tried again later; each failure waits longer, the last one stays `error` (AC-7.1). */
  private retryLater(entry: ServerEntry, name: string, kind: McpFailureKind, attempt: number): void {
    const delay = nextRetryDelay(attempt)
    if (delay === undefined || !shouldAutoRetry(entry.config, kind)) return
    const set = this.deps.scheduler?.set ?? ((fn: () => void, ms: number) => setTimeout(fn, ms))
    entry.retryTimer = set(() => {
      entry.retryTimer = undefined
      if (this.servers.get(name) === entry) void this.connect(name, entry.config, entry.configKey, attempt + 1)
    }, delay)
  }

  /** Forgets the stored login: the service is asked to revoke (best effort), the tokens go, the registration stays (AC-5.1). */
  async logout(name: string): Promise<void> {
    const entry = this.servers.get(name)
    const host = this.deps.host
    const config = entry?.config
    if (!entry || !host || config?.type !== 'http' || hasAuthHeader(config)) return
    this.cancelLogin(name)
    const slot = credentialSlot('mcp', name, config.url)
    const stored = await readStored(host, slot)
    const fetchFn = guardedFetch(config.url, this.deps.fetch ?? fetch)
    const token = stored.tokens?.refresh_token ?? stored.tokens?.access_token
    if (token) {
      const clientId = config.clientId ?? (stored.client?.client_id)
      await revokeBestEffort({ revocationEndpoint: await discoverRevocationEndpoint(config.url, fetchFn), token, clientId, fetch: fetchFn })
    }
    delete stored.tokens
    await host.credentials.set(slot, JSON.stringify({ ...stored, hadLogin: true }))
    this.record('mcp.logout', name, 'ok')
    await entry.client?.close().catch(() => {})
    if (this.servers.get(name) === entry) await this.connect(name, config, entry.configKey)
  }

  private loginSeq = 0

  private record(action: 'mcp.login' | 'mcp.logout', name: string, outcome: AuditEvent['outcome'], result?: string): void {
    this.deps.audit?.({ action, actor: 'user', target: name, outcome, ...(result ? { detail: { result } } : {}) })
  }

  private async forgetLogin(name: string): Promise<void> {
    this.cancelLogin(name)
    await this.deps.host?.credentials.deleteWhere(credentialSlotPrefix('mcp', name))
  }
  /** The login waiting for each server, by name. */
  private logins = new Map<string, string>()

  /**
   * The login `connect_mcp` hands off to once the person allowed its card (spec 052 AC-7.1; the card is the person's action,
   * 051 BR-3). `started` while the browser is waiting; `unavailable` when this server cannot log in or the login ended
   * at once without success (no browser, the listener failed). It never waits for the person to finish.
   */
  async startLogin(name: string): Promise<'started' | 'unavailable'> {
    const entry = this.servers.get(name)
    if (!entry || !this.deps.host || entry.config.type !== 'http' || hasAuthHeader(entry.config) || entry.status.state !== 'needs-login') return 'unavailable'
    const ended = this.login(name).then(() => 'ended' as const)
    let timer: ReturnType<typeof setTimeout> | undefined
    const early = await Promise.race([ended, new Promise<'waiting'>((resolve) => (timer = setTimeout(() => resolve('waiting'), this.deps.loginStartMs ?? 1_500)))])
    clearTimeout(timer)
    const status = this.servers.get(name)?.status
    return early === 'ended' && status?.state !== 'connected' ? 'unavailable' : 'started'
  }

  cancelLogin(name: string): void {
    const id = this.logins.get(name)
    if (id) this.deps.host?.cancel(id)
  }

  /** The only way a browser opens for a login (BR-3): the window's request, or a chat card the person allowed. */
  async login(name: string): Promise<void> {
    const entry = this.servers.get(name)
    const host = this.deps.host
    const config = entry?.config
    if (!entry || !host || config?.type !== 'http' || hasAuthHeader(config)) return
    this.cancelLogin(name)
    const base = entry.status.login ?? loginView({}, config)
    entry.status = { ...entry.status, login: { ...base, waiting: true, reason: undefined } }
    this.emit()
    const loginId = `${name}#${++this.loginSeq}`
    this.logins.set(name, loginId)
    this.record('mcp.login', name, 'ok', 'started')
    const outcome = await performLogin({
      name,
      serverUrl: config.url,
      client: config.clientId ? { clientId: config.clientId, clientSecret: config.clientSecret } : undefined,
      host,
      loginId,
      fetch: this.deps.fetch ?? fetch,
      now: this.deps.now ?? Date.now
    })
    if (outcome.ok) this.record('mcp.login', name, 'ok', 'succeeded')
    else this.record('mcp.login', name, outcome.reason === 'denied' || outcome.reason === 'cancelled' ? 'denied' : 'error', outcome.reason ?? 'failed')
    // A newer login took over (AC-3.13): this one's ending is not shown.
    if (this.logins.get(name) !== loginId) return
    this.logins.delete(name)
    if (this.servers.get(name) !== entry) return
    if (outcome.ok) {
      await entry.client?.close().catch(() => {})
      await this.connect(name, config, entry.configKey)
      return
    }
    entry.status = { ...entry.status, login: { ...base, ...loginView({}, config, { needsOwnApp: base.needsOwnApp || outcome.reason === 'registration-rejected' }), waiting: false, hadLogin: base.hadLogin, loggedIn: base.loggedIn, reason: outcome.reason } }
    this.emit()
  }

  private async close(entry: ServerEntry): Promise<void> {
    if (entry.retryTimer !== undefined) (this.deps.scheduler?.clear ?? ((h: unknown) => clearTimeout(h as NodeJS.Timeout)))(entry.retryTimer)
    entry.retryTimer = undefined
    entry.status = { ...entry.status, state: 'disabled', tools: [] }
    await entry.client?.close().catch(() => {})
  }

  async call(qualifiedName: string, input: unknown, signal: AbortSignal): Promise<{ text: string; isError: boolean }> {
    for (const entry of this.servers.values()) {
      const tool = entry.tools.find((t) => t.qualifiedName === qualifiedName)
      if (!tool || !entry.client) continue
      entry.refreshTrouble = false
      const result = await entry.client
        .callTool({ name: tool.name, arguments: (input ?? {}) as Record<string, unknown> }, undefined, { signal, timeout: 300_000 })
        .catch((error: unknown) => this.callFailed(entry, error))
      const parts: string[] = []
      const content = Array.isArray(result.content) ? result.content : []
      for (const item of content as { type: string; text?: string; resource?: { uri?: string; text?: string } }[]) {
        if (item.type === 'text' && item.text) parts.push(item.text)
        else if (item.type === 'resource' && item.resource) parts.push(item.resource.text ?? `[recurso ${item.resource.uri}]`)
        else parts.push(`[contenido ${item.type} omitido]`)
      }
      if (parts.length === 0 && 'structuredContent' in result && result.structuredContent) {
        parts.push(JSON.stringify(result.structuredContent, null, 2))
      }
      return { text: parts.join('\n') || '(no content)', isError: result.isError === true }
    }
    throw new ToolError('tool.mcp.unavailable', { name: qualifiedName })
  }

  /** A grant that no longer works mid-run (spec 051 AC-4.3): the tools go, the row asks for a login, the run gets a plain error. */
  private async callFailed(entry: ServerEntry, error: unknown): Promise<never> {
    const { config } = entry
    const host = this.deps.host
    const name = entry.status.name
    if (host && config.type === 'http' && !hasAuthHeader(config) && !entry.refreshTrouble && classifyMcpFailure(error, { phase: 'call', hasAuthHeader: false, hadTokens: true }) === 'needs-login') {
      const slot = credentialSlot('mcp', name, config.url)
      const stored = await readStored(host, slot)
      delete stored.tokens
      await host.credentials.set(slot, JSON.stringify({ ...stored, hadLogin: true }))
      this.record('mcp.login', name, 'error', 'refresh-failed')
      entry.tools = []
      entry.status = { name, state: 'needs-login', tools: [], login: loginView({ ...stored, hadLogin: true }, config, { reason: 'expired' }) }
      const client = entry.client
      entry.client = undefined
      void client?.close().catch(() => {})
      this.emit()
      throw new ToolError('tool.mcp.needsLogin', { name })
    }
    throw error
  }

  async closeAll(): Promise<void> {
    await Promise.all([...this.servers.values()].map((entry) => this.close(entry)))
  }

  private emit(): void {
    this.onStatus(this.statuses())
    for (const check of [...this.waiters]) check()
  }
}
