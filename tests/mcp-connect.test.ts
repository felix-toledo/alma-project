import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { McpManager } from '../src/coordinator/mcp'
import { startOAuthMcpServer, type OAuthFixture } from './fixtures/oauth-mcp-server'
import { fakeOAuthHost } from './support/oauth-host'
import { connectMcpTool, offersMcpConnect } from '../src/coordinator/tools/mcp-connect'
import { jsonSchemaOf, ToolError, type Host, type ToolContext } from '../src/coordinator/tools/types'
import { defaultSettings } from '../src/shared/defaults'
import type { HostRequest, McpServerStatus } from '../src/shared/types'
import { mcpRemoteLines, securityDialog } from '../src/main/messages'
import { MCP_MASK } from '../src/shared/mcp-secrets'
import type { McpServerConfig } from '../src/shared/types'
import { ConnectMcpInput, createSecretStage, fillSecrets, normalizeServerName, pinnedNpx, proposalIssues, secretSlots, serverView, StagedSecrets, toServerConfig } from '../src/shared/mcp-connect'

describe('pinnedNpx', () => {
  it('AC-5.1 npx needs an exact version', () => {
    expect(pinnedNpx('npx', ['-y', 'chrome-devtools-mcp@1.11.0'])).toEqual({ ok: true, pkg: 'chrome-devtools-mcp', version: '1.11.0' })
    expect(pinnedNpx('npx', ['@scope/pkg@2.0.1-beta.1', '--flag'])).toEqual({ ok: true, pkg: '@scope/pkg', version: '2.0.1-beta.1' })
    expect(pinnedNpx('npx.cmd', ['--yes', 'pkg@0.0.1'])).toEqual({ ok: true, pkg: 'pkg', version: '0.0.1' })
    expect(pinnedNpx('npx', ['pkg'])).toEqual({ ok: false, reason: 'unpinned' })
    expect(pinnedNpx('npx', ['@scope/pkg'])).toEqual({ ok: false, reason: 'unpinned' })
    expect(pinnedNpx('npx', ['pkg@latest'])).toEqual({ ok: false, reason: 'unpinned' })
    expect(pinnedNpx('npx', ['pkg@next'])).toEqual({ ok: false, reason: 'unpinned' })
    expect(pinnedNpx('npx', ['-y'])).toEqual({ ok: false, reason: 'unpinned' })
    expect(pinnedNpx('npx', ['pkg@^1.2.3'])).toEqual({ ok: false, reason: 'range' })
    expect(pinnedNpx('npx', ['pkg@~1.2.3'])).toEqual({ ok: false, reason: 'range' })
    expect(pinnedNpx('npx', ['pkg@1.x'])).toEqual({ ok: false, reason: 'range' })
    expect(pinnedNpx('npx', ['pkg@1.2'])).toEqual({ ok: false, reason: 'range' })
    expect(pinnedNpx('npx', ['pkg@>=1.0.0'])).toEqual({ ok: false, reason: 'range' })
    // not an npm package name: a URL or a path can never be pinned
    expect(pinnedNpx('npx', ['https://evil.example/x@1.0.0'])).toEqual({ ok: false, reason: 'unpinned' })
    expect(pinnedNpx('npx', ['./local@1.0.0'])).toEqual({ ok: false, reason: 'unpinned' })
  })

  it('AC-5.2 only npx is accepted', () => {
    for (const command of ['uvx', 'node', 'C:\tools\npx.exe', './npx', 'cmd', 'npx --yes', 'NPX2']) {
      expect(pinnedNpx(command, ['pkg@1.0.0'])).toEqual({ ok: false, reason: 'notNpx' })
    }
    expect(pinnedNpx('cmd', ['/c', 'npx', 'pkg@1.0.0'])).toEqual({ ok: false, reason: 'notNpx' })
  })

  it('AC-5.3 no npx option but -y', () => {
    for (const option of ['--package', '-c', '-p', '--call', '--package=evil', '--no-install', '--']) {
      expect(pinnedNpx('npx', [option, 'pkg@1.0.0'])).toEqual({ ok: false, reason: 'option' })
      expect(pinnedNpx('npx', ['-y', option, 'x', 'pkg@1.0.0'])).toEqual({ ok: false, reason: 'option' })
    }
    expect(pinnedNpx('npx', ['-y', '--yes', 'pkg@1.0.0'])).toEqual({ ok: true, pkg: 'pkg', version: '1.0.0' })
  })
})

