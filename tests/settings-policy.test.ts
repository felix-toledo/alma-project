import { describe, expect, it } from 'vitest'
import { MCP_MASK } from '../src/shared/mcp-secrets'
import { defaultSettings } from '../src/shared/defaults'
import { isMessageKey } from '../src/shared/i18n/messages'
import { SECTION_STATUS, SETTINGS_REGISTRY } from '../src/shared/settings-registry'
import { agentMayTouch, confirmationsOwed, decideAgentChange, decideSettingsChange, parseSettingsReply, sensitiveReasons, settingsReply } from '../src/shared/settings-policy'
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
      // `providers` is a secret section whose only plain value is the xAI address (spec 041 Q14)
      if (top !== 'ui') expect(['registry', 'secret'], def.id).toContain(SECTION_STATUS[top])
      if (top === 'providers') expect(def.id).toBe('providers.xai.baseUrl')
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

describe('address settings', () => {
  const addresses = (): Settings => ({ ...base(), home: { enabled: true, mode: 'external', externalUrl: 'http://old:8123', mirrored: false, agentId: '' } })
  const xaiAt = (s: Settings, baseUrl: string): Settings => ({ ...s, providers: { ...s.providers, xai: { ...s.providers.xai, baseUrl } } })

  it('AC-3.6 an address setting owes a native dialog', () => {
    const before = addresses()
    const cases: [string, Settings, string[]][] = [
      ['providerAddress', xaiAt(before, 'https://other.example/v1'), [`xAI: ${before.providers.xai.baseUrl} -> https://other.example/v1`]],
      ['homeAddress', { ...before, home: { ...before.home, externalUrl: 'http://new:8123' } }, ['http://old:8123 -> http://new:8123']],
      ['homeEngine', { ...before, home: { ...before.home, mode: 'managed' } }, ['mode: external -> managed']],
      ['homeEngine', { ...before, home: { ...before.home, mirrored: true } }, ['mirrored: false -> true']]
    ]
    for (const [reason, after, names] of cases) {
      expect(sensitiveReasons(before, after), reason).toEqual([reason])
      expect(confirmationsOwed(before, after, 'agent'), reason).toEqual([{ kind: reason, names }])
      // the window keeps today's two dialogs only (BR-10)
      expect(confirmationsOwed(before, after, 'window'), reason).toEqual([])
    }
    // the same value written again is no change
    expect(sensitiveReasons(before, xaiAt(before, before.providers.xai.baseUrl))).toEqual([])
    expect(sensitiveReasons(before, { ...before, home: { ...before.home, externalUrl: 'http://old:8123' } })).toEqual([])
    // credentials inside an address are masked in the line the dialog shows
    const secretive = { ...before, home: { ...before.home, externalUrl: 'http://admin:hunter2@old:8123' } }
    const owed = confirmationsOwed(secretive, { ...secretive, home: { ...secretive.home, externalUrl: 'http://bob:pw9@new:8123' } }, 'agent')
    expect(JSON.stringify(owed)).not.toMatch(/hunter2|pw9|admin|bob/)
    // a mixed call is sensitive as a whole (AC-2.11)
    expect(sensitiveReasons(before, { ...xaiAt(before, 'https://other.example/v1'), voice: { ...before.voice, enabled: true } })).toEqual(['providerAddress'])
  })

  it('AC-3.3 main decides again from the stored addresses, and no provider key travels in the patch', () => {
    const now = addresses()
    const change = { changes: [{ setting: 'providers.xai.baseUrl', value: 'https://other.example/v1' }, { setting: 'home.mode', value: 'managed' }] }
    const decided = decideSettingsChange({ ...now, providers: { ...now.providers, xai: { apiKey: 'planted-key-value', baseUrl: now.providers.xai.baseUrl } } }, change)
    expect(decided).toMatchObject({ ok: true, providerAddress: { xai: 'https://other.example/v1' }, owed: [{ kind: 'providerAddress' }, { kind: 'homeEngine' }] })
    if (decided.ok) {
      expect(decided.patch).not.toHaveProperty('providers')
      expect(JSON.stringify(decided)).not.toContain('planted-key-value')
      expect(decided.patch.home).toEqual({ ...now.home, mode: 'managed' })
    }
    // the address the card showed was already stored meanwhile: it owes nothing now
    const same = decideSettingsChange(xaiAt(now, 'https://other.example/v1'), { changes: [{ setting: 'providers.xai.baseUrl', value: 'https://other.example/v1' }] })
    expect(same).toMatchObject({ ok: true, owed: [] })
  })
})

