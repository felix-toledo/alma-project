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
    for (const excluded of ['remote', 'companies', 'companySecrets', 'routines', 'vaults', 'activeVault', 'attachments', 'mailSecrets']) expect(view.settings, excluded).not.toHaveProperty(excluded)
    expect(view.settings.voice.enabled).toBe(false)
    expect(view.note).toMatch(/interface preferences/)
    // one section only
    const voice = JSON.parse(await getSettingsTool.run({ section: 'voice' }, context())) as { settings: Record<string, unknown> }
    expect(Object.keys(voice.settings)).toEqual(['voice'])
    await expect(getSettingsTool.run({ section: 'remote' }, context())).rejects.toThrow()
  })

  it('AC-1.3 get_settings shows addresses and the mail list without a secret', async () => {
    const settings = defaultSettings('en')
    const planted: Partial<Settings> = {
      providers: { ...settings.providers, xai: { apiKey: SECRET, baseUrl: 'http://user:pass@xai.example:9000/v1' } },
      home: { ...settings.home, mode: 'external', externalUrl: 'http://admin:hunter2@192.168.1.20:8123' }
    }
    const result = await getSettingsTool.run({}, context(planted))
    const view = JSON.parse(result) as { settings: Record<string, any> }
    expect(view.settings.providers.xai).toEqual({ hasKey: true, fromEnv: false, baseUrl: `http://${MCP_MASK}@xai.example:9000/v1` })
    expect(view.settings.home.externalUrl).toBe(`http://${MCP_MASK}@192.168.1.20:8123`)
    expect(view.settings.home.mode).toBe('external')
    for (const hidden of ['pass@', 'hunter2', SECRET]) expect(result, hidden).not.toContain(hidden)
    expect(view.settings).not.toHaveProperty('chat')
    await expect(getSettingsTool.run({ section: 'chat' }, context())).rejects.toThrow()
  })

  it('AC-1.3 get_settings shows addresses and the mail list without a secret (mail)', async () => {
    const MAILPW = 'planted-mail-password-4242'
    const account = (id: string, label: string) => ({ id, label, address: `${id}@example.com`, imapHost: 'imap.example.com', imapPort: 993, smtpHost: 'smtp.example.com', smtpPort: 465 })
    const planted: Partial<Settings> = { mailAccounts: [account('a1', 'Work'), account('a2', 'Home')], mailDefaultId: 'a2', mailSecrets: { a1: MAILPW } }
    const result = await getSettingsTool.run({}, context(planted))
    const view = JSON.parse(result) as { settings: Record<string, any> }
    expect(view.settings.mailAccounts).toEqual([
      { ...account('a1', 'Work'), isDefault: false, hasPassword: true },
      { ...account('a2', 'Home'), isDefault: true, hasPassword: false }
    ])
    expect(view.settings).not.toHaveProperty('mailSecrets')
    expect(view.settings).not.toHaveProperty('mailDefaultId')
    expect(result).not.toContain(MAILPW)
    const only = JSON.parse(await getSettingsTool.run({ section: 'mailAccounts' }, context(planted))) as { settings: Record<string, unknown> }
    expect(Object.keys(only.settings)).toEqual(['mailAccounts'])
    await expect(getSettingsTool.run({ section: 'mailSecrets' }, context(planted))).rejects.toThrow()
    await expect(getSettingsTool.run({ section: 'mailDefaultId' }, context(planted))).rejects.toThrow()
    // the tool says mail accounts can be read and edited
    expect(updateSettingsTool.description).toContain('mailAccounts.<accountId>')
    expect(updateSettingsTool.description).not.toMatch(/mail accounts\./)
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

describe('the theme', () => {
  it('AC-5.7 the theme goes to the window and no window answers: nothing changes', async () => {
    const host = fakeHost({ ok: true, message: JSON.stringify({ theme: 'dark' }) })
    const result = await updateSettingsTool.run(change('ui.theme', 'light'), context({}, host))
    expect(host.requests).toEqual([{ action: 'ui.prefs', patch: { theme: 'light' } }])
    expect(result).toContain('Theme (ui.theme): dark -> light')
    // an ordinary change: no forced card, so "Always allow" covers it
    expect(updateSettingsTool.alwaysAsk!(change('ui.theme', 'light'), context())).toBe(false)
    const none = fakeHost({ ok: false, message: 'noWindow' })
    expect(await updateSettingsTool.run(change('ui.theme', 'light'), context({}, none))).toMatch(/No window answered/)
    expect(updateSettingsTool.description).toContain('ui.theme')
    expect(updateSettingsTool.description).not.toMatch(/no theme control/)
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

  it('AC-4.3 the Home Assistant token is a slot with no value and always shows the card', async () => {
    const ctx = context({ alwaysAllowTools: ['update_settings'] })
    expect(updateSettingsTool.alwaysAsk!(secret('homeToken'), ctx)).toBe(true)
    const preview = (await updateSettingsTool.preview!(secret('homeToken'), ctx)) as unknown as { settings: { changes: unknown[]; secretSlots: string[] } }
    expect(preview.settings.secretSlots).toEqual(['homeToken'])
    expect(preview.settings.changes).toEqual([{ setting: 'secret.homeToken', labelKey: 'setting.secret', subject: 'homeToken', secret: true }])
    await expect(updateSettingsTool.validate!(change('secret.homeToken', 'a-token'), ctx)).rejects.toMatchObject({ text: { key: 'tool.settings.invalid' } })
    const connected = await updateSettingsTool.run(secret('homeToken'), context({}, fakeHost({ ok: true, message: 'applied;home:connected' })))
    expect(connected).toContain('Home Assistant connected')
    // an empty field: the address was saved and nothing was connected
    const empty = await updateSettingsTool.run(secret('homeToken'), context({}, fakeHost({ ok: true, message: 'applied:homeToken' })))
    expect(empty).toContain('Nothing was set for homeToken')
    expect(empty).not.toContain('Home Assistant connected')
    const failed = await updateSettingsTool.run(secret('homeToken'), context({}, fakeHost({ ok: true, message: 'applied;home:failed' })))
    expect(failed).toContain('did not connect')
  })

  it('AC-4.4 a mail password is named by account id in the result and the card always shows', async () => {
    const accounts = [{ id: 'a1', label: 'Work', address: 'w@example.com', imapHost: 'i', imapPort: 993, smtpHost: 's', smtpPort: 465 }]
    const ctx = context({ mailAccounts: accounts, alwaysAllowTools: ['update_settings'] })
    expect(updateSettingsTool.alwaysAsk!(secret('email:a1'), ctx)).toBe(true)
    const preview = (await updateSettingsTool.preview!(secret('email:a1'), ctx)) as unknown as { settings: { secretSlots: string[] } }
    expect(preview.settings.secretSlots).toEqual(['email:a1'])
    await expect(updateSettingsTool.validate!(change('secret.email:a1', 'hunter2'), ctx)).rejects.toMatchObject({ text: { key: 'tool.settings.invalid' } })
    expect(await updateSettingsTool.run(secret('email:a1'), context({ mailAccounts: accounts }, fakeHost({ ok: true, message: 'applied' })))).toContain('Set by the person on the card: email:a1.')
    expect(await updateSettingsTool.run(secret('email:a1'), context({ mailAccounts: accounts }, fakeHost({ ok: true, message: 'applied:email:a1' })))).toContain('Nothing was set for email:a1')
  })

  it('AC-4.5 a typed secret appears nowhere', async () => {
    const TYPED = 'typed-secret-value-98765'
    // main answers with fixed words only; even if it said more, the model never reads it
    const replies = [
      { ok: true, message: `applied;home:connected ${TYPED}` },
      { ok: true, message: `applied;home:failed ${TYPED}` },
      { ok: false, message: `cancelled ${TYPED}` },
      { ok: false, message: `invalid ${TYPED}` },
      { ok: false, message: `login failed for ${TYPED}` }
    ]
    for (const reply of replies) {
      const host = fakeHost(reply)
      const reported: Record<string, unknown>[] = []
      const ctx = { ...context({ mailAccounts: [{ id: 'a1', label: 'Work', address: 'w@example.com', imapHost: 'i', imapPort: 993, smtpHost: 's', smtpPort: 465 }] }, host), reportAudit: (detail: Record<string, unknown>) => void reported.push(detail) } as ToolContext
      const input = { changes: [{ setting: 'secret.openai' }, { setting: 'secret.homeToken' }, { setting: 'secret.email:a1' }] }
      await updateSettingsTool.validate!(input, ctx)
      const preview = JSON.stringify(await updateSettingsTool.preview!(input, ctx))
      let seen: string
      try {
        seen = await updateSettingsTool.run(input, ctx)
      } catch (error) {
        seen = String((error as ToolError).message) + JSON.stringify((error as ToolError).text ?? {})
      }
      expect(`${seen}${preview}${JSON.stringify(reported)}${JSON.stringify(host.requests)}`, reply.message).not.toContain(TYPED)
    }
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

  it('AC-6.3 the settings card still stages its secret through settings.apply and no input message is involved', async () => {
    const host = fakeHost({ ok: true, message: 'applied' })
    await updateSettingsTool.run(secret('openai'), context({}, host))
    // spec 054 adds channels, not a path: the 041 secret still travels as a settings.apply and nothing of it is an input.* message
    expect(host.requests.map((request) => request.action)).toEqual(['settings.apply'])
    expect(JSON.stringify(host.requests)).not.toContain('input.')
  })
})