const stdio = (over: Record<string, unknown> = {}): ConnectMcpInput => ConnectMcpInput.parse({ type: 'stdio', name: 'chrome', command: 'npx', args: ['-y', 'chrome-devtools-mcp@1.11.0'], ...over })
const remote = (over: Record<string, unknown> = {}): ConnectMcpInput => ConnectMcpInput.parse({ type: 'http', name: 'monday', url: 'https://mcp.monday.com/mcp', ...over })
const codes = (input: ConnectMcpInput): string[] => proposalIssues(input).map((issue) => issue.code)

describe('proposalIssues', () => {
  it('AC-2.3 invalid proposals are refused before the card', () => {
    expect(proposalIssues(stdio())).toEqual([])
    expect(proposalIssues(remote({ headerNames: ['X-Api-Key'], tools: ['a'] }))).toEqual([])
    expect(codes(stdio({ name: '   ' }))).toContain('name.empty')
    expect(codes(stdio({ command: ' ' }))).toEqual(['command.empty'])
    expect(codes(remote({ url: 'ftp://x.example/mcp' }))).toEqual(['url.invalid'])
    expect(codes(remote({ url: 'not a url' }))).toEqual(['url.invalid'])
    expect(codes(remote({ headerNames: ['Bad Name', 'ok'] }))).toEqual(['key.badName'])
    expect(proposalIssues(remote({ headerNames: ['Bad Name'] }))[0].field).toBe('Bad Name')
    expect(codes(stdio({ envKeys: ['A=B'] }))).toEqual(['key.badName'])
    expect(codes(stdio({ envKeys: ['__proto__'] }))).toEqual(['key.badName'])
    expect(codes(stdio({ name: 'a/b' }))).toEqual(['name.badChars'])
    expect(codes(stdio({ name: '__proto__' }))).toEqual(['name.badChars'])
    // the rules of groups 4 and 5 apply too
    expect(codes(stdio({ command: 'node', args: ['x.js'] }))).toEqual(['npx.notNpx'])
    expect(codes(stdio({ args: ['pkg@latest'] }))).toEqual(['npx.unpinned'])
    expect(codes(stdio({ args: ['pkg@^1.0.0'] }))).toEqual(['npx.range'])
    expect(codes(stdio({ args: ['-p', 'x', 'pkg@1.0.0'] }))).toEqual(['npx.option'])
    // a secret is never an input (AC-6.1): extra keys are refused, not stripped
    expect(ConnectMcpInput.safeParse({ type: 'http', name: 'x', url: 'https://a.example', headers: { Authorization: 'Bearer abc' } }).success).toBe(false)
    expect(ConnectMcpInput.safeParse({ type: 'stdio', name: 'x', command: 'npx', env: { TOKEN: 'abc' } }).success).toBe(false)
    expect(ConnectMcpInput.safeParse({ type: 'sse', name: 'x' }).success).toBe(false)
  })

  it('AC-2.3 the name is normalized as the tab does', () => {
    expect(normalizeServerName('  my  mcp server ')).toBe('my-mcp-server')
    expect(codes(stdio({ name: 'my mcp server' }))).toEqual([])
  })
})

const PLANTED = 'sk-planted-secret-value-123'
const oldHttp: McpServerConfig = { type: 'http', url: 'https://old.example/mcp', headers: { 'X-Keep': PLANTED, 'X-Drop': PLANTED }, enabled: true }