describe('mail connection fields', () => {
  const account = (id: string, label: string) => ({ id, label, address: `${id}@example.com`, imapHost: 'imap.example.com', imapPort: 993, smtpHost: 'smtp.example.com', smtpPort: 465 })
  const mail = (): Settings => ({ ...base(), mailAccounts: [account('a1', 'Work'), account('a2', 'Home')], mailDefaultId: 'a1' })
  const edit = (setting: string, value: unknown) => ({ changes: [{ setting, value }] })

  it('AC-3.7 mail connection fields owe a native dialog, label and default do not', () => {
    const before = mail()
    const fields: [string, unknown, string][] = [
      ['address', 'new@example.com', 'a1@example.com -> new@example.com'],
      ['imapHost', 'imap.other.com', 'imap.example.com -> imap.other.com'],
      ['imapPort', 143, '993 -> 143'],
      ['smtpHost', 'smtp.other.com', 'smtp.example.com -> smtp.other.com'],
      ['smtpPort', 587, '465 -> 587']
    ]
    for (const [field, value, moved] of fields) {
      const decided = decideSettingsChange(before, edit(`mailAccounts.a1.${field}`, value))
      expect(decided, field).toMatchObject({ ok: true, owed: [{ kind: 'mailConnection', names: [`Work: ${field}: ${moved}`] }] })
      const after = { ...before, ...(decided.ok ? decided.patch : {}), mailAccounts: before.mailAccounts.map((a) => (a.id === 'a1' ? { ...a, [field]: value } : a)) }
      expect(sensitiveReasons(before, after), field).toEqual(['mailConnection'])
      // the window keeps today's two dialogs only (BR-10)
      expect(confirmationsOwed(before, after, 'window'), field).toEqual([])
    }
    // the label and the default are ordinary, and so is writing the stored value again
    expect(decideSettingsChange(before, edit('mailAccounts.a1.label', 'Office'))).toMatchObject({ ok: true, owed: [] })
    expect(decideSettingsChange(before, edit('mailDefaultId', 'a2'))).toMatchObject({ ok: true, owed: [] })
    expect(decideSettingsChange(before, edit('mailAccounts.a1.imapHost', 'imap.example.com'))).toMatchObject({ ok: true, owed: [] })
    // a mixed call is sensitive as a whole (AC-2.11)
    expect(decideSettingsChange(before, { changes: [{ setting: 'mailAccounts.a1.label', value: 'Office' }, { setting: 'mailAccounts.a2.smtpPort', value: 25 }, { setting: 'voice.enabled', value: true }] })).toMatchObject({ ok: true, owed: [{ kind: 'mailConnection', names: ['Home: smtpPort: 465 -> 25'] }] })
  })

  it('AC-4.4 the decision routes a mail password slot by account id and carries no value', () => {
    const now = mail()
    const decided = decideSettingsChange(now, { changes: [{ setting: 'secret.email:a2' }, { setting: 'secret.openai' }] })
    expect(decided).toEqual({ ok: true, patch: {}, owed: [], secrets: ['email:a2', 'openai'], homeToken: false })
    expect(decideSettingsChange(now, { changes: [{ setting: 'secret.email:a2', value: 'hunter2' }] })).toEqual({ ok: false, reason: 'invalid' })
    expect(decideSettingsChange(now, { changes: [{ setting: 'secret.email:ghost' }] })).toEqual({ ok: false, reason: 'invalid' })
    // fixed words name the account id of an empty field
    expect(parseSettingsReply(settingsReply(['email:a2']))).toEqual({ emptied: ['email:a2'] })
  })

  it('AC-3.3 main decides the mail edit again from the stored accounts and no mail section travels in the patch', () => {
    const now = mail()
    const change = { changes: [{ setting: 'mailAccounts.a1.imapHost', value: 'imap.other.com' }, { setting: 'mailAccounts.a1.label', value: ' Office ' }, { setting: 'mailDefaultId', value: 'a2' }] }
    const decided = decideSettingsChange(now, change)
    expect(decided).toMatchObject({ ok: true, mail: { edits: [{ id: 'a1', fields: { imapHost: 'imap.other.com', label: 'Office' } }], defaultId: 'a2' } })
    if (decided.ok) for (const key of ['mailAccounts', 'mailDefaultId', 'mailSecrets']) expect(decided.patch, key).not.toHaveProperty(key)
    // the host the card showed was already stored meanwhile; another one changed while the card waited
    const meanwhile = { ...now, mailAccounts: now.mailAccounts.map((a) => (a.id === 'a1' ? { ...a, imapHost: 'imap.other.com', smtpHost: 'smtp.moved.com' } : a)) }
    expect(decideSettingsChange(meanwhile, { changes: [{ setting: 'mailAccounts.a1.imapHost', value: 'imap.other.com' }] })).toMatchObject({ ok: true, owed: [] })
    expect(decideSettingsChange(meanwhile, { changes: [{ setting: 'mailAccounts.a1.smtpHost', value: 'smtp.example.com' }] })).toMatchObject({ ok: true, owed: [{ kind: 'mailConnection' }] })
    // an account that is gone now makes the change invalid
    expect(decideSettingsChange({ ...now, mailAccounts: [] }, edit('mailAccounts.a1.label', 'x'))).toEqual({ ok: false, reason: 'invalid' })
  })
})

