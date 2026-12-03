import * as z from 'zod/v4'
import { pinnedNpx } from './mcp-connect'
import { chatMayChange, MAIL_FIELDS, mailPort, normalizeLabel, validateLabel, type MailAccount, type MailAccountInput, type MailField } from './mail/accounts'
import type { MessageKey } from './i18n/messages'
import { maskMcp, unmaskMcp } from './mcp-secrets'
import { ADDRESS_IDS, AGENT_FIELDS, HOME_TOKEN_SLOT, maskAddress, McpEntry, SECRET_SLOTS, SECTION_STATUS, ServerName, settingDef, type AgentField, type SettingDef, type UiPrefsPatch } from './settings-registry'
import type { AgentProfile, McpServerConfig, Settings } from './types'

/** What the model proposes: a closed list of setting ids with a new value, or `remove` for an agent or an MCP server. A secret carries no value. */
export const SettingsChangeInput = z.strictObject({
  changes: z.array(z.strictObject({ setting: z.string().min(1).max(300), value: z.unknown().optional(), remove: z.literal(true).optional() })).min(1).max(40),
  reason: z.string().max(500).optional()
})
export type SettingsChangeInput = z.infer<typeof SettingsChangeInput>
type Change = SettingsChangeInput['changes'][number]

export type ChangeIssue = { code: 'unknown' | 'excluded' | 'type' | 'bounds' | 'addServer' | 'npx' | 'lastAgent' | 'defaultAgent' | 'secretValue' | 'addAccount' | 'removeAccount'; setting: string }

type Target =
  | { kind: 'value'; def: SettingDef }
  | { kind: 'mcp'; name: string }
  | { kind: 'agentField'; agent: AgentProfile; field: AgentField }
  | { kind: 'agent'; agent: AgentProfile }
  | { kind: 'secret'; slot: string; /** The mail account the slot belongs to, for the card. */ label?: string }
  | { kind: 'mailField'; account: MailAccount; field: MailField }
  | { kind: 'mailAccount'; account: MailAccount }
  | { kind: 'mailDefault' }

/** The first segment names the section; a section the owner closed (Q2, Q3) is `excluded`, whatever follows. */
function resolve(settings: Settings, id: string): Target | ChangeIssue['code'] {
  const top = id.split('.')[0]
  if (Object.hasOwn(SECTION_STATUS, top) && SECTION_STATUS[top as keyof Settings] === 'excluded') return 'excluded'
  if (top === 'secret') {
    const slot = id.slice('secret.'.length)
    // A mail password is addressed by its account id, the target the Mail tab's own channel audits (049 AC-7.4).
    if (id.startsWith('secret.email:')) {
      const account = settings.mailAccounts.find((candidate) => `email:${candidate.id}` === slot)
      return account ? { kind: 'secret', slot, label: account.label } : 'unknown'
    }
    return id.startsWith('secret.') && ((SECRET_SLOTS as readonly string[]).includes(slot) || slot === HOME_TOKEN_SLOT) ? { kind: 'secret', slot } : 'unknown'
  }
  if (top === 'mailDefaultId') return id === 'mailDefaultId' ? { kind: 'mailDefault' } : 'unknown'
  if (top === 'mailAccounts') {
    const rest = id.slice('mailAccounts.'.length)
    if (!id.startsWith('mailAccounts.') || !rest) return 'unknown'
    // Account ids are matched whole, like agents'.
    const whole = settings.mailAccounts.find((account) => account.id === rest)
    if (whole) return { kind: 'mailAccount', account: whole }
    const owner = settings.mailAccounts.find((account) => rest.startsWith(`${account.id}.`))
    const field = (owner ? rest.slice(owner.id.length + 1) : rest.slice(rest.lastIndexOf('.') + 1)) as MailField
    if (!(MAIL_FIELDS as readonly string[]).includes(field)) return 'unknown'
    // A field of an account that does not exist would create it: adding is done in Settings (049 Q11).
    return owner ? { kind: 'mailField', account: owner, field } : rest.includes('.') ? 'addAccount' : 'unknown'
  }
  if (top === 'mcpServers') return id.length > 'mcpServers.'.length && id.startsWith('mcpServers.') ? { kind: 'mcp', name: id.slice('mcpServers.'.length) } : 'unknown'
  if (top === 'agents') {
    // Agent ids are matched whole, so one that holds a dot still resolves.
    const rest = id.slice('agents.'.length)
    const whole = settings.agents.find((agent) => agent.id === rest)
    const owner = whole ?? settings.agents.find((agent) => rest.startsWith(`${agent.id}.`))
    if (!owner) return 'unknown'
    // An agent that works in a company belongs to the company (Q2).
    if (owner.companyId) return 'excluded'
    if (whole) return { kind: 'agent', agent: whole }
    const field = rest.slice(owner.id.length + 1)
    return Object.hasOwn(AGENT_FIELDS, field) ? { kind: 'agentField', agent: owner, field: field as AgentField } : 'unknown'
  }
  const def = settingDef(id)
  return def ? { kind: 'value', def } : 'unknown'
}