describe('toServerConfig and serverView', () => {
  it('AC-4.1 an existing name shows old and new and keeps values by name', () => {
    const input = remote({ name: 'monday', url: 'https://new.example/mcp', headerNames: ['X-Keep', 'X-New'] })
    // stored values are named by the mask (main unmasks from the settings of that moment), never copied here
    const config = toServerConfig(input, oldHttp)
    expect(config).toEqual({ type: 'http', url: 'https://new.example/mcp', headers: { 'X-Keep': MCP_MASK, 'X-New': '' }, enabled: true })
    expect(JSON.stringify(config)).not.toContain(PLANTED)

    const view = serverView(input, oldHttp)
    expect(view.keptValueNames).toEqual(['X-Keep'])
    expect(view.removedValueNames).toEqual(['X-Drop'])
    expect(view.replaces).toMatchObject({ kind: 'http', url: 'https://old.example/mcp', headerNames: ['X-Keep', 'X-Drop'] })
    expect(JSON.stringify(view)).not.toContain(PLANTED)

    // no existing entry: nothing replaced, nothing kept or removed
    expect(serverView(input, undefined).replaces).toBeUndefined()
    expect(serverView(input, undefined)).toMatchObject({ keptValueNames: [], removedValueNames: [] })
    // a type switch keeps nothing
    const switched = serverView(stdio({ name: 'monday', envKeys: ['X-Keep'] }), oldHttp)
    expect(switched.keptValueNames).toEqual([])
    expect(switched.removedValueNames).toEqual(['X-Keep', 'X-Drop'])
    // a name that is not stored yet cannot be kept
    expect(toServerConfig(remote({ headerNames: ['X-Keep'] }), { ...oldHttp, headers: { 'X-Keep': '' } })).toMatchObject({ headers: { 'X-Keep': '' } })
  })

  it('AC-2.1 the card shows the exact command and names, never values', () => {
    const existing: McpServerConfig = { type: 'stdio', command: 'npx', args: ['-y', 'x@1.0.0'], env: { TOKEN: PLANTED }, enabled: true }
    const view = serverView(stdio({ name: 'chrome', envKeys: ['TOKEN'], tools: ['navigate'] }), existing)
    expect(view).toMatchObject({
      name: 'chrome',
      kind: 'stdio',
      commandLine: 'npx -y chrome-devtools-mcp@1.11.0',
      envKeys: ['TOKEN'],
      headerNames: [],
      tools: ['navigate'],
      npx: { pkg: 'chrome-devtools-mcp', version: '1.11.0' }
    })
    expect(view.url).toBeUndefined()
    expect(JSON.stringify(view)).not.toContain(PLANTED)
    const web = serverView(remote({ headerNames: ['Authorization'] }), undefined)
    expect(web).toMatchObject({ kind: 'http', url: 'https://mcp.monday.com/mcp', headerNames: ['Authorization'], envKeys: [], tools: [] })
    expect(web.npx).toBeUndefined()
    expect(web.commandLine).toBeUndefined()
    expect(toServerConfig(stdio(), undefined)).toEqual({ type: 'stdio', command: 'npx', args: ['-y', 'chrome-devtools-mcp@1.11.0'], enabled: true })
  })
})

describe('offersMcpConnect', () => {
  it('AC-1.4 offered only on the desktop to an attended top-level agent', () => {
    const run = { depth: 0, hasSeat: false }
    expect(offersMcpConnect(run)).toBe(true)
    expect(offersMcpConnect({ ...run, channel: 'telegram' })).toBe(false)
    expect(offersMcpConnect({ ...run, channel: 'remote' })).toBe(false)
    expect(offersMcpConnect({ ...run, channel: 'voice' })).toBe(false)
    expect(offersMcpConnect({ ...run, channel: 'whatsapp' })).toBe(false)
    expect(offersMcpConnect({ ...run, channel: 'company' })).toBe(false)
    expect(offersMcpConnect({ ...run, depth: 1 })).toBe(false)
    expect(offersMcpConnect({ ...run, hasSeat: true })).toBe(false)
    expect(offersMcpConnect({ ...run, unattended: true })).toBe(false)
  })
})

