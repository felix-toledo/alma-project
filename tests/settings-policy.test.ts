import { describe, expect, it } from 'vitest'
import { MCP_MASK } from '../src/shared/mcp-secrets'
import { agentMayTouch, confirmationsOwed, decideAgentChange } from '../src/shared/settings-policy'
import type { McpServerConfig } from '../src/shared/types'

type Servers = Record<string, McpServerConfig>
const have = (mcpServers: Servers): { mcpServers: Servers } => ({ mcpServers })
const stdio = (over: Partial<Extract<McpServerConfig, { type: 'stdio' }>> = {}): McpServerConfig => ({ type: 'stdio', command: 'npx', args: ['-y', 'a@1.0.0'], enabled: true, ...over })
const web = (over: Partial<Extract<McpServerConfig, { type: 'http' }>> = {}): McpServerConfig => ({ type: 'http', url: 'https://a.example/mcp', enabled: true, ...over })

describe('confirmationsOwed', () => {
  it('AC-3.1 a stdio server owes the program dialog', () => {
    const owed = (before: Servers, after: Servers) => confirmationsOwed(have(before), have(after), 'agent').filter((c) => c.kind === 'mcpStdio')
    expect(owed({}, { s: stdio() })).toEqual([{ kind: 'mcpStdio', names: ['s: npx -y a@1.0.0'] }])
    expect(owed({ s: stdio() }, { s: stdio({ args: ['-y', 'a@1.0.1'] }) })).toHaveLength(1)
    expect(owed({ s: stdio() }, { s: stdio({ env: { K: 'v' } }) })).toHaveLength(1)
    expect(owed({ s: stdio({ enabled: false }) }, { s: stdio() })).toHaveLength(1)
    expect(owed({ s: stdio() }, { s: stdio() })).toEqual([])
  })

  it('AC-3.2 a remote server owes the address dialog', () => {
    const owed = (before: Servers, after: Servers) => confirmationsOwed(have(before), have(after), 'agent').filter((c) => c.kind === 'mcpRemote')
    expect(owed({}, { w: web() })).toEqual([{ kind: 'mcpRemote', names: ['w'] }])
    expect(owed({ w: web() }, { w: web({ url: 'https://b.example/mcp' }) })).toHaveLength(1)
    expect(owed({ w: web({ headers: { A: 'x' } }) }, { w: web({ headers: { A: 'x', B: '' } }) })).toHaveLength(1)
    expect(owed({ w: web({ enabled: false }) }, { w: web() })).toHaveLength(1)
    expect(owed({ s: stdio() }, { s: web() })).toHaveLength(1)
    // a value-only change and a disabled server owe none
    expect(owed({ w: web({ headers: { A: 'x' } }) }, { w: web({ headers: { A: 'y' } }) })).toEqual([])
    expect(owed({}, { w: web({ enabled: false }) })).toEqual([])
    expect(owed({ w: web() }, { w: web() })).toEqual([])
  })

  it('AC-3.4 the window origin owes no remote dialog', () => {
    expect(confirmationsOwed(have({}), have({ w: web() }), 'window')).toEqual([])
    expect(confirmationsOwed(have({}), have({ s: stdio() }), 'window')).toEqual([{ kind: 'mcpStdio', names: ['s: npx -y a@1.0.0'] }])
  })
})

describe('agent changes', () => {
  it('AC-3.3 main decides again from the settings of that moment', () => {
    // the tool read the settings when the card opened; meanwhile the person added the same server and another one
    const patch = { mcpServers: { s: stdio() } }
    const current = have({ s: stdio(), other: stdio({ command: 'npx', args: ['-y', 'o@2.0.0'] }) })
    const decided = decideAgentChange(current, patch)
    expect(decided).toMatchObject({ ok: true, owed: [] })
    // the server added meanwhile is not lost: the patch only adds or replaces its own name
    if (decided.ok) expect(Object.keys(decided.patch.mcpServers).sort()).toEqual(['other', 's'])
    // a stale snapshot never decides: with the entry gone, the same patch owes the dialog again
    expect(decideAgentChange(have({}), patch)).toMatchObject({ ok: true, owed: [{ kind: 'mcpStdio' }] })
  })

  it('AC-3.3 a kept value is named by the mask and a mask with nothing stored is refused', () => {
    const kept = decideAgentChange(have({ w: web({ headers: { A: 'secret-value' } }) }), { mcpServers: { w: web({ headers: { A: MCP_MASK } }) } })
    expect(kept).toMatchObject({ ok: true, owed: [] })
    expect(decideAgentChange(have({}), { mcpServers: { w: web({ headers: { A: MCP_MASK } }) } })).toEqual({ ok: false, reason: 'invalid' })
  })

  it('AC-3.3 an agent never touches remote access', () => {
    expect(agentMayTouch({ mcpServers: {} })).toEqual({ ok: true })
    expect(agentMayTouch({ remote: {} as never })).toEqual({ ok: false, setting: 'remote' })
    expect(decideAgentChange(have({}), { remote: {} } as never)).toEqual({ ok: false, reason: 'invalid' })
    expect(decideAgentChange(have({}), { approvalMode: 'always-allow' } as never)).toEqual({ ok: false, reason: 'invalid' })
  })
})
