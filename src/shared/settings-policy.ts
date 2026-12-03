import * as z from 'zod/v4'
import { chatMayChange, MAIL_FIELDS } from './mail/accounts'
import { unmaskMcp } from './mcp-secrets'
import { applyChanges, changeIssues, mailEditsOf, secretSlotsOf, SettingsChangeInput } from './settings-change'
import { HOME_TOKEN_SLOT, maskAddress, McpEntry, ServerName } from './settings-registry'
import type { AgentProfile, McpServerConfig, Settings } from './types'

type Servers = Record<string, McpServerConfig>

/** What a stdio server would launch, or '' if it wouldn't launch at all (http, or switched off). */
function launches(config: McpServerConfig | undefined): string {
  return config?.type === 'stdio' && config.enabled ? JSON.stringify([config.command, config.args ?? [], config.cwd ?? '', config.env ?? {}]) : ''
}

/**
 * Programs a settings change would make Alma start that it wasn't starting: a new stdio server, a changed command,
 * arguments, folder or environment, or one switched on. Changing these is code execution, so main asks the person
 * itself (a native dialog the page can't click) before applying it.
 */
export function newCommands(before: Servers, after: Servers): string[] {
  return Object.entries(after)
    .filter(([name, config]) => launches(config) && launches(config) !== launches(before[name]))
    .map(([name, config]) => (config.type === 'stdio' ? `${name}: ${[config.command, ...(config.args ?? [])].join(' ')}` : name))
}

/** What a remote server would send data to: its address and the names of its headers (values never decide: they are secrets). */
function reaches(config: McpServerConfig | undefined): string {
  return config?.type === 'http' && config.enabled ? JSON.stringify([config.url, Object.keys(config.headers ?? {}).sort()]) : ''
}

/** Remote servers a change would newly connect Alma to, by name (spec 052 AC-3.2). */
function newRemotes(before: Servers, after: Servers): string[] {
  return Object.entries(after)
    .filter(([name, config]) => reaches(config) && reaches(config) !== reaches(before[name]))
    .map(([name]) => name)
}

export type SensitiveReason = 'stdio' | 'mcpRemote' | 'alwaysAllowMode' | 'alwaysAllowTools' | 'autoApprove' | 'runCommand' | 'allowMcp' | 'autoReview' | 'leaveReadOnly' | 'providerAddress' | 'homeAddress' | 'homeEngine' | 'mailConnection' | 'browserUnblock' | 'browserAllow' | 'browserOn' | 'browserActions' | 'browserKeepLogins' | 'browserSiteAllow'
type Detailed = { reason: SensitiveReason; names: string[] }

const added = (before: readonly string[] = [], after: readonly string[] = []): string[] => after.filter((item) => !before.includes(item))

/**
 * Every change that gives agents more power, with what it names (spec 041 AC-3.1, AC-3.2, BR-8). A pure function of the
 * stored settings and the proposed ones, so it is the same in the coordinator (to force the card) and in main (to force
 * the native dialog); nothing the model says decides it.
 */