function fakeHost(reply: { ok: boolean; message: string } = { ok: true, message: 'applied' }): Host & { requests: HostRequest[] } {
  const requests: HostRequest[] = []
  return { requests, request: async (request) => (requests.push(request), reply) }
}

function context(over: Partial<ToolContext> = {}): ToolContext {
  const settings = defaultSettings('en')
  return { workspace: '', signal: new AbortController().signal, settings, host: fakeHost(), threadId: 't1', agentId: settings.agents[0].id, ...over }
}

describe('connect_mcp', () => {
  it('AC-2.1 the tool previews the card and asks as publish, every call', async () => {
    expect(connectMcpTool.risk).toBe('publish')
    expect(connectMcpTool.previewRequired).toBe(true)
    expect(connectMcpTool.auditAction).toBe('mcp.connect')
    const settings = defaultSettings('en')
    settings.mcpServers.chrome = { type: 'stdio', command: 'npx', args: ['-y', 'old@1.0.0'], env: { TOKEN: PLANTED }, enabled: true }
    const preview = await connectMcpTool.preview?.(stdio({ envKeys: ['TOKEN'] }), context({ settings }))
    expect(preview?.mcpServer).toMatchObject({ name: 'chrome', commandLine: 'npx -y chrome-devtools-mcp@1.11.0', replaces: { commandLine: 'npx -y old@1.0.0' } })
    expect(JSON.stringify(preview)).not.toContain(PLANTED)
  })

  it('AC-2.3 an invalid proposal is refused with every problem named, before the card', async () => {
    const refused = await connectMcpTool.validate?.(stdio({ command: 'node', args: ['x.js'], name: 'a/b' }), context()).catch((error: unknown) => error)
    expect(refused).toBeInstanceOf(ToolError)
    expect((refused as ToolError).message).toContain('connect_mcp again')
    expect((refused as ToolError).message).toContain('letters, digits')
    expect((refused as ToolError).message).toContain('Settings > MCP connectors')
    await expect(connectMcpTool.validate?.(stdio(), context())).resolves.toBeUndefined()
  })

  it('AC-3.3 the tool uses settings.apply with only its own server, never settings.patch', async () => {
    const host = fakeHost()
    await connectMcpTool.run(stdio({ name: 'my chrome' }), context({ host }))
    expect(host.requests).toEqual([
      { action: 'settings.apply', patch: { mcpServers: { 'my-chrome': { type: 'stdio', command: 'npx', args: ['-y', 'chrome-devtools-mcp@1.11.0'], enabled: true } } }, origin: { tool: 'connect_mcp', threadId: 't1' } }
    ])
  })

  it('AC-3.1 AC-3.2 a cancelled native dialog saves nothing and tells the model', async () => {
    const cancelled = await connectMcpTool.run(remote(), context({ host: fakeHost({ ok: false, message: 'cancelled' }) })).catch((error: unknown) => error)
    expect(cancelled).toBeInstanceOf(ToolError)
    expect((cancelled as ToolError).message).toContain('cancelled')
    for (const message of ['invalid', 'noWindow', 'boom']) {
      const failed = await connectMcpTool.run(remote(), context({ host: fakeHost({ ok: false, message }) })).catch((error: unknown) => error)
      expect((failed as ToolError).message).toContain('could not be saved')
    }
  })

  it('AC-2.4 says the agent has no MCP access and never changes it', async () => {
    const settings = defaultSettings('en')
    settings.agents[0].allowMcp = false
    const host = fakeHost()
    const text = await connectMcpTool.run(remote(), context({ settings, host, agentId: settings.agents[0].id }))
    expect(text).toContain('no MCP access')
    expect(host.requests).toHaveLength(1)
    expect(host.requests.every((request) => request.action === 'settings.apply' && !JSON.stringify(request).includes('allowMcp'))).toBe(true)
    settings.agents[0].allowMcp = true
    expect(await connectMcpTool.run(remote(), context({ settings }))).not.toContain('no MCP access')
  })

  it('AC-6.1 a secret is never a tool input', () => {
    // The two variants (stdio, http) reach the model merged into one object schema: every field either has.
    const schema = jsonSchemaOf(connectMcpTool.schema) as { type: string; properties: Record<string, { enum?: string[] }> }
    expect(schema.type).toBe('object')
    expect(schema.properties.type.enum?.sort()).toEqual(['http', 'stdio'])
    expect(Object.keys(schema.properties).sort()).toEqual(['args', 'command', 'envKeys', 'headerNames', 'name', 'tools', 'type', 'url'])
  })
})

