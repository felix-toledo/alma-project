import * as z from 'zod/v4'
import { unmaskMcp } from './mcp-secrets'
import type { McpServerConfig, Settings } from './types'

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

export type ConfirmationOwed = { kind: 'mcpStdio'; names: string[] } | { kind: 'mcpRemote'; names: string[] }

/**
 * The native confirmations a change owes. A change from the window owes today's program dialog only (spec 052 AC-3.4);
 * a change an agent proposes also owes one for each remote address it would add or change (AC-3.2).
 */
export function confirmationsOwed(before: Pick<Settings, 'mcpServers'>, after: Pick<Settings, 'mcpServers'>, origin: 'agent' | 'window'): ConfirmationOwed[] {
  const stdio = newCommands(before.mcpServers, after.mcpServers)
  const remote = origin === 'agent' ? newRemotes(before.mcpServers, after.mcpServers) : []
  return [...(stdio.length ? [{ kind: 'mcpStdio' as const, names: stdio }] : []), ...(remote.length ? [{ kind: 'mcpRemote' as const, names: remote }] : [])]
}

/** What an agent may never change through a settings request: remote access widens who can reach Alma (spec 026 BR-11). */
export function agentMayTouch(patch: Partial<Settings>): { ok: true } | { ok: false; setting: string } {
  return 'remote' in patch ? { ok: false, setting: 'remote' } : { ok: true }
}

const ServerName = z.string().min(1).refine((name) => name !== '__proto__' && name !== 'constructor' && name !== 'prototype')
const Tools = z.array(z.string()).optional()
const McpEntry = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('stdio'), command: z.string(), args: z.array(z.string()).optional(), env: z.record(z.string(), z.string()).optional(), cwd: z.string().optional(), enabled: z.boolean(), tools: Tools }),
  z.strictObject({ type: z.literal('http'), url: z.string(), headers: z.record(z.string(), z.string()).optional(), clientId: z.string().optional(), clientSecret: z.string().optional(), enabled: z.boolean(), tools: Tools })
])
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
