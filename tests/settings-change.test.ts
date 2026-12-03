import { describe, expect, it } from 'vitest'
import { defaultSettings } from '../src/shared/defaults'
import { decideSettingsChange } from '../src/shared/settings-policy'
import { applyChanges, changeIssues, changeView, inverseOf, uiPatchOf, type SettingsChangeInput } from '../src/shared/settings-change'
import { SETTINGS_REGISTRY } from '../src/shared/settings-registry'
import { MCP_MASK } from '../src/shared/mcp-secrets'
import type { McpServerConfig, Settings } from '../src/shared/types'

const base = (): Settings => ({ ...defaultSettings('en'), mcpServers: { files: { type: 'stdio', command: 'npx', args: ['-y', 'files@1.0.0'], enabled: true } } })
const one = (setting: string, value?: unknown): SettingsChangeInput => ({ changes: [{ setting, value }] })
const codes = (settings: Settings, input: SettingsChangeInput): string[] => changeIssues(settings, input).map((issue) => `${issue.code}:${issue.setting}`)

const getPath = (root: unknown, path: string): unknown => path.split('.').reduce<unknown>((node, key) => (node as Record<string, unknown>)[key], root)
const setPath = (root: Record<string, unknown>, path: string[], value: unknown): void => {
  const [head, ...rest] = path
  if (rest.length) setPath(root[head] as Record<string, unknown>, rest, value)
  else root[head] = value
}
const CANDIDATES: unknown[] = [true, false, 'x', 'es', 'en', 'meta', 'xai', '', '07:30', 0.5, 0.9, 1, 2, 3, 30, 1000, 1500, ['a'], 'local', 'off', 'needs-approval', 'blocked', 'whisper-small', 'windows', 'eleven_flash_v2_5', 'openai', 'high']

describe('applyChanges', () => {
  it('AC-2.4 one field keeps the rest of its section', () => {
    const settings = base()
    const sections = new Set<string>()
    for (const def of SETTINGS_REGISTRY.filter((d) => d.kind === 'value' && !d.agentRef)) {
      const current = getPath(settings, def.id)
      const next = CANDIDATES.find((candidate) => def.schema.safeParse(candidate).success && JSON.stringify(candidate) !== JSON.stringify(current))
      expect(next, def.id).not.toBeUndefined()
      const patch = applyChanges(settings, one(def.id, next))
      const [top, ...path] = def.id.split('.')
      expect(Object.keys(patch), def.id).toEqual([top])
      const expected = structuredClone(settings) as unknown as Record<string, unknown>
      if (path.length) setPath(expected[top] as Record<string, unknown>, path, next)
      else expected[top] = next
      expect(patch[top as keyof Settings], def.id).toEqual(expected[top])
      sections.add(top)
    }
    // every section that has a setting was covered
    for (const top of ['voice', 'telegram', 'whatsapp', 'background', 'privacy', 'dream', 'search', 'initiatives', 'images', 'autoReview', 'instagram', 'home']) expect(sections.has(top), top).toBe(true)
  })
})

