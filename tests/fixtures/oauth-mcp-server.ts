// A streamable-HTTP MCP server plus a small OAuth server, for specs 051 and later. Bound to 127.0.0.1 only; one tool, `ping`.
// The consent, registration, token and revocation endpoints are minimal hand-written handlers; `stats` counts every hit.
import { createHash, randomBytes } from 'node:crypto'
import { createServer, type IncomingMessage, type Server as HttpServer, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js'

export interface OAuthFixtureOptions {
  auth: 'none' | 'static-bearer' | 'oauth'
  /** `true`: the registration endpoint works; `false`: the metadata has none; `'rejects'`: it answers 403. */
  dynamicRegistration: boolean | 'rejects'
  tokenTtlMs: number
  refresh: 'ok' | 'invalid_grant' | 'server-error' | 'slow'
  revocation: 'ok' | 'fails' | 'absent'
  consent: 'accept' | 'deny'
  /** The accepted value of `Authorization: Bearer ...` in `static-bearer` mode. */
  bearer: string
  /** A client the person registered by hand (their own app); accepted at the authorization and token endpoints. */
  clientId: string
  clientSecret?: string
}

export interface OAuthFixtureStats {
  discovery: number
  registrations: number
  authorizations: number
  codeExchanges: number
  refreshes: number
  revocations: number
  mcpRequests: number
  mcpUnauthorized: number
}

export interface OAuthFixture {
  /** The MCP endpoint, `http://127.0.0.1:<port>/mcp`. */
  url: string
  origin: string
  stats: OAuthFixtureStats
  options: OAuthFixtureOptions
  /** Every access token the server ever issued, for planting as a sentinel. */
  issued: { access: string[]; refresh: string[] }
  /** Makes every access token already issued expire now. */
  expireAccessTokens(): void
  /** Forgets every refresh token: the next refresh answers `invalid_grant`. */
  revokeEverything(): void
  stop(): Promise<void>
}

const defaults: OAuthFixtureOptions = {
  auth: 'oauth',
  dynamicRegistration: true,
  tokenTtlMs: 3_600_000,
  refresh: 'ok',
  revocation: 'ok',
  consent: 'accept',
  bearer: 'static-secret',
  clientId: 'own-app-id'
}

const token = (prefix: string): string => `${prefix}-${randomBytes(12).toString('hex')}`

async function body(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = []
  for await (const chunk of req) chunks.push(chunk as Buffer)
  return Buffer.concat(chunks).toString('utf8')
}

function json(res: ServerResponse, status: number, value: unknown, headers: Record<string, string> = {}): void {
  res.writeHead(status, { 'content-type': 'application/json', ...headers })
  res.end(JSON.stringify(value))
}

export async function startOAuthMcpServer(overrides: Partial<OAuthFixtureOptions> = {}): Promise<OAuthFixture> {
  const options: OAuthFixtureOptions = { ...defaults, ...overrides }
  const stats: OAuthFixtureStats = { discovery: 0, registrations: 0, authorizations: 0, codeExchanges: 0, refreshes: 0, revocations: 0, mcpRequests: 0, mcpUnauthorized: 0 }
  const issued = { access: [] as string[], refresh: [] as string[] }
  const accessTokens = new Map<string, number>()
  const refreshTokens = new Set<string>()
  const codes = new Map<string, { challenge: string; redirectUri: string; clientId: string }>()
  const clients = new Set<string>()
  let base = ''

  const issue = (clientId: string): Record<string, unknown> => {
    const access = token('access')
    const refresh = token('refresh')
    issued.access.push(access)
    issued.refresh.push(refresh)
    accessTokens.set(access, Date.now() + options.tokenTtlMs)
    refreshTokens.add(refresh)
    void clientId
    return { access_token: access, refresh_token: refresh, token_type: 'Bearer', expires_in: Math.max(1, Math.round(options.tokenTtlMs / 1000)) }
  }

  const mcp = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    stats.mcpRequests++
    const header = req.headers.authorization ?? ''
    let allowed = options.auth === 'none'
    if (options.auth === 'static-bearer') allowed = header === `Bearer ${options.bearer}`
    if (options.auth === 'oauth') {
      const expiresAt = accessTokens.get(header.replace(/^Bearer /, ''))
      allowed = expiresAt !== undefined && expiresAt > Date.now()
    }
    if (!allowed) {
      stats.mcpUnauthorized++
      const challenge: Record<string, string> = options.auth === 'oauth' ? { 'www-authenticate': `Bearer resource_metadata="${base}/.well-known/oauth-protected-resource"` } : {}
      return json(res, 401, { error: 'unauthorized' }, challenge)
    }
    if (req.method !== 'POST') {
      res.writeHead(405).end()
      return
    }
    const server = new Server({ name: 'oauth-fixture', version: '1.0.0' }, { capabilities: { tools: {} } })
    server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: [{ name: 'ping', description: 'Answers pong', inputSchema: { type: 'object', properties: {} } }] }))
    server.setRequestHandler(CallToolRequestSchema, async () => ({ content: [{ type: 'text', text: 'pong' }] }))
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
    res.on('close', () => void transport.close())
    await server.connect(transport)
    await transport.handleRequest(req, res, JSON.parse((await body(req)) || '{}'))
  }

  const authorize = (url: URL, res: ServerResponse): void => {
    stats.authorizations++
    const p = url.searchParams
    const clientId = p.get('client_id') ?? ''
    const redirect = p.get('redirect_uri') ?? ''
    if (!(clients.has(clientId) || clientId === options.clientId) || !redirect) return json(res, 400, { error: 'invalid_client' })
    const target = new URL(redirect)
    if (p.get('state')) target.searchParams.set('state', p.get('state') as string)
    if (options.consent === 'deny') target.searchParams.set('error', 'access_denied')
    else {
      const code = token('code')
      codes.set(code, { challenge: p.get('code_challenge') ?? '', redirectUri: redirect, clientId })
      target.searchParams.set('code', code)
    }
    res.writeHead(302, { location: target.toString() }).end()
  }

  const tokenEndpoint = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const form = new URLSearchParams(await body(req))
    const basic = /^Basic (.+)$/.exec(req.headers.authorization ?? '')?.[1]
    const [basicId, basicSecret] = basic ? Buffer.from(basic, 'base64').toString().split(':') : []
    const clientId = form.get('client_id') ?? basicId ?? ''
    const secret = form.get('client_secret') ?? basicSecret
    if (clientId === options.clientId && options.clientSecret !== undefined && secret !== options.clientSecret) return json(res, 401, { error: 'invalid_client' })
    if (form.get('grant_type') === 'refresh_token') {
      stats.refreshes++
      if (options.refresh === 'server-error') return json(res, 500, { error: 'server_error' })
      if (options.refresh === 'slow') await new Promise((resolve) => setTimeout(resolve, 150))
      const refresh = form.get('refresh_token') ?? ''
      if (options.refresh === 'invalid_grant' || !refreshTokens.delete(refresh)) return json(res, 400, { error: 'invalid_grant' })
      return json(res, 200, issue(clientId))
    }
    stats.codeExchanges++
    const entry = codes.get(form.get('code') ?? '')
    codes.delete(form.get('code') ?? '')
    const verifier = form.get('code_verifier') ?? ''
    const challenge = createHash('sha256').update(verifier).digest('base64url')
    if (!entry || entry.challenge !== challenge || entry.redirectUri !== form.get('redirect_uri')) return json(res, 400, { error: 'invalid_grant' })
    return json(res, 200, issue(clientId))
  }

  const handler = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const url = new URL(req.url ?? '/', base)
    const path = url.pathname
    if (path === '/mcp') return mcp(req, res)
    if (path.startsWith('/.well-known/oauth-protected-resource')) {
      stats.discovery++
      return json(res, 200, { resource: `${base}/mcp`, authorization_servers: [base] })
    }
    if (path.startsWith('/.well-known/oauth-authorization-server')) {
      stats.discovery++
      return json(res, 200, {
        issuer: base,
        authorization_endpoint: `${base}/authorize`,
        token_endpoint: `${base}/token`,
        ...(options.dynamicRegistration === false ? {} : { registration_endpoint: `${base}/register` }),
        ...(options.revocation === 'absent' ? {} : { revocation_endpoint: `${base}/revoke` }),
        response_types_supported: ['code'],
        grant_types_supported: ['authorization_code', 'refresh_token'],
        code_challenge_methods_supported: ['S256'],
        token_endpoint_auth_methods_supported: ['none', 'client_secret_post', 'client_secret_basic']
      })
    }
    if (path === '/register' && req.method === 'POST') {
      stats.registrations++
      if (options.dynamicRegistration === 'rejects') return json(res, 403, { error: 'access_denied', error_description: 'an admin must approve new apps' })
      const metadata = JSON.parse((await body(req)) || '{}') as Record<string, unknown>
      const clientId = token('client')
      clients.add(clientId)
      return json(res, 201, { ...metadata, client_id: clientId, token_endpoint_auth_method: 'none' })
    }
    if (path === '/authorize') return authorize(url, res)
    if (path === '/token' && req.method === 'POST') return tokenEndpoint(req, res)
    if (path === '/revoke' && req.method === 'POST') {
      stats.revocations++
      await body(req)
      if (options.revocation === 'fails') return json(res, 500, { error: 'server_error' })
      res.writeHead(200).end()
      return
    }
    res.writeHead(404).end()
  }

  const http: HttpServer = createServer((req, res) => {
    handler(req, res).catch(() => {
      if (!res.headersSent) res.writeHead(500)
      res.end()
    })
  })
  await new Promise<void>((resolve) => http.listen(0, '127.0.0.1', resolve))
  base = `http://127.0.0.1:${(http.address() as AddressInfo).port}`

  return {
    url: `${base}/mcp`,
    origin: base,
    stats,
    options,
    issued,
    expireAccessTokens: () => accessTokens.forEach((_, key) => accessTokens.set(key, 0)),
    revokeEverything: () => refreshTokens.clear(),
    stop: () =>
      new Promise<void>((resolve) => {
        http.closeAllConnections()
        http.close(() => resolve())
      })
  }
}

/** Stands in for the system browser: follows the authorization URL, then hits the loopback redirect it was sent to. */
export function fakeBrowser(): { open(url: string): Promise<void>; opened: string[] } {
  const opened: string[] = []
  return {
    opened,
    async open(url: string): Promise<void> {
      opened.push(url)
      const consent = await fetch(url, { redirect: 'manual' })
      const location = consent.headers.get('location')
      if (location) await fetch(location).then((r) => r.arrayBuffer())
    }
  }
}