export const getPath = (root: unknown, path: string[]): unknown => path.reduce<unknown>((node, key) => (node as Record<string, unknown> | undefined)?.[key], root)

/** Rebuilds the nodes along `path` so the rest of the section keeps its value (AC-2.4). */
function withPath<T>(node: T, path: string[], value: unknown): T {
  if (!path.length) return value as T
  const [head, ...rest] = path
  const record = node as Record<string, unknown>
  return { ...record, [head]: withPath(record[head], rest, value) } as T
}

const issueCode = (error: z.ZodError): 'type' | 'bounds' => (error.issues.some((issue) => issue.code === 'invalid_type') ? 'type' : 'bounds')

/** The program an entry would start, to tell a launch that changed from one that did not. */
const launchOf = (config: McpServerConfig | undefined): string => (config?.type === 'stdio' ? JSON.stringify([config.command, config.args ?? []]) : '')

function check(settings: Settings, change: Change, target: Target): ChangeIssue['code'] | undefined {
  const hasValue = Object.hasOwn(change, 'value')
  if (target.kind === 'mcp') {
    const stored = settings.mcpServers[target.name]
    if (!ServerName.safeParse(target.name).success) return 'unknown'
    if (change.remove) return stored ? (hasValue ? 'type' : undefined) : 'unknown'
    const parsed = McpEntry.safeParse(change.value)
    if (!parsed.success) return issueCode(parsed.error)
    if (!stored) return 'addServer'
    try {
      unmaskMcp({ [target.name]: parsed.data as McpServerConfig }, settings.mcpServers)
    } catch {
      return 'bounds'
    }
    const entry = parsed.data
    if (entry.type === 'stdio' && launchOf(entry as McpServerConfig) !== launchOf(stored) && /^npx(\.cmd)?$/i.test(entry.command.trim()) && !pinnedNpx(entry.command.trim(), entry.args ?? []).ok) return 'npx'
    return undefined
  }
  // The rule of what the chat may do to an account lives in `shared/mail` (049 AC-7.7): removing is not on its list.
  if (target.kind === 'mailAccount') return change.remove ? (chatMayChange({ kind: 'remove', setting: change.setting }).ok ? undefined : 'removeAccount') : 'type'
  if (target.kind === 'mailDefault') {
    if (change.remove || typeof change.value !== 'string') return 'type'
    return settings.mailAccounts.some((account) => account.id === change.value) ? undefined : 'bounds'
  }
  if (target.kind === 'mailField') {
    if (change.remove || !hasValue) return 'type'
    if (!chatMayChange({ kind: 'field', id: target.account.id, field: target.field }).ok) return 'excluded'
    if (typeof change.value !== 'string' && target.field !== 'imapPort' && target.field !== 'smtpPort') return 'type'
    if (target.field === 'label') return validateLabel(change.value as string, settings.mailAccounts, target.account.id).ok ? undefined : 'bounds'
    if (target.field === 'imapPort' || target.field === 'smtpPort') {
      const parsedPort = mailPort.safeParse(change.value)
      return parsedPort.success ? undefined : issueCode(parsedPort.error)
    }
    return (change.value as string).length > 300 ? 'bounds' : undefined
  }
  // The value is typed on the card and goes from the window to main; a value here is a key the model got from the chat.
  if (target.kind === 'secret') return hasValue ? 'secretValue' : change.remove ? 'type' : undefined
  if (target.kind === 'agent') {
    if (hasValue || !change.remove) return 'type'
    if (target.agent.id === settings.defaultAgentId) return 'defaultAgent'
    // The dialog keeps at least one agent (006 AC-5.5).
    return settings.agents.length <= 1 ? 'lastAgent' : undefined
  }
  if (change.remove || !hasValue) return 'type'
  if (target.kind === 'agentField') {
    const parsedField = AGENT_FIELDS[target.field].safeParse(change.value)
    return parsedField.success ? undefined : issueCode(parsedField.error)
  }
  const parsed = target.def.schema.safeParse(change.value)
  if (!parsed.success) return issueCode(parsed.error)
  if (target.def.agentRef && change.value !== '' && !settings.agents.some((agent) => agent.id === change.value)) return 'bounds'
  if (target.def.agentRef === 'required' && change.value === '') return 'bounds'
  return undefined
}

