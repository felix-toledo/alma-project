import { describe, expect, it } from 'vitest'
import { appTools, type RunContext } from '../src/coordinator/agent'
import { getSettingsTool, offersSettingsTools, updateSettingsTool } from '../src/coordinator/tools/settings'
import { ToolError, type Host, type ToolContext } from '../src/coordinator/tools/types'
import { defaultSettings } from '../src/shared/defaults'
import { MCP_MASK } from '../src/shared/mcp-secrets'
import type { HostRequest, Settings } from '../src/shared/types'

const SECRET = 'planted-secret-value-12345'
const KEYLIKE = 'sk-abcdefghijklmnop1234'

const fakeHost = (reply: { ok: boolean; message: string } = { ok: true, message: 'applied' }): Host & { requests: HostRequest[] } => {
  const requests: HostRequest[] = []
  return { requests, request: async (request) => (requests.push(request), reply) }
}
const context = (over: Partial<Settings> = {}, host: Host = fakeHost()): ToolContext => ({
  workspace: '',
  signal: new AbortController().signal,
  settings: { ...defaultSettings('en'), ...over },
  host,
  threadId: 't1',
  agentId: 'general'
})

describe('get_settings', () => {
  it('AC-1.1 get_settings returns the public view without excluded sections', async () => {
    const settings = defaultSettings('en')
    const planted: Partial<Settings> = {
      providers: { ...settings.providers, openai: { apiKey: SECRET } },
      mcpServers: {
        s: { type: 'stdio', command: 'npx', args: ['-y', 'a@1.0.0'], env: { TOKEN: SECRET }, enabled: true },
        w: { type: 'http', url: 'https://a.example/mcp', headers: { Authorization: SECRET }, enabled: true }
      },
      companySecrets: { c1: SECRET },
      mailSecrets: { m1: SECRET },
      defaultWorkspace: KEYLIKE
    }
    const result = await getSettingsTool.run({}, context(planted))
    const view = JSON.parse(result) as { settings: Record<string, any>; note: string }
    expect(view.settings.providers.openai).toEqual({ hasKey: true, fromEnv: false })
    expect(view.settings.mcpServers.s.env.TOKEN).toBe(MCP_MASK)
    expect(view.settings.mcpServers.w.headers.Authorization).toBe(MCP_MASK)
    expect(view.settings.defaultWorkspace).not.toContain('sk-')
    for (const excluded of ['remote', 'companies', 'companySecrets', 'routines', 'vaults', 'activeVault', 'attachments', 'mailAccounts', 'mailSecrets']) expect(view.settings, excluded).not.toHaveProperty(excluded)
    expect(view.settings.voice.enabled).toBe(false)
    expect(view.note).toMatch(/interface preferences/)
    // one section only
    const voice = JSON.parse(await getSettingsTool.run({ section: 'voice' }, context())) as { settings: Record<string, unknown> }
    expect(Object.keys(voice.settings)).toEqual(['voice'])
    await expect(getSettingsTool.run({ section: 'remote' }, context())).rejects.toThrow()
  })

  it('AC-1.2 a planted secret appears nowhere', async () => {
    const settings = defaultSettings('en')
    const result = await getSettingsTool.run({}, context({ providers: { ...settings.providers, anthropic: { apiKey: SECRET } }, mcpServers: { s: { type: 'stdio', command: 'x', env: { K: SECRET }, enabled: true } }, companySecrets: { c: SECRET } }))
    expect(result).not.toContain(SECRET)
  })
})

describe('where the tools are offered', () => {
  it('AC-5.2 the change tool is not offered outside the desktop', () => {
    const run = { depth: 0, hasSeat: false }
    expect(offersSettingsTools(run)).toBe(true)
    for (const channel of ['telegram', 'remote', 'voice', 'whatsapp', 'company'] as const) expect(offersSettingsTools({ ...run, channel }), channel).toBe(false)
    expect(offersSettingsTools({ ...run, unattended: true })).toBe(false)
  })

  it('AC-5.3 not offered to a company agent or a subagent; read tool still is', () => {
    const run = { depth: 0, hasSeat: false }
    expect(offersSettingsTools({ ...run, hasSeat: true })).toBe(false)
    expect(offersSettingsTools({ ...run, depth: 1 })).toBe(false)
    const ctx = (over: Record<string, unknown>) => ({ getSettings: () => defaultSettings('en'), thread: {}, depth: 0, ...over }) as unknown as RunContext
    for (const over of [{ depth: 1 }, { company: {} }, { thread: { channel: 'telegram' } }]) {
      const names = appTools(ctx(over)).map((tool) => tool.name)
      expect(names, JSON.stringify(over)).toContain('get_settings')
      expect(names, JSON.stringify(over)).not.toContain('update_settings')
    }
    expect(appTools(ctx({})).map((tool) => tool.name)).toContain('update_settings')
  })
})