describe('changeIssues', () => {
  it('AC-2.5 an invalid change applies nothing and names the setting', () => {
    const settings = base()
    expect(codes(settings, one('voice.enabled', true))).toEqual([])
    expect(codes(settings, one('voice.nope', true))).toEqual(['unknown:voice.nope'])
    expect(codes(settings, one('voice.enabled', 'yes'))).toEqual(['type:voice.enabled'])
    expect(codes(settings, one('language', 'fr'))).toEqual(['bounds:language'])
    expect(codes(settings, one('dream.capUsd', 99))).toEqual(['bounds:dream.capUsd'])
    expect(codes(settings, one('ui.volume', 33))).toEqual(['bounds:ui.volume'])
    expect(codes(settings, one('telegram.agentId', 'nobody'))).toEqual(['bounds:telegram.agentId'])
    expect(codes(settings, one('home.agentId', ''))).toEqual([])
    expect(codes(settings, one('home.externalUrl', 'http://x'))).toEqual(['excluded:home.externalUrl'])
    expect(codes(settings, one('routines', []))).toEqual(['excluded:routines'])
    // all or nothing: the good change is not the problem, the bad one is named
    expect(codes(settings, { changes: [{ setting: 'voice.enabled', value: true }, { setting: 'dream.capUsd', value: -1 }] })).toEqual(['bounds:dream.capUsd'])
    expect(codes(settings, { changes: [{ setting: 'voice.enabled', value: true }, { setting: 'voice.enabled', value: false }] })).toEqual(['type:voice.enabled'])
    expect(codes(settings, { changes: [{ setting: 'voice.enabled', remove: true }] })).toEqual(['type:voice.enabled'])
  })

  it('AC-2.13 adding an MCP server is refused, editing and removing are accepted', () => {
    const settings = base()
    const edited: McpServerConfig = { type: 'stdio', command: 'npx', args: ['-y', 'files@1.0.1'], enabled: true }
    expect(codes(settings, one('mcpServers.new', edited))).toEqual(['addServer:mcpServers.new'])
    expect(codes(settings, one('mcpServers.files', edited))).toEqual([])
    expect(codes(settings, { changes: [{ setting: 'mcpServers.files', remove: true }] })).toEqual([])
    expect(codes(settings, { changes: [{ setting: 'mcpServers.ghost', remove: true }] })).toEqual(['unknown:mcpServers.ghost'])
    expect(applyChanges(settings, one('mcpServers.files', edited)).mcpServers).toEqual({ files: edited })
    expect(applyChanges(settings, { changes: [{ setting: 'mcpServers.files', remove: true }] }).mcpServers).toEqual({})
  })

  it('AC-3.4 remote access is refused', () => {
    const settings = base()
    for (const id of ['remote', 'remote.enabled', 'remote.scopes.chat', 'remote.agentId']) expect(codes(settings, one(id, true)), id).toEqual([`excluded:${id}`])
    expect(codes(settings, one('devices', []))).toEqual(['unknown:devices'])
  })

  it('AC-3.5 an unpinned npx edit is refused', () => {
    const settings = base()
    const npx = (args: string[]): McpServerConfig => ({ type: 'stdio', command: 'npx', args, enabled: true })
    for (const args of [['-y', 'files@latest'], ['-y', 'files@^1.0.0'], ['-y', 'files']]) expect(codes(settings, one('mcpServers.files', npx(args))), args.join(' ')).toEqual(['npx:mcpServers.files'])
    expect(codes(settings, one('mcpServers.files', npx(['-y', 'files@2.0.0'])))).toEqual([])
    // only a launch that changes is checked: a stored unpinned server may change its tool list
    const loose = { ...settings, mcpServers: { files: npx(['-y', 'files']) } }
    expect(codes(loose, one('mcpServers.files', { ...npx(['-y', 'files']), tools: ['read'] }))).toEqual([])
  })
})

