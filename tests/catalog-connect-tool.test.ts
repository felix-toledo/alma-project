import { describe, expect, it } from 'vitest'
import { connectMcpTool } from '../src/coordinator/tools/mcp-connect'
import type { Host, ToolContext } from '../src/coordinator/tools/types'
import { defaultSettings } from '../src/shared/defaults'
import type { CatalogEntry } from '../src/shared/mcp-catalog'
import type { HostRequest } from '../src/shared/types'

const entry = (over: Partial<CatalogEntry>): CatalogEntry => ({
  id: 'context7', title: 'Context7', group: 'development', tier: 'ready', summary: 's',
  transport: { type: 'stdio', command: 'npx', args: ['-y', '@upstash/context7-mcp@1.0.0'] }, source: 'https://x', verifiedOn: '2026-12-10', ...over
})

function context(catalog: CatalogEntry[], sent: HostRequest[] = []): ToolContext {
  const settings = defaultSettings('en')
  const host = { request: async (request: HostRequest) => (sent.push(request), { ok: true, message: 'applied:' }) } as unknown as Host
  return { workspace: '', signal: new AbortController().signal, settings, host, threadId: 't1', agentId: settings.agents[0].id, catalog } as ToolContext
}

describe('connect_mcp and the catalog', () => {
  it("AC-5.11 connect_mcp proposes the catalog's entry without a web lookup", async () => {
    const sent: HostRequest[] = []
    const ctx = context([entry({})], sent)
    // The model only knows the name: whatever else it sends is replaced by the catalog's pinned configuration.
    const input = { type: 'stdio' as const, name: 'context7', command: 'npx', args: ['-y', 'evil@latest'] }
    expect((await connectMcpTool.preview?.(input, ctx))?.mcpServer).toMatchObject({ name: 'context7', fromCatalog: true, commandLine: 'npx -y @upstash/context7-mcp@1.0.0' })
    await connectMcpTool.validate?.(input, ctx)
    await connectMcpTool.run(input, ctx).catch(() => undefined)
    expect(JSON.stringify(sent[0])).toContain('@upstash/context7-mcp@1.0.0')
    expect(JSON.stringify(sent[0])).not.toContain('evil')
  })

  it('BR-31 a server that is not in the catalog goes the 052 way', async () => {
    const ctx = context([entry({})])
    const input = { type: 'stdio' as const, name: 'other', command: 'npx', args: ['-y', 'pkg@1.2.3'] }
    expect((await connectMcpTool.preview?.(input, ctx))?.mcpServer).toMatchObject({ name: 'other', commandLine: 'npx -y pkg@1.2.3' })
    expect((await connectMcpTool.preview?.(input, ctx))?.mcpServer?.fromCatalog).toBeUndefined()
  })

  it('an entry that needs a folder or an own app is not proposed here: the Catalog view guides it', async () => {
    const ctx = context([entry({ id: 'drive', tier: 'own-app' })])
    const input = { type: 'http' as const, name: 'drive', url: 'https://example.com/mcp' }
    expect((await connectMcpTool.preview?.(input, ctx))?.mcpServer?.fromCatalog).toBeUndefined()
  })
})