type Preview = { settings: { changes: Record<string, unknown>[]; sensitive: boolean; alwaysNote: boolean } }
const change = (setting: string, value?: unknown) => ({ changes: [{ setting, value }] })

describe('update_settings', () => {
  it('AC-2.1 the card lists each change old to new by label', async () => {
    expect(updateSettingsTool.risk).toBe('write')
    expect(updateSettingsTool.previewRequired).toBe(true)
    const ordinary = (await updateSettingsTool.preview!(change('voice.enabled', true), context())) as unknown as Preview
    expect(ordinary.settings.changes).toEqual([{ setting: 'voice.enabled', labelKey: 'setting.voice.enabled', before: false, after: true, secret: false }])
    expect(ordinary.settings).toMatchObject({ sensitive: false, alwaysNote: true })
    expect(updateSettingsTool.alwaysAsk!(change('voice.enabled', true), context())).toBe(false)
    const sensitive = (await updateSettingsTool.preview!(change('approvalMode', 'always-allow'), context())) as unknown as Preview
    expect(sensitive.settings).toMatchObject({ sensitive: true, alwaysNote: false })
    expect(updateSettingsTool.alwaysAsk!(change('approvalMode', 'always-allow'), context())).toBe(true)
    // an invalid change is not sensitive: it never reaches a card
    expect(updateSettingsTool.alwaysAsk!(change('approvalMode', 'nope'), context())).toBe(false)
  })

  it('AC-2.2 an allowed change is applied and listed by name', async () => {
    const host = fakeHost()
    // the settings changed while the card waited: the old value comes from the settings of the run, not of the card
    const result = await updateSettingsTool.run(change('dream.capUsd', 1), context({ dream: { enabled: false, capUsd: 2 } }, host))
    expect(host.requests).toEqual([{ action: 'settings.apply', changes: change('dream.capUsd', 1), origin: { tool: 'update_settings', threadId: 't1' } }])
    expect(result).toContain('Dream: nightly spending cap (USD) (dream.capUsd): 2 -> 1')
  })

  it('AC-2.7 audits key names and approvalMode, never a secret', async () => {
    const reported: Record<string, unknown>[] = []
    const ctx = { ...context({ mcpServers: { files: { type: 'stdio', command: 'npx', args: ['-y', 'files@1.0.0'], env: { TOKEN: SECRET }, enabled: true } } }), reportAudit: (detail: Record<string, unknown>) => void reported.push(detail) } as ToolContext
    const input = { changes: [{ setting: 'approvalMode', value: 'always-allow' }, { setting: 'mcpServers.files', value: { type: 'stdio', command: 'npx', args: ['-y', 'files@1.0.0'], env: { TOKEN: SECRET }, enabled: false } }] }
    await updateSettingsTool.validate!(input, ctx)
    expect(reported).toEqual([{ changes: 2, settings: 'approvalMode,mcpServers.files', approvalMode: 'always-allow' }])
    expect(JSON.stringify(reported)).not.toContain(SECRET)
  })

  it('AC-3.3 the tool uses settings.apply and never settings.patch', async () => {
    const host = fakeHost({ ok: false, message: 'cancelled' })
    await expect(updateSettingsTool.run(change('voice.enabled', true), context({}, host))).rejects.toMatchObject({ text: { key: 'tool.settings.cancelled' } })
    expect(host.requests.map((request) => request.action)).toEqual(['settings.apply'])
    // a refused change never reaches the host
    const none = fakeHost()
    await expect(updateSettingsTool.validate!(change('voice.nope', true), context({}, none))).rejects.toBeInstanceOf(ToolError)
    await expect(updateSettingsTool.run(change('voice.nope', true), context({}, none))).rejects.toMatchObject({ text: { key: 'tool.settings.invalid' } })
    expect(none.requests).toEqual([])
  })
})