describe('changeView and inverseOf', () => {
  it('AC-2.1 the card lists each change old to new by label', () => {
    const settings = { ...base(), alwaysAllowTools: ['a', 'b'] }
    expect(changeView(settings, one('voice.enabled', true))).toEqual([{ setting: 'voice.enabled', labelKey: 'setting.voice.enabled', before: false, after: true, secret: false }])
    expect(changeView(settings, one('alwaysAllowTools', ['a']))[0]).toMatchObject({ before: 'a, b', after: 'a' })
    expect(changeView(settings, one('ui.volume', 35))[0]).toMatchObject({ labelKey: 'setting.ui.volume', after: '35%' })
    const long = changeView(settings, one('autoReview.instructions', 'x'.repeat(1000)))[0]
    expect(String(long.after).length).toBeLessThanOrEqual(301)
    expect(long.long).toBe(true)
  })

  it('AC-2.1 an MCP entry is shown by command or address and names, never a value', () => {
    const settings = { ...base(), mcpServers: { files: { type: 'stdio' as const, command: 'npx', args: ['-y', 'files@1.0.0'], env: { TOKEN: 'planted-secret-value' }, enabled: true } } }
    const edit = { type: 'stdio' as const, command: 'npx', args: ['-y', 'files@1.0.1'], env: { TOKEN: MCP_MASK }, enabled: true }
    const [view] = changeView(settings, one('mcpServers.files', edit))
    expect(view).toMatchObject({ labelKey: 'setting.mcpServers', subject: 'files' })
    expect(JSON.stringify(view)).not.toContain('planted-secret-value')
    expect(String(view.after)).toContain('files@1.0.1')
    expect(String(view.after)).toContain('TOKEN')
    expect(changeView(settings, { changes: [{ setting: 'mcpServers.files', remove: true }] })[0]).toMatchObject({ labelKey: 'setting.mcpServers.remove', removed: true })
  })

  it('AC-5.1 inverseOf restores the old values', () => {
    const settings = { ...base(), alwaysAllowTools: ['a', 'b'] }
    const input: SettingsChangeInput = { changes: [{ setting: 'voice.enabled', value: true }, { setting: 'alwaysAllowTools', value: ['a'] }, { setting: 'ui.music', value: false }] }
    // interface preferences live in the window: their old values come back in the tool result, not from the settings
    expect(inverseOf(settings, input)).toEqual({ changes: [{ setting: 'voice.enabled', value: false }, { setting: 'alwaysAllowTools', value: ['a', 'b'] }] })
    // a server edit goes back to the old entry with its values masked; a removal has no inverse (adding is connect_mcp's)
    const stored = { type: 'http' as const, url: 'https://a.example/mcp', headers: { A: 'secret-header' }, enabled: true }
    const withServer = { ...settings, mcpServers: { w: stored } }
    const back = inverseOf(withServer, one('mcpServers.w', { ...stored, url: 'https://b.example/mcp', headers: { A: MCP_MASK } }))
    expect(back).toEqual({ changes: [{ setting: 'mcpServers.w', value: { ...stored, headers: { A: MCP_MASK } } }] })
    expect(inverseOf(withServer, { changes: [{ setting: 'mcpServers.w', remove: true }] })).toEqual({ changes: [] })
  })
})

describe('interface preferences', () => {
  it('AC-5.4 interface preferences map to the window patch', () => {
    expect(uiPatchOf({ changes: [{ setting: 'ui.sounds', value: false }, { setting: 'ui.music', value: true }, { setting: 'ui.volume', value: 35 }, { setting: 'ui.motion', value: false }, { setting: 'voice.enabled', value: true }] })).toEqual({ sounds: false, music: true, volume: 35, motion: false })
    expect(uiPatchOf(one('voice.enabled', true))).toEqual({})
    const settings = base()
    for (const volume of [33, 105, -5]) expect(codes(settings, one('ui.volume', volume)), String(volume)).toEqual(['bounds:ui.volume'])
    for (const volume of [0, 5, 100]) expect(codes(settings, one('ui.volume', volume))).toEqual([])
    expect(codes(settings, one('ui.music', 'on'))).toEqual(['type:ui.music'])
  })

  it('AC-5.7 there is no theme setting', () => {
    expect(codes(base(), one('ui.theme', 'light'))).toEqual(['unknown:ui.theme'])
    expect(codes(base(), one('theme', 'light'))).toEqual(['unknown:theme'])
  })
})

