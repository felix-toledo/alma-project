import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import type { OAuthClientProvider } from '@modelcontextprotocol/sdk/client/auth.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import type { OAuthClientInformationMixed, OAuthTokens } from '@modelcontextprotocol/sdk/shared/auth.js'
import { afterEach, describe, expect, it } from 'vitest'
import { startOAuthMcpServer, type OAuthFixture } from './fixtures/oauth-mcp-server'

let fixture: OAuthFixture | undefined
afterEach(async () => {
  await fixture?.stop()
  fixture = undefined
})

async function ping(client: Client): Promise<string> {
  const tools = (await client.listTools()).tools.map((t) => t.name)
  expect(tools).toEqual(['ping'])
  const result = await client.callTool({ name: 'ping', arguments: {} })
  return (result.content as { text: string }[])[0].text
}

/** A provider that keeps everything in memory and, when asked to go to the browser, follows the consent redirect by itself. */
function memoryProvider(): OAuthClientProvider & { code?: string; tokens_?: OAuthTokens } {
  let client: OAuthClientInformationMixed | undefined
  let verifier = ''
  const provider = {
    code: undefined as string | undefined,
    tokens_: undefined as OAuthTokens | undefined,
    redirectUrl: 'http://127.0.0.1:1/oauth/callback',
    clientMetadata: { client_name: 'alma', redirect_uris: ['http://127.0.0.1:1/oauth/callback'], token_endpoint_auth_method: 'none' },
    clientInformation: () => client,
    saveClientInformation: (info: OAuthClientInformationMixed) => {
      client = info
    },
    tokens: () => provider.tokens_,
    saveTokens: (t: OAuthTokens) => {
      provider.tokens_ = t
    },
    saveCodeVerifier: (v: string) => {
      verifier = v
    },
    codeVerifier: () => verifier,
    redirectToAuthorization: async (url: URL) => {
      const consent = await fetch(url, { redirect: 'manual' })
      provider.code = new URL(consent.headers.get('location') ?? '').searchParams.get('code') ?? undefined
    }
  }
  return provider
}

describe('oauth-mcp-server fixture', () => {
  it('fixture (051) the SDK client connects to the fixture in none, static-bearer and oauth modes and the stats count each endpoint', async () => {
    // none
    fixture = await startOAuthMcpServer({ auth: 'none' })
    let client = new Client({ name: 't', version: '1' })
    await client.connect(new StreamableHTTPClientTransport(new URL(fixture.url)))
    expect(await ping(client)).toBe('pong')
    await client.close()
    expect(fixture.stats.mcpRequests).toBeGreaterThan(0)
    expect(fixture.stats.discovery).toBe(0)
    await fixture.stop()

    // static bearer: right header connects, no header is a 401 and never touches discovery
    fixture = await startOAuthMcpServer({ auth: 'static-bearer' })
    client = new Client({ name: 't', version: '1' })
    await client.connect(new StreamableHTTPClientTransport(new URL(fixture.url), { requestInit: { headers: { Authorization: 'Bearer static-secret' } } }))
    expect(await ping(client)).toBe('pong')
    await client.close()
    await expect(new Client({ name: 't', version: '1' }).connect(new StreamableHTTPClientTransport(new URL(fixture.url)))).rejects.toThrow()
    expect(fixture.stats.mcpUnauthorized).toBe(1)
    expect(fixture.stats.discovery + fixture.stats.registrations).toBe(0)
    await fixture.stop()

    // oauth: discovery, registration, consent, code exchange, then a refresh after the token expires
    fixture = await startOAuthMcpServer({ auth: 'oauth' })
    const provider = memoryProvider()
    const first = new Client({ name: 't', version: '1' })
    const transport = new StreamableHTTPClientTransport(new URL(fixture.url), { authProvider: provider })
    await expect(first.connect(transport)).rejects.toThrow()
    expect(provider.code).toBeTruthy()
    await transport.finishAuth(provider.code as string)
    client = new Client({ name: 't', version: '1' })
    await client.connect(new StreamableHTTPClientTransport(new URL(fixture.url), { authProvider: provider }))
    expect(await ping(client)).toBe('pong')
    await client.close()
    expect(fixture.stats).toMatchObject({ registrations: 1, authorizations: 1, codeExchanges: 1, refreshes: 0 })
    expect(fixture.stats.discovery).toBeGreaterThanOrEqual(2)

    fixture.expireAccessTokens()
    client = new Client({ name: 't', version: '1' })
    await client.connect(new StreamableHTTPClientTransport(new URL(fixture.url), { authProvider: provider }))
    expect(await ping(client)).toBe('pong')
    await client.close()
    expect(fixture.stats.refreshes).toBe(1)
    expect(fixture.stats.registrations).toBe(1)
  }, 30_000)
})