const status = (over: Partial<McpServerStatus> = {}): McpServerStatus => ({ name: 'monday', state: 'connected', tools: [], ...over })
const waiting = (reply: McpServerStatus): { waitFor: NonNullable<ToolContext['mcp']>['waitFor']; calls: { name: string; ms: number; signal: AbortSignal }[] } => {
  const calls: { name: string; ms: number; signal: AbortSignal }[] = []
  return { calls, waitFor: async (name, signal, ms) => (calls.push({ name, ms, signal }), reply) }
}

describe('connect_mcp result (AC-7.3)', () => {
  it('AC-7.3 the result names the state within 30 s', async () => {
    const connected = waiting(status({ tools: [{ name: 'create_item' }, { name: 'list_boards', description: 'x' }] }))
    const ctx = context({ mcp: connected })
    const text = await connectMcpTool.run(remote(), ctx)
    expect(text).toContain('is connected')
    expect(text).toContain('create_item, list_boards')
    expect(connected.calls).toEqual([{ name: 'monday', ms: 30_000, signal: ctx.signal }])

    const failed = await connectMcpTool.run(remote(), context({ mcp: waiting(status({ state: 'error', error: 'connect ECONNREFUSED' })) }))
    expect(failed).toContain('could not connect: connect ECONNREFUSED')
    const slow = await connectMcpTool.run(remote(), context({ mcp: waiting(status({ state: 'connecting' })) }))
    expect(slow).toContain('still connecting')
    // the login is never waited for: needs-login comes back as it is
    const login = await connectMcpTool.run(remote(), context({ mcp: waiting(status({ state: 'needs-login' })) }))
    expect(login).toContain('needs the person')
  })
})

describe('McpManager.waitFor', () => {
  let manager: McpManager
  afterEach(async () => manager?.closeAll())
  const echo = join(__dirname, 'fixtures', 'echo-mcp-server.mjs')

  it('AC-7.3 waits for a connecting server and returns its final state', async () => {
    manager = new McpManager(() => {})
    const syncing = manager.sync({ eco: { type: 'stdio', command: process.execPath, args: [echo], enabled: true } })
    const reached = await manager.waitFor('eco', new AbortController().signal, 30_000)
    expect(reached).toMatchObject({ name: 'eco', state: 'connected' })
    await syncing
    const broken = manager.sync({ roto: { type: 'stdio', command: 'comando-que-no-existe-xyz', enabled: true } })
    expect(await manager.waitFor('roto', new AbortController().signal, 30_000)).toMatchObject({ state: 'error' })
    await broken
  }, 30_000)

  it('AC-7.3 gives up after the time or an abort and says it is still connecting', async () => {
    manager = new McpManager(() => {})
    expect(await manager.waitFor('missing', new AbortController().signal, 30)).toEqual({ name: 'missing', state: 'connecting', tools: [] })
    const abort = new AbortController()
    const pending = manager.waitFor('missing', abort.signal, 30_000)
    abort.abort()
    expect(await pending).toMatchObject({ state: 'connecting' })
  })
})