describe('agents', () => {
  const agentOf = (settings: Settings, id: string) => settings.agents.find((agent) => agent.id === id)!

  it('AC-2.5 an agent field is validated and only that field changes', () => {
    const settings = base()
    expect(codes(settings, one('agents.programador.model', 'some-model'))).toEqual([])
    const patch = applyChanges(settings, one('agents.programador.model', 'some-model'))
    expect(Object.keys(patch)).toEqual(['agents'])
    expect(patch.agents).toHaveLength(settings.agents.length)
    expect(agentOf({ ...settings, ...patch }, 'programador')).toEqual({ ...agentOf(settings, 'programador'), model: 'some-model' })
    expect(patch.agents!.filter((agent) => agent.id !== 'programador')).toEqual(settings.agents.filter((agent) => agent.id !== 'programador'))
    for (const [id, value, code] of [
      ['agents.programador.provider', 'openai', 'bounds'],
      ['agents.programador.effort', 'extreme', 'bounds'],
      ['agents.programador.tools', 'run_command', 'type'],
      ['agents.programador.allowMcp', 'yes', 'type'],
      ['agents.programador.canDelegate', true, 'unknown'],
      ['agents.nobody.model', 'x', 'unknown']
    ] as const) expect(codes(settings, one(id, value)), id).toEqual([`${code}:${id}`])
    // an agent that works in a company belongs to the company, which Alma may not touch
    const company = { ...settings, agents: [...settings.agents, { ...agentOf(settings, 'general'), id: 'staff', companyId: 'c1' }] }
    expect(codes(company, one('agents.staff.model', 'x'))).toEqual(['excluded:agents.staff.model'])
  })

  it('AC-3.2 giving an agent run_command or MCP access is a sensitive change', () => {
    const settings = base()
    const tools = [...agentOf(settings, 'investigador').tools, 'run_command']
    for (const [id, value, reason] of [
      ['agents.investigador.tools', tools, 'runCommand'],
      ['agents.investigador.allowMcp', true, 'allowMcp'],
      ['agents.investigador.autoApproveTools', ['write_file'], 'autoApprove']
    ] as const) {
      const decided = decideSettingsChange(settings, one(id, value))
      expect(decided, id).toMatchObject({ ok: true, owed: [{ kind: reason }] })
    }
    expect(decideSettingsChange(settings, one('agents.investigador.model', 'm'))).toMatchObject({ ok: true, owed: [] })
  })

  it('AC-2.5 the default agent and the last agent cannot be deleted', () => {
    const settings = base()
    const remove = (id: string): SettingsChangeInput => ({ changes: [{ setting: id, remove: true }] })
    expect(codes(settings, remove('agents.general'))).toEqual(['defaultAgent:agents.general'])
    expect(codes(settings, remove('agents.revisor'))).toEqual([])
    expect(applyChanges(settings, remove('agents.revisor')).agents!.map((agent) => agent.id)).not.toContain('revisor')
    expect(codes(settings, remove('agents.ghost'))).toEqual(['unknown:agents.ghost'])
    const alone = { ...settings, defaultAgentId: 'other', agents: [agentOf(settings, 'general')] }
    expect(codes(alone, remove('agents.general'))).toEqual(['lastAgent:agents.general'])
    expect(codes(settings, one('agents.revisor', 'x'))).toEqual(['type:agents.revisor'])
  })

  it('AC-2.1 the card names the agent and AC-5.1 the inverse restores the field', () => {
    const settings = base()
    const [view] = changeView(settings, one('agents.programador.effort', 'low'))
    expect(view).toMatchObject({ labelKey: 'setting.agents.effort', subject: agentOf(settings, 'programador').name, before: 'medium', after: 'low' })
    expect(inverseOf(settings, one('agents.programador.effort', 'low'))).toEqual({ changes: [{ setting: 'agents.programador.effort', value: 'medium' }] })
    expect(inverseOf(settings, { changes: [{ setting: 'agents.revisor', remove: true }] })).toEqual({ changes: [] })
  })
})

describe('secrets', () => {
  it('AC-4.1 a secret change carries no value and only names a known slot', () => {
    const settings = base()
    expect(codes(settings, { changes: [{ setting: 'secret.openai' }] })).toEqual([])
    expect(codes(settings, one('secret.openai', 'sk-abcdefghijklmnop1234'))).toEqual(['secretValue:secret.openai'])
    expect(codes(settings, { changes: [{ setting: 'secret.openai', remove: true }] })).toEqual(['type:secret.openai'])
    expect(codes(settings, { changes: [{ setting: 'secret.email' }] })).toEqual(['unknown:secret.email'])
    expect(codes(settings, { changes: [{ setting: 'secret' }] })).toEqual(['unknown:secret'])
    // nothing of it is a stored setting, and it has no inverse
    expect(applyChanges(settings, { changes: [{ setting: 'secret.openai' }] })).toEqual({})
    expect(inverseOf(settings, { changes: [{ setting: 'secret.openai' }] })).toEqual({ changes: [] })
    expect(changeView(settings, { changes: [{ setting: 'secret.openai' }] })).toEqual([{ setting: 'secret.openai', labelKey: 'setting.secret', subject: 'openai', secret: true }])
  })
})