describe('the Home Assistant token', () => {
  it('AC-4.3 the decision names the token slot and the reply is fixed words', () => {
    const now = base()
    const decided = decideSettingsChange(now, { changes: [{ setting: 'home.externalUrl', value: 'http://ha:8123' }, { setting: 'secret.homeToken' }] })
    expect(decided).toMatchObject({ ok: true, homeToken: true, secrets: [], owed: [{ kind: 'homeAddress' }] })
    expect(decideSettingsChange(now, { changes: [{ setting: 'secret.openai' }] })).toMatchObject({ ok: true, homeToken: false, secrets: ['openai'] })
    expect(decideSettingsChange(now, { changes: [{ setting: 'secret.homeToken', value: 'x' }] })).toEqual({ ok: false, reason: 'invalid' })
    expect(settingsReply([])).toBe('applied')
    expect(settingsReply(['openai', 'homeToken'])).toBe('applied:openai,homeToken')
    expect(settingsReply([], 'connected')).toBe('applied;home:connected')
    expect(settingsReply(['openai'], 'failed')).toBe('applied:openai;home:failed')
    for (const [empty, home] of [[[], undefined], [['a', 'b'], undefined], [[], 'connected'], [['homeToken'], 'failed']] as const) expect(parseSettingsReply(settingsReply([...empty], home))).toEqual({ emptied: [...empty], ...(home ? { home } : {}) })
    // anything else main might say is not a reply the model reads
    expect(parseSettingsReply('applied;home:Cannot reach http://x with token abc')).toBeUndefined()
    expect(parseSettingsReply('boom')).toBeUndefined()
  })
})

describe('decideSettingsChange', () => {
  it('AC-3.3 main decides again from the settings of that moment', () => {
    const now = base()
    const ordinary = { changes: [{ setting: 'voice.enabled', value: true }] }
    expect(decideSettingsChange(now, ordinary)).toEqual({ ok: true, patch: { voice: { ...now.voice, enabled: true } }, owed: [], secrets: [], homeToken: false })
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
    expect(decideSettingsChange(now, { changes: [{ setting: 'secret.openai' }, { setting: 'secret.telegram' }] })).toEqual({ ok: true, patch: {}, owed: [], secrets: ['openai', 'telegram'], homeToken: false })
    expect(decideSettingsChange(now, { changes: [{ setting: 'secret.openai', value: 'x' }] })).toEqual({ ok: false, reason: 'invalid' })
    expect(decideSettingsChange(now, { changes: [{ setting: 'voice.enabled', value: true }] })).toMatchObject({ secrets: [] })
  })
})