function sensitiveDetails(before: Pick<Settings, 'mcpServers'> & Partial<Settings>, after: Pick<Settings, 'mcpServers'> & Partial<Settings>): Detailed[] {
  const out: Detailed[] = []
  const stdio = newCommands(before.mcpServers, after.mcpServers)
  if (stdio.length) out.push({ reason: 'stdio', names: stdio })
  const remote = newRemotes(before.mcpServers, after.mcpServers)
  if (remote.length) out.push({ reason: 'mcpRemote', names: remote })
  if (after.approvalMode === 'always-allow' && before.approvalMode !== 'always-allow') out.push({ reason: 'alwaysAllowMode', names: [] })
  const tools = added(before.alwaysAllowTools, after.alwaysAllowTools)
  if (tools.length) out.push({ reason: 'alwaysAllowTools', names: tools })
  const known = new Map((before.agents ?? []).map((agent) => [agent.id, agent]))
  const perAgent = (pick: (agent: AgentProfile, old: AgentProfile | undefined) => string[]): string[] => (after.agents ?? []).flatMap((agent) => pick(agent, known.get(agent.id)))
  const auto = perAgent((agent, old) => added(old?.autoApproveTools, agent.autoApproveTools).map((tool) => `${agent.name}: ${tool}`))
  if (auto.length) out.push({ reason: 'autoApprove', names: auto })
  const run = perAgent((agent, old) => (agent.tools.includes('run_command') && !old?.tools.includes('run_command') ? [agent.name] : []))
  if (run.length) out.push({ reason: 'runCommand', names: run })
  const mcp = perAgent((agent, old) => (agent.allowMcp && !old?.allowMcp ? [agent.name] : []))
  if (mcp.length) out.push({ reason: 'allowMcp', names: mcp })
  if (before.autoReview && after.autoReview && JSON.stringify(before.autoReview) !== JSON.stringify(after.autoReview)) out.push({ reason: 'autoReview', names: [] })
  if (before.approvalMode === 'blocked' && after.approvalMode && after.approvalMode !== 'blocked') out.push({ reason: 'leaveReadOnly', names: [] })
  // Where a stored secret goes, or which engine holds it (spec 041 AC-3.6): the line shows both values with any credentials inside an address masked.
  const moved = (old: string, next: string): string => `${maskAddress(old)} -> ${maskAddress(next)}`
  const xai = [before.providers?.xai.baseUrl, after.providers?.xai.baseUrl]
  if (xai[0] !== undefined && xai[1] !== undefined && xai[0] !== xai[1]) out.push({ reason: 'providerAddress', names: [`xAI: ${moved(xai[0], xai[1])}`] })
  if (before.home && after.home) {
    if (before.home.externalUrl !== after.home.externalUrl) out.push({ reason: 'homeAddress', names: [moved(before.home.externalUrl, after.home.externalUrl)] })
    const engine = [
      ...(before.home.mode !== after.home.mode ? [`mode: ${before.home.mode} -> ${after.home.mode}`] : []),
      ...(before.home.mirrored !== after.home.mirrored ? [`mirrored: ${before.home.mirrored} -> ${after.home.mirrored}`] : [])
    ]
    if (engine.length) out.push({ reason: 'homeEngine', names: engine })
  }
  // A mail account's address, servers and ports decide where its saved password is sent (spec 041 AC-3.7); the label and the default do not. Which fields count is `chatMayChange`'s answer.
  const accounts = new Map((before.mailAccounts ?? []).map((account) => [account.id, account]))
  const connection = (after.mailAccounts ?? []).flatMap((account) => {
    const old = accounts.get(account.id)
    if (!old) return []
    return MAIL_FIELDS.filter((field) => {
      const may = chatMayChange({ kind: 'field', id: account.id, field })
      return may.ok && may.sensitive && account[field] !== old[field]
    }).map((field) => `${account.label}: ${field}: ${old[field]} -> ${account[field]}`)
  })
  if (connection.length) out.push({ reason: 'mailConnection', names: connection })
  // Spec 036 AC-7.4: a change that lets Alma open more of the web is sensitive; one that closes it is ordinary.
  if (before.browser && after.browser) {
    const freed = (before.browser.blocked ?? []).filter((host) => !(after.browser?.blocked ?? []).includes(host))
    if (freed.length) out.push({ reason: 'browserUnblock', names: freed })
    const allowed = added(before.browser.allowed, after.browser.allowed)
    if (allowed.length) out.push({ reason: 'browserAllow', names: allowed })
    if (!before.browser.enabled && after.browser.enabled) out.push({ reason: 'browserOn', names: [] })
    // Spec 037 AC-6.6: letting Alma click and type, keeping logins and a standing «Always allow» widen what she may do; the opposite is ordinary.
    if (!before.browser.actions && after.browser.actions) out.push({ reason: 'browserActions', names: [] })
    if (!before.browser.keepLogins && after.browser.keepLogins) out.push({ reason: 'browserKeepLogins', names: [] })
    const sites = (after.browser.alwaysAllow ?? []).filter((entry) => !(before.browser?.alwaysAllow ?? []).some((old) => old.host === entry.host && old.kind === entry.kind))
    if (sites.length) out.push({ reason: 'browserSiteAllow', names: sites.map((entry) => `${entry.host} (${entry.kind})`) })
  }
  return out
}

/** Empty = an ordinary change; the one decision "Always allow" may cover (spec 041 BR-5, BR-8). */
export function sensitiveReasons(before: Settings, after: Settings): SensitiveReason[] {
  return sensitiveDetails(before, after).map((detail) => detail.reason)
}

export type ConfirmationOwed = { kind: Exclude<SensitiveReason, 'stdio'> | 'mcpStdio'; names: string[] }

/**
 * The native confirmations a change owes. A change from the window owes today's two (a new program, `always-allow`; spec
 * 052 AC-3.4, 041 BR-10); a change an agent proposes also owes one for each remote address it would add or change
 * (052 AC-3.2) and for each other change that widens what agents may do (041 AC-3.2).
 */
export function confirmationsOwed(before: Pick<Settings, 'mcpServers'> & Partial<Settings>, after: Pick<Settings, 'mcpServers'> & Partial<Settings>, origin: 'agent' | 'window'): ConfirmationOwed[] {
  const window: SensitiveReason[] = ['stdio', 'alwaysAllowMode']
  return sensitiveDetails(before, after)
    .filter((detail) => origin === 'agent' || window.includes(detail.reason))
    .map(({ reason, names }) => ({ kind: reason === 'stdio' ? ('mcpStdio' as const) : reason, names }))
}