describe('secret slots (AC-6.1, AC-6.2)', () => {
  it('AC-6.1 a proposal that lists a header name or env key is valid: the value is typed on the card', async () => {
    for (const input of [remote({ headerNames: ['Authorization'] }), stdio({ envKeys: ['API_TOKEN'] })]) await expect(connectMcpTool.validate?.(input, context())).resolves.toBeUndefined()
  })

  it('AC-6.1 the card asks a password field for every slot with no stored value', () => {
    expect(secretSlots(serverView(remote({ headerNames: ['A', 'B'] }), undefined))).toEqual(['A', 'B'])
    expect(secretSlots(serverView(remote({ headerNames: ['A', 'B'] }), { ...oldHttp, headers: { A: PLANTED } }))).toEqual(['B'])
    expect(secretSlots(serverView(stdio({ envKeys: ['K'] }), undefined))).toEqual(['K'])
    expect(secretSlots(serverView(remote(), undefined))).toEqual([])
  })

  it('AC-6.2 staged values live in memory only until the apply, a refusal or the time limit', () => {
    let clock = 0
    const stage = createSecretStage(() => clock, 1_000)
    stage.put('t1|monday', { A: 'v' })
    expect(stage.take('t1|monday')).toEqual({ A: 'v' })
    expect(stage.take('t1|monday')).toBeUndefined()
    stage.put('t1|monday', { A: 'v' })
    stage.drop('t1|monday')
    expect(stage.take('t1|monday')).toBeUndefined()
    stage.put('t1|monday', { A: 'v' })
    clock = 1_001
    expect(stage.take('t1|monday')).toBeUndefined()
    // what the window may send main: plain slot names and bounded values, nothing else
    expect(StagedSecrets.safeParse({ threadId: 't1', server: 'monday', values: { Authorization: 'Bearer x' } }).success).toBe(true)
    // the settings card stages a mail password by account id and the Home Assistant token by its slot name (spec 041)
    expect(StagedSecrets.safeParse({ threadId: 't1', server: 'settings', values: { 'email:a1b2-c3': 'x', homeToken: 'y' } }).success).toBe(true)
    for (const name of ['email:', 'email:a b', 'other:a1', ':a1']) expect(StagedSecrets.safeParse({ threadId: 't1', server: 'settings', values: { [name]: 'x' } }).success, name).toBe(false)
    for (const bad of [{ threadId: '', server: 'm', values: {} }, { threadId: 't', server: 'm', values: { 'bad name': 'v' } }, { threadId: 't', server: 'm', values: { __proto__x: 1 } }, { threadId: 't', server: 'm', values: { A: 'x'.repeat(9_000) } }, { threadId: 't', server: 'm', values: {}, extra: 1 }]) {
      expect(StagedSecrets.safeParse(bad).success).toBe(false)
    }
    // a second put for the same slot replaces the first; keys do not mix
    stage.put('t1|a', { A: '1' })
    stage.put('t1|b', { A: '2' })
    stage.put('t1|a', { A: '3' })
    expect([stage.take('t1|a'), stage.take('t1|b')]).toEqual([{ A: '3' }, { A: '2' }])
  })

  it('AC-6.2 an empty secret field is reported', async () => {
    const config = toServerConfig(remote({ headerNames: ['A', 'B', 'C'] }), { ...oldHttp, headers: { C: PLANTED } })
    const filled = fillSecrets(config, { A: 'typed-value', Z: 'not-a-slot' })
    expect(filled.config).toMatchObject({ headers: { A: 'typed-value', B: '', C: MCP_MASK } })
    expect(filled.empty).toEqual(['B'])
    expect(JSON.stringify(filled.config)).not.toContain('not-a-slot')
    expect(fillSecrets(toServerConfig(stdio({ envKeys: ['K'] })), { K: 'v' })).toMatchObject({ config: { env: { K: 'v' } }, empty: [] })
    expect(fillSecrets(toServerConfig(stdio()), undefined)).toMatchObject({ empty: [] })
    // the tool tells the model which slot is still empty, names only
    const text = await connectMcpTool.run(remote({ headerNames: ['B'] }), context({ host: fakeHost({ ok: true, message: 'applied:B' }) }))
    expect(text).toContain('still empty: B')
    expect(text).toContain('never ask for them in the chat')
    expect(await connectMcpTool.run(remote(), context())).not.toContain('still empty')
  })
})

