import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { McpManager } from '../src/coordinator/mcp'

const fixture = join(__dirname, 'fixtures', 'echo-mcp-server.mjs')
let manager: McpManager
afterEach(async () => manager?.closeAll())

describe('catalog servers are ordinary MCP servers', () => {
  it("AC-5.14 a catalog server's tools are ordinary MCP tools", async () => {
    manager = new McpManager(() => {})
    await manager.sync({ context7: { type: 'stdio', command: process.execPath, args: [fixture], enabled: true } })
    expect(manager.toolSpecs().map((t) => t.name)).toEqual(['mcp__context7__echo', 'mcp__context7__fail'])
    // A tool with no built-in entry runs as risk exec (the one line that decides it), and only a profile with allowMcp is offered them: the one place that adds them to a run.
    const agent = readFileSync(join(__dirname, '..', 'src', 'coordinator', 'agent.ts'), 'utf8')
    expect(agent).toContain("builtin?.risk ?? 'exec'")
    expect(agent).toMatch(/profile\.allowMcp && !ctx\.toolset \? ctx\.mcp\.toolSpecs\(\)/)
  }, 30_000)
})