/** What an agent may never change through a settings request: remote access widens who can reach Alma (spec 026 BR-11). */
export function agentMayTouch(patch: Partial<Settings>): { ok: true } | { ok: false; setting: string } {
  return 'remote' in patch ? { ok: false, setting: 'remote' } : { ok: true }
}

/** The only change an agent request may carry for now: servers to add or replace (spec 052). 041 widens it. */
const AgentPatch = z.strictObject({ mcpServers: z.record(ServerName, McpEntry) })

export type AgentDecision = { ok: true; patch: { mcpServers: Servers }; owed: ConfirmationOwed[] } | { ok: false; reason: 'invalid' }

/**
 * Main's decision about a change an agent proposed, taken from the settings of that moment and never from what the
 * agent saw (spec 052 AC-3.3, BR-1): the patch is validated again, merged over the current servers (it can add or
 * replace a name, never remove another) and the confirmations owed are computed from the real values.
 */
export function decideAgentChange(current: Pick<Settings, 'mcpServers'>, patch: unknown): AgentDecision {
  const parsed = AgentPatch.safeParse(patch)
  if (!parsed.success || !agentMayTouch(parsed.data as Partial<Settings>).ok) return { ok: false, reason: 'invalid' }
  try {
    const after = { mcpServers: { ...current.mcpServers, ...unmaskMcp(parsed.data.mcpServers as Servers, current.mcpServers) } }
    return { ok: true, patch: { mcpServers: { ...current.mcpServers, ...parsed.data.mcpServers } as Servers }, owed: confirmationsOwed(current, after, 'agent') }
  } catch {
    return { ok: false, reason: 'invalid' }
  }
}

export type SettingsDecision = { ok: true; patch: Partial<Settings>; /** The mail edits by account id, applied through the store functions the Mail tab calls so its own rules run again. */ mail?: ReturnType<typeof mailEditsOf>; /** The new xAI base URL: main applies it through the public-shaped providers patch, so no key travels here. */ providerAddress?: { xai: string }; owed: ConfirmationOwed[]; /** The secret slots the person typed on the card: main takes the values from the stage. */ secrets: string[]; /** A token slot for the Home Assistant was listed: its name only, the value is in the stage. */ homeToken: boolean } | { ok: false; reason: 'invalid' }

/**
 * Main's decision about an `update_settings` call the person allowed on a card (spec 041 AC-3.3, BR-1): validated again
 * against the settings of this moment, never against what the card showed, with the confirmations owed computed from the
 * real before and after. Interface preferences are not settings: they never come this way.
 */
export function decideSettingsChange(current: Settings, input: unknown): SettingsDecision {
  const parsed = SettingsChangeInput.safeParse(input)
  if (!parsed.success || changeIssues(current, parsed.data).length || parsed.data.changes.some((change) => change.setting.startsWith('ui.'))) return { ok: false, reason: 'invalid' }
  const applied = applyChanges(current, parsed.data)
  const slots = secretSlotsOf(parsed.data)
  // `providers` holds the keys: only the address leaves the decision, never the section.
  const { providers, mailAccounts: _accounts, mailDefaultId: _default, ...patch } = applied
  const providerAddress = providers && providers.xai.baseUrl !== current.providers.xai.baseUrl ? { xai: providers.xai.baseUrl } : undefined
  const mail = mailEditsOf(current, parsed.data)
  return { ok: true, patch, ...(providerAddress ? { providerAddress } : {}), ...(mail.edits.length || mail.defaultId ? { mail } : {}), owed: confirmationsOwed(current, { ...current, ...applied }, 'agent'), secrets: slots.filter((slot) => slot !== HOME_TOKEN_SLOT), homeToken: slots.includes(HOME_TOKEN_SLOT) }
}

/** The words main answers the tool with when it applied a change; the vocabulary lives here so the shell that sends it and the tool that reads it cannot drift (spec 041 AC-4.3). */
export const settingsReply = (emptySlots: string[], home?: 'connected' | 'failed'): string => `applied${emptySlots.length ? `:${emptySlots.join(',')}` : ''}${home ? `;home:${home}` : ''}`

/** Reads a reply back; anything that is not exactly those words is not a reply the model is told about. */
export function parseSettingsReply(message: string): { emptied: string[]; home?: 'connected' | 'failed' } | undefined {
  const match = /^applied(?::([\w:.,-]+))?(?:;home:(connected|failed))?$/.exec(message)
  if (!match) return undefined
  return { emptied: match[1] ? match[1].split(',') : [], ...(match[2] ? { home: match[2] as 'connected' | 'failed' } : {}) }
}
