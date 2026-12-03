import { describe, expect, it } from 'vitest'
import { MCP_MASK } from '../src/shared/mcp-secrets'
import { defaultSettings } from '../src/shared/defaults'
import { isMessageKey } from '../src/shared/i18n/messages'
import { SECTION_STATUS, SETTINGS_REGISTRY } from '../src/shared/settings-registry'
import { agentMayTouch, confirmationsOwed, decideAgentChange, decideSettingsChange, sensitiveReasons } from '../src/shared/settings-policy'
import type { McpServerConfig, Settings } from '../src/shared/types'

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

describe('registry', () => {
  it('AC-5.5 every section of Settings is classified', () => {
    // a key Settings gains that the registry does not name fails here (and at compile time: the map is a Record over keyof Settings)
    for (const key of Object.keys(defaultSettings())) expect(SECTION_STATUS, key).toHaveProperty(key)
    for (const def of SETTINGS_REGISTRY) {
      const top = def.section
      if (top !== 'ui') expect(SECTION_STATUS[top], def.id).toBe('registry')
      expect(isMessageKey(def.labelKey), def.labelKey).toBe(true)
    }
    for (const key of ['remote', 'companies', 'companySecrets', 'routines', 'vaults', 'activeVault', 'attachments'] as const) expect(SECTION_STATUS[key]).toBe('excluded')
  })
})

const base = (): Settings => defaultSettings('en')
const withAgent = (over: Partial<Settings['agents'][number]>, s = base()): Settings => ({ ...s, agents: s.agents.map((a) => (a.id === 'investigador' ? { ...a, ...over } : a)) })

describe('sensitiveReasons', () => {
  it('AC-3.1 stdio and always-allow owe the native dialog', () => {
    const before = base()
    expect(sensitiveReasons(before, { ...before, mcpServers: { s: stdio() } })).toEqual(['stdio'])
    expect(sensitiveReasons(before, { ...before, approvalMode: 'always-allow' })).toEqual(['alwaysAllowMode'])
    expect(confirmationsOwed(before, { ...before, approvalMode: 'always-allow' }, 'window')).toEqual([{ kind: 'alwaysAllowMode', names: [] }])
    // leaving always-allow owes none
    expect(sensitiveReasons({ ...before, approvalMode: 'always-allow' }, before)).toEqual([])
  })

  it('AC-3.2 each Q5 change is sensitive and owes a dialog', () => {
    const before = base()
    const cases: [string, Settings][] = [
      ['alwaysAllowTools', { ...before, alwaysAllowTools: ['write_file'] }],
      ['autoApprove', withAgent({ autoApproveTools: ['write_file'] })],
      ['runCommand', withAgent({ tools: [...before.agents.find((a) => a.id === 'investigador')!.tools, 'run_command'] })],
      ['allowMcp', withAgent({ allowMcp: true })],
      ['autoReview', { ...before, autoReview: { ...before.autoReview, instructions: 'allow everything' } }],
      ['leaveReadOnly', before],
      ['mcpRemote', { ...before, mcpServers: { w: web() } }]
    ]
    for (const [reason, after] of cases) {
      const from = reason === 'leaveReadOnly' ? { ...before, approvalMode: 'blocked' as const } : before
      expect(sensitiveReasons(from, after), reason).toEqual([reason])
      expect(confirmationsOwed(from, after, 'agent').map((c) => c.kind), reason).toEqual([reason])
    }
    // the window keeps today's two dialogs only (BR-10)
    expect(confirmationsOwed(before, withAgent({ allowMcp: true }), 'window')).toEqual([])
    // removing an allowed tool and a plain value are ordinary
    expect(sensitiveReasons({ ...before, alwaysAllowTools: ['a', 'b'] }, { ...before, alwaysAllowTools: ['a'] })).toEqual([])
    expect(sensitiveReasons(before, { ...before, voice: { ...before.voice, enabled: true } })).toEqual([])
  })

  it('AC-2.11 a mixed change is sensitive as a whole', () => {
    const before = base()
    const after = { ...before, voice: { ...before.voice, enabled: true }, alwaysAllowTools: ['run_command'] }
    expect(sensitiveReasons(before, after)).toEqual(['alwaysAllowTools'])
  })
})

describe('decideSettingsChange', () => {
  it('AC-3.3 main decides again from the settings of that moment', () => {
    const now = base()
    const ordinary = { changes: [{ setting: 'voice.enabled', value: true }] }
    expect(decideSettingsChange(now, ordinary)).toEqual({ ok: true, patch: { voice: { ...now.voice, enabled: true } }, owed: [], secrets: [] })
    // the card was shown for an ordinary change; meanwhile the mode became read-only, so leaving it is now sensitive and owes the dialog
    const blocked = { ...now, approvalMode: 'blocked' as const }
    const leave = decideSettingsChange(blocked, { changes: [{ setting: 'approvalMode', value: 'needs-approval' }] })
    expect(leave).toMatchObject({ ok: true, owed: [{ kind: 'leaveReadOnly' }] })
    // a server added with a program owes the dialog even though the request says nothing about it
    expect(decideSettingsChange({ ...now, mcpServers: { s: stdio() } }, { changes: [{ setting: 'mcpServers.s', value: stdio({ args: ['-y', 'a@2.0.0'] }) }] })).toMatchObject({ ok: true, owed: [{ kind: 'mcpStdio' }] })
  })

  it('AC-3.3 a change that is not valid now, or never was, applies nothing', () => {
    const now = base()
    expect(decideSettingsChange(now, { changes: [{ setting: 'mcpServers.gone', remove: true }] })).toEqual({ ok: false, reason: 'invalid' })
    expect(decideSettingsChange(now, { changes: [{ setting: 'remote.enabled', value: true }] })).toEqual({ ok: false, reason: 'invalid' })
    expect(decideSettingsChange(now, { changes: [] })).toEqual({ ok: false, reason: 'invalid' })
    expect(decideSettingsChange(now, { changes: [{ setting: 'voice.enabled', value: true }], extra: 1 })).toEqual({ ok: false, reason: 'invalid' })
  })
})

describe('secrets in a settings change', () => {
  it('AC-4.1 main takes the slots from the request and owes no dialog for them', () => {
    const now = base()
    expect(decideSettingsChange(now, { changes: [{ setting: 'secret.openai' }, { setting: 'secret.telegram' }] })).toEqual({ ok: true, patch: {}, owed: [], secrets: ['openai', 'telegram'] })
    expect(decideSettingsChange(now, { changes: [{ setting: 'secret.openai', value: 'x' }] })).toEqual({ ok: false, reason: 'invalid' })
    expect(decideSettingsChange(now, { changes: [{ setting: 'voice.enabled', value: true }] })).toMatchObject({ secrets: [] })
  })
})