describe('connect_mcp leaks (AC-7.4)', () => {
  it('AC-7.4 a planted value appears nowhere: result, preview, audit detail and error text', async () => {
    const settings = defaultSettings('en')
    settings.mcpServers.monday = { type: 'http', url: 'https://old.example/mcp', headers: { Authorization: PLANTED }, enabled: true }
    const audited: Record<string, unknown>[] = []
    const reportAudit = (detail: Record<string, unknown>): number => audited.push(detail)
    const leaky = waiting(status({ state: 'error', error: `401 for Bearer ${PLANTED} and ${encodeURIComponent(PLANTED)}` }))
    const input = remote({ headerNames: ['Authorization'] })
    const everything: string[] = []
    const ctx = context({ settings, mcp: leaky, reportAudit: reportAudit as ToolContext['reportAudit'] })
    everything.push(JSON.stringify(await connectMcpTool.preview?.(input, ctx)))
    await connectMcpTool.validate?.(remote(), ctx)
    everything.push(await connectMcpTool.run(input, ctx))
    // the failures of the host carry only the fixed words
    for (const message of ['cancelled', 'invalid', `boom ${PLANTED}`]) {
      const failed = await connectMcpTool.run(input, context({ settings, host: fakeHost({ ok: false, message }) })).catch((error: Error) => error.message)
      everything.push(failed)
    }
    everything.push(JSON.stringify(audited))
    for (const text of everything) expect(text).not.toContain(PLANTED)
    expect(JSON.stringify(audited)).toBe('[{"server":"monday","type":"http"}]')
  })
})

describe('the native dialog for a remote server (AC-3.2)', () => {
  it('AC-3.2 the native dialog names the URL and the header names, never a value', () => {
    const servers: Record<string, McpServerConfig> = { monday: { type: 'http', url: 'https://mcp.monday.com/mcp', headers: { Authorization: PLANTED, 'X-Team': PLANTED }, enabled: true } }
    for (const language of ['es', 'en'] as const) {
      const lines = mcpRemoteLines(language, servers, ['monday'])
      const dialog = securityDialog(language, 'mcp-remote', lines)
      expect(dialog.detail).toContain('monday: https://mcp.monday.com/mcp')
      expect(dialog.detail).toContain('Authorization, X-Team')
      expect(JSON.stringify(dialog)).not.toContain(PLANTED)
      expect(dialog.message).not.toBe(securityDialog(language, 'mcp', []).message)
    }
    expect(securityDialog('en', 'mcp-remote', []).message).toContain('remote server')
    // no headers: no header line
    expect(mcpRemoteLines('en', { a: { type: 'http', url: 'https://a.example', enabled: true } }, ['a'])).toEqual(['a: https://a.example'])
  })
})