/** Every problem with a change, all or nothing (AC-2.5, AC-2.13, AC-3.4, AC-3.5): a non-empty list applies none of it. */
export function changeIssues(settings: Settings, input: SettingsChangeInput): ChangeIssue[] {
  const seen = new Set<string>()
  const issues = input.changes.flatMap((change): ChangeIssue[] => {
    const duplicate = seen.has(change.setting)
    seen.add(change.setting)
    const target = resolve(settings, change.setting)
    const code = typeof target === 'string' ? target : duplicate ? 'type' : check(settings, change, target)
    return code ? [{ code, setting: change.setting }] : []
  })
  if (issues.length) return issues
  // Each label was checked against the stored ones: two renames to the same new label would still collide.
  const labels = (applyChanges(settings, input).mailAccounts ?? []).map((account) => normalizeLabel(account.label))
  const last = [...input.changes].reverse().find((change) => /^mailAccounts\..+\.label$/.test(change.setting))
  return last && new Set(labels).size < labels.length ? [{ code: 'bounds', setting: last.setting }] : []
}

/** The whole top-level values to save, after `changeIssues` found nothing (AC-2.4). */
export function applyChanges(settings: Settings, input: SettingsChangeInput): Partial<Settings> {
  const out: Record<string, unknown> = {}
  const patch = out as Partial<Settings>
  for (const change of input.changes) {
    const target = resolve(settings, change.setting)
    if (typeof target === 'string' || target.kind === 'secret' || target.kind === 'mailAccount') continue
    if (target.kind === 'agent' || target.kind === 'agentField') {
      const agents = patch.agents ?? settings.agents
      patch.agents = target.kind === 'agent' ? agents.filter((agent) => agent.id !== target.agent.id) : agents.map((agent) => (agent.id === target.agent.id ? { ...agent, [target.field]: change.value } : agent))
      continue
    }
    if (target.kind === 'mailField') {
      const value = target.field === 'label' ? String(change.value).trim() : change.value
      patch.mailAccounts = (patch.mailAccounts ?? settings.mailAccounts).map((account) => (account.id === target.account.id ? { ...account, [target.field]: value } : account))
      continue
    }
    if (target.kind === 'mailDefault') {
      patch.mailDefaultId = change.value as string
      continue
    }
    if (target.kind === 'mcp') {
      const servers = { ...(patch.mcpServers ?? settings.mcpServers) }
      if (change.remove) delete servers[target.name]
      else servers[target.name] = unmaskMcp({ [target.name]: change.value as McpServerConfig }, settings.mcpServers)[target.name]
      patch.mcpServers = servers
      continue
    }
    const [top, ...path] = target.def.id.split('.')
    if (target.def.kind === 'ui') continue
    out[top] = withPath(out[top] ?? (settings as unknown as Record<string, unknown>)[top], path, change.value)
  }
  return patch
}