describe('interface preferences', () => {
  it('AC-5.4 a preference goes to the window and the result shows the previous value', async () => {
    const host = fakeHost({ ok: true, message: JSON.stringify({ music: true, volume: 70 }) })
    const input = { changes: [{ setting: 'ui.music', value: false }, { setting: 'ui.volume', value: 35 }] }
    const result = await updateSettingsTool.run(input, context({}, host))
    // nothing of it is a stored setting: main's settings request is not made
    expect(host.requests).toEqual([{ action: 'ui.prefs', patch: { music: false, volume: 35 } }])
    expect(result).toContain('Background music (ui.music): on -> off')
    expect(result).toContain('Volume (ui.volume): 70% -> 35%')
  })

  it('AC-5.4 a change of stored settings and a preference are applied each where it lives', async () => {
    const host = fakeHost({ ok: true, message: '{}' })
    await updateSettingsTool.run({ changes: [{ setting: 'voice.enabled', value: true }, { setting: 'ui.sounds', value: false }] }, context({}, host))
    expect(host.requests.map((request) => request.action)).toEqual(['settings.apply', 'ui.prefs'])
    expect(host.requests[0]).toMatchObject({ changes: { changes: [{ setting: 'voice.enabled', value: true }] } })
  })

  it('AC-5.4 no window answers: nothing changes', async () => {
    const host = fakeHost({ ok: false, message: 'noWindow' })
    const result = await updateSettingsTool.run(change('ui.music', false), context({}, host))
    expect(result).toMatch(/No window answered/)
    expect(host.requests.map((request) => request.action)).toEqual(['ui.prefs'])
  })
})

describe('secrets', () => {
  const secret = (...slots: string[]) => ({ changes: slots.map((slot) => ({ setting: `secret.${slot}` })) })

  it('AC-4.1 a secret is never an input and always shows the card', async () => {
    // even with the tool always allowed
    const ctx = context({ alwaysAllowTools: ['update_settings'] })
    expect(updateSettingsTool.alwaysAsk!(secret('openai'), ctx)).toBe(true)
    const preview = (await updateSettingsTool.preview!(secret('openai', 'telegram'), ctx)) as unknown as { settings: { changes: unknown[]; secretSlots: string[]; alwaysNote: boolean } }
    expect(preview.settings.secretSlots).toEqual(['openai', 'telegram'])
    expect(preview.settings.changes).toEqual([
      { setting: 'secret.openai', labelKey: 'setting.secret', subject: 'openai', secret: true },
      { setting: 'secret.telegram', labelKey: 'setting.secret', subject: 'telegram', secret: true }
    ])
    // a value is refused before any card
    await expect(updateSettingsTool.validate!(change('secret.openai', 'a-value'), ctx)).rejects.toMatchObject({ text: { key: 'tool.settings.invalid' } })
  })

  it('AC-4.2 a key pasted in the text is not stored', async () => {
    const host = fakeHost()
    await expect(updateSettingsTool.run(change('secret.openai', KEYLIKE), context({}, host))).rejects.toMatchObject({ text: { key: 'tool.settings.invalid' } })
    await expect(updateSettingsTool.run(change('secret.openai', KEYLIKE), context({}, host))).rejects.toThrow(/never send its value/)
    expect(host.requests).toEqual([])
    expect(JSON.stringify(host.requests)).not.toContain(KEYLIKE)
  })

  it('AC-4.1 the result names the slots the person left empty and never a value', async () => {
    const host = fakeHost({ ok: true, message: 'applied:telegram' })
    const result = await updateSettingsTool.run(secret('openai', 'telegram'), context({}, host))
    expect(host.requests).toEqual([{ action: 'settings.apply', changes: secret('openai', 'telegram'), origin: { tool: 'update_settings', threadId: 't1' } }])
    expect(result).toContain('Set by the person on the card: openai.')
    expect(result).toContain('Nothing was set for telegram: the field was left empty.')
  })
})