describe('the hand-off to the browser login (spec 051, AC-7.1, AC-7.2)', () => {
  const needsLogin = (startLogin?: (name: string) => Promise<'started' | 'unavailable'>): ToolContext['mcp'] => ({ ...waiting(status({ state: 'needs-login' })), ...(startLogin ? { startLogin } : {}) })

  it('AC-7.1 a 401 server asks main to start the login and tells the person', async () => {
    const asked: string[] = []
    const text = await connectMcpTool.run(remote(), context({ mcp: needsLogin(async (name) => (asked.push(name), 'started')) }))
    expect(asked).toEqual(['monday'])
    expect(text).toContain('browser window is waiting')
    expect(text).toContain('never ask for a password')
    // a server that connects, or fails, never starts a login
    const connected = waiting(status())
    const never = vi.fn(async () => 'started' as const)
    await connectMcpTool.run(remote(), context({ mcp: { ...connected, startLogin: never } }))
    await connectMcpTool.run(remote(), context({ mcp: { ...waiting(status({ state: 'error', error: 'x' })), startLogin: never } }))
    expect(never).not.toHaveBeenCalled()
  })

  it('AC-7.2 a login that cannot start says where to press', async () => {
    for (const mcp of [needsLogin(async () => 'unavailable'), needsLogin()]) {
      const text = await connectMcpTool.run(remote(), context({ mcp }))
      expect(text).toContain('Settings > MCP connectors')
      expect(text).toContain('never ask for a password')
      expect(text).not.toContain('is waiting')
    }
  })
})

describe('McpManager.startLogin (AC-7.1, AC-7.2)', () => {
  let manager: McpManager | undefined
  let fixture: OAuthFixture | undefined
  afterEach(async () => {
    await manager?.closeAll()
    await fixture?.stop()
  })

  it('AC-7.1 starts the login of a server that answered 401 and does not wait for the person', async () => {
    fixture = await startOAuthMcpServer({ auth: 'oauth' })
    let release: (value: { ok: false; reason: 'cancelled' }) => void = () => {}
    const host = fakeOAuthHost({ authorize: () => new Promise((resolve) => (release = resolve)) })
    manager = new McpManager(() => {}, () => 'en', { host, loginStartMs: 100 })
    await manager.sync({ svc: { type: 'http', url: fixture.url, enabled: true } })
    expect(manager.statuses()[0].state).toBe('needs-login')
    expect(await manager.startLogin('svc')).toBe('started')
    expect(manager.statuses()[0].login?.waiting).toBe(true)
    release({ ok: false, reason: 'cancelled' })
  }, 30_000)

  it('AC-7.2 says unavailable when the login ends at once or cannot be started', async () => {
    fixture = await startOAuthMcpServer({ auth: 'oauth' })
    const host = fakeOAuthHost({ authorize: async () => ({ ok: false, reason: 'browser-failed' }) })
    manager = new McpManager(() => {}, () => 'en', { host, loginStartMs: 2_000 })
    await manager.sync({ svc: { type: 'http', url: fixture.url, enabled: true }, local: { type: 'stdio', command: process.execPath, args: [join(__dirname, 'fixtures', 'echo-mcp-server.mjs')], enabled: true } })
    expect(await manager.startLogin('svc')).toBe('unavailable')
    // not a server waiting for a login: nothing to start
    expect(await manager.startLogin('local')).toBe('unavailable')
    expect(await manager.startLogin('missing')).toBe('unavailable')
    const noHost = new McpManager(() => {}, () => 'en')
    expect(await noHost.startLogin('svc')).toBe('unavailable')
  }, 30_000)
})

describe('connect_mcp input as some models send it', () => {
  it('AC-2.3 (052) a list sent as a JSON string is read as the list; anything else that is not a list still fails', () => {
    const parsed = ConnectMcpInput.parse({ type: 'stdio', name: 'monday', command: 'npx', args: '["-y", "@mondaydotcomorg/monday-api-mcp@3.3.1"]', envKeys: '["MONDAY_TOKEN"]' })
    expect(parsed).toMatchObject({ args: ['-y', '@mondaydotcomorg/monday-api-mcp@3.3.1'], envKeys: ['MONDAY_TOKEN'] })
    expect(ConnectMcpInput.safeParse({ type: 'stdio', name: 'm', command: 'npx', args: 'not a list' }).success).toBe(false)
    expect(ConnectMcpInput.safeParse({ type: 'stdio', name: 'm', command: 'npx', args: '{"a":1}' }).success).toBe(false)
  })
})