/** What the card shows for one value: a switch, or text (lists joined, long text cut). */
export type ChangeValue = string | boolean
export interface ChangeView {
  setting: string
  labelKey: MessageKey
  /** The agent or server the change is about. */
  subject?: string
  before?: ChangeValue
  after?: ChangeValue
  removed?: true
  secret: boolean
  long?: boolean
}

const CARD_TEXT_MAX = 300
const clip = (text: string): { text: string; long?: true } => (text.length > CARD_TEXT_MAX ? { text: `${text.slice(0, CARD_TEXT_MAX)}…`, long: true } : { text })

/** An MCP entry by what it runs or where it goes, with the names of its secret slots, never their values. */
function serverLine(config: McpServerConfig): string {
  const slots = Object.keys((config.type === 'stdio' ? config.env : config.headers) ?? {})
  return `${config.type === 'stdio' ? [config.command, ...(config.args ?? [])].join(' ') : config.url}${slots.length ? ` [${slots.join(', ')}]` : ''}${config.enabled ? '' : ' (off)'}`
}

/** A text is cut for the card; a switch is not. */
function clipped(value: ChangeValue): { value: ChangeValue; long?: true } {
  if (typeof value !== 'string') return { value }
  const cut = clip(value)
  return { value: cut.text, ...(cut.long ? { long: true as const } : {}) }
}

function shown(value: unknown): ChangeValue {
  if (typeof value === 'boolean') return value
  if (Array.isArray(value)) return value.join(', ')
  return String(value ?? '')
}

/** The preview of a change that passed `changeIssues`: old and new by label (AC-2.1). Never a secret; a long text is cut and flagged. */
export function changeView(settings: Settings, input: SettingsChangeInput): ChangeView[] {
  return input.changes.flatMap((change): ChangeView[] => {
    const target = resolve(settings, change.setting)
    if (typeof target === 'string') return []
    if (target.kind === 'secret') return [{ setting: change.setting, labelKey: 'setting.secret', subject: target.label ?? target.slot, secret: true }]
    if (target.kind === 'mailAccount') return []
    if (target.kind === 'agent') return [{ setting: change.setting, labelKey: 'setting.agents.remove', subject: target.agent.name, removed: true, secret: false }]
    if (target.kind === 'agentField') {
      const before = clipped(shown(target.agent[target.field]))
      const after = clipped(shown(change.value))
      return [{ setting: change.setting, labelKey: `setting.agents.${target.field}`, subject: target.agent.name, before: before.value, after: after.value, secret: false, ...(before.long || after.long ? { long: true } : {}) }]
    }
    if (target.kind === 'mailField') {
      const before = clipped(shown(target.account[target.field]))
      const after = clipped(shown(change.value))
      return [{ setting: change.setting, labelKey: `setting.mailAccounts.${target.field}` as MessageKey, subject: target.account.label, before: before.value, after: after.value, secret: false }]
    }
    if (target.kind === 'mailDefault') {
      const nameOf = (id: unknown): string => settings.mailAccounts.find((account) => account.id === id)?.label ?? ''
      return [{ setting: change.setting, labelKey: 'setting.mailDefaultId', before: nameOf(settings.mailDefaultId), after: nameOf(change.value), secret: false }]
    }
    if (target.kind === 'mcp') {
      const stored = settings.mcpServers[target.name]
      const before = stored ? clip(serverLine(stored)).text : undefined
      if (change.remove) return [{ setting: change.setting, labelKey: 'setting.mcpServers.remove', subject: target.name, ...(before ? { before } : {}), removed: true, secret: false }]
      const after = clip(serverLine(unmaskMcp({ [target.name]: change.value as McpServerConfig }, settings.mcpServers)[target.name]))
      return [{ setting: change.setting, labelKey: 'setting.mcpServers', subject: target.name, ...(before ? { before } : {}), after: after.text, secret: false, ...(after.long ? { long: true } : {}) }]
    }
    const { def } = target
    const raw = shown(change.value)
    const text = typeof raw === 'string' ? clip(raw) : undefined
    if (def.kind === 'ui') return [{ setting: change.setting, labelKey: def.labelKey, after: def.id === 'ui.volume' ? `${raw}%` : raw, secret: false }]
    const address = ADDRESS_IDS.includes(def.id)
    const old = shown(getPath(settings, def.id.split('.')))
    const oldText = typeof old === 'string' ? clip(address ? maskAddress(old) : old) : undefined
    const newText = text && address ? clip(maskAddress(String(raw))) : text
    return [{ setting: change.setting, labelKey: def.labelKey, before: oldText?.text ?? old, after: newText?.text ?? raw, secret: false, ...(newText?.long || oldText?.long ? { long: true } : {}) }]
  })
}