describe('browser settings (spec 036)', () => {
  const now = (browser: Partial<Settings['browser']> = {}): Settings => ({ ...defaultSettings(), browser: { ...defaultSettings().browser, blocked: ['a.example'], ...browser } })
  const reasons = (before: Settings, after: Settings) => sensitiveReasons(before, after)

  it('AC-7.4 adding a blocked site and switching the browser off are ordinary; removing a block, adding to Always allowed and switching on are sensitive', () => {
    const before = now()
    expect(reasons(before, now({ blocked: ['a.example', 'b.example'] }))).toEqual([])
    expect(reasons(before, now({ enabled: false }))).toEqual([])
    expect(reasons(before, now({ blocked: [] }))).toEqual(['browserUnblock'])
    expect(reasons(before, now({ allowed: ['x.example'] }))).toEqual(['browserAllow'])
    expect(reasons(now({ enabled: false }), now({ enabled: true }))).toEqual(['browserOn'])
    // adding to the always-allowed list while removing a block names both
    expect(reasons(before, now({ blocked: [], allowed: ['x.example'] }))).toEqual(['browserUnblock', 'browserAllow'])
    expect(reasons(before, before)).toEqual([])
  })

  it('AC-7.4 the card names the host that would be freed, and the native dialog owes it for an agent change only', () => {
    const before = now()
    expect(confirmationsOwed(before, now({ blocked: [] }), 'agent')).toEqual([{ kind: 'browserUnblock', names: ['a.example'] }])
    expect(confirmationsOwed(before, now({ allowed: ['x.example'] }), 'agent')).toEqual([{ kind: 'browserAllow', names: ['x.example'] }])
    expect(confirmationsOwed(now({ enabled: false }), now({ enabled: true }), 'agent')).toEqual([{ kind: 'browserOn', names: [] }])
    expect(confirmationsOwed(before, now({ blocked: [] }), 'window')).toEqual([])
  })

  it('AC-7.4 a settings change through the registry reaches the three browser settings and a bad value is refused', () => {
    const current = now()
    expect(decideSettingsChange(current, { changes: [{ setting: 'browser.blocked', value: ['a.example', 'c.example'] }] })).toMatchObject({ ok: true, owed: [] })
    expect(decideSettingsChange(current, { changes: [{ setting: 'browser.blocked', value: [] }] })).toMatchObject({ ok: true, owed: [{ kind: 'browserUnblock' }] })
    expect(decideSettingsChange(current, { changes: [{ setting: 'browser.enabled', value: 'yes' }] })).toEqual({ ok: false, reason: 'invalid' })
    for (const id of ['browser.enabled', 'browser.blocked', 'browser.allowed']) expect(SETTINGS_REGISTRY.some((def) => def.id === id), id).toBe(true)
  })
})

describe('browser actions settings (spec 037)', () => {
  const now = (browser: Partial<Settings['browser']> = {}): Settings => ({ ...defaultSettings(), browser: { ...defaultSettings().browser, ...browser } })

  it('AC-6.6 switching actions on, Keep logins on and adding an alwaysAllow entry are sensitive; switching them off, forgetting a site and removing an entry are ordinary', () => {
    const entry = { host: 'shop.example', kind: 'submit' as const }
    expect(sensitiveReasons(now(), now({ actions: true }))).toEqual(['browserActions'])
    expect(sensitiveReasons(now(), now({ keepLogins: true }))).toEqual(['browserKeepLogins'])
    expect(sensitiveReasons(now(), now({ alwaysAllow: [entry] }))).toEqual(['browserSiteAllow'])
    expect(confirmationsOwed(now(), now({ alwaysAllow: [entry] }), 'agent')).toEqual([{ kind: 'browserSiteAllow', names: ['shop.example (submit)'] }])
    expect(sensitiveReasons(now({ actions: true }), now())).toEqual([])
    expect(sensitiveReasons(now({ keepLogins: true }), now())).toEqual([])
    expect(sensitiveReasons(now({ alwaysAllow: [entry] }), now())).toEqual([])
    expect(sensitiveReasons(now({ saved: [{ host: 'news.example' }] }), now())).toEqual([])
    expect(sensitiveReasons(now({ alwaysAllow: [entry] }), now({ alwaysAllow: [entry] }))).toEqual([])
  })

  it('AC-6.6 a settings change through the registry reaches the three switches and the list, and a bad value is refused', () => {
    const current = now()
    expect(decideSettingsChange(current, { changes: [{ setting: 'browser.actions', value: true }] })).toMatchObject({ ok: true, owed: [{ kind: 'browserActions' }] })
    expect(decideSettingsChange(current, { changes: [{ setting: 'browser.keepLogins', value: true }] })).toMatchObject({ ok: true, owed: [{ kind: 'browserKeepLogins' }] })
    expect(decideSettingsChange(current, { changes: [{ setting: 'browser.alwaysAllow', value: [{ host: 'shop.example', kind: 'submit' }] }] })).toMatchObject({ ok: true, owed: [{ kind: 'browserSiteAllow' }] })
    expect(decideSettingsChange(current, { changes: [{ setting: 'browser.actions', value: 'yes' }] })).toEqual({ ok: false, reason: 'invalid' })
    expect(decideSettingsChange(current, { changes: [{ setting: 'browser.alwaysAllow', value: [{ host: 'x', kind: 'delete' }] }] })).toEqual({ ok: false, reason: 'invalid' })
  })
})