/** The change that puts the old values back (AC-5.1). Interface preferences live in the window and a removed server cannot be added here, so neither has one. */
export function inverseOf(settings: Settings, input: SettingsChangeInput): SettingsChangeInput {
  const changes = input.changes.flatMap((change): SettingsChangeInput['changes'] => {
    const target = resolve(settings, change.setting)
    if (typeof target === 'string' || target.kind === 'agent' || target.kind === 'secret') return []
    if (target.kind === 'agentField') return [{ setting: change.setting, value: target.agent[target.field] ?? [] }]
    if (target.kind === 'mailField') return [{ setting: change.setting, value: target.account[target.field] }]
    if (target.kind === 'mailDefault') return [{ setting: change.setting, value: settings.mailDefaultId }]
    if (target.kind === 'mailAccount') return []
    if (target.kind === 'mcp') {
      const stored = settings.mcpServers[target.name]
      return stored && !change.remove ? [{ setting: change.setting, value: maskMcp({ [target.name]: stored })[target.name] }] : []
    }
    if (target.def.kind === 'ui') return []
    const old = getPath(settings, target.def.id.split('.'))
    // An address with a user name or password cannot be put back from here: that would pass the credentials through the model.
    if (typeof old === 'string' && ADDRESS_IDS.includes(target.def.id) && maskAddress(old) !== old) return []
    return [{ setting: change.setting, value: old }]
  })
  return { changes }
}

/** The interface preferences a change carries, for the window (AC-5.4). */
export function uiPatchOf(input: SettingsChangeInput): UiPrefsPatch {
  const patch: Record<string, unknown> = {}
  for (const change of input.changes) if (change.setting.startsWith('ui.')) patch[change.setting.slice(3)] = change.value
  return patch as UiPrefsPatch
}

/** The slots whose field the card must show (spec 041 AC-4.1): the names only. */
export const secretSlotsOf = (input: SettingsChangeInput): string[] => input.changes.filter((change) => change.setting.startsWith('secret.')).map((change) => change.setting.slice('secret.'.length))

/** The edits a change makes to the person's mail accounts, by account id, in the store's own shape (spec 041 AC-3.7, plan 3.8). */
export function mailEditsOf(settings: Settings, input: SettingsChangeInput): { edits: { id: string; fields: Partial<MailAccountInput> }[]; defaultId?: string } {
  const edits = new Map<string, Partial<MailAccountInput>>()
  let defaultId: string | undefined
  for (const change of input.changes) {
    const target = resolve(settings, change.setting)
    if (typeof target === 'string') continue
    if (target.kind === 'mailDefault') defaultId = change.value as string
    if (target.kind !== 'mailField') continue
    edits.set(target.account.id, { ...edits.get(target.account.id), [target.field]: target.field === 'label' ? String(change.value).trim() : change.value })
  }
  return { edits: [...edits].map(([id, fields]) => ({ id, fields })), ...(defaultId === undefined ? {} : { defaultId }) }
}
