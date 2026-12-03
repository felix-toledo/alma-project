import * as z from 'zod/v4'
import { MCP_MASK } from './mcp-secrets'
import type { McpServerConfig, McpServerView } from './types'

export type PinnedNpx = { ok: true; pkg: string; version: string } | { ok: false; reason: 'notNpx' | 'unpinned' | 'range' | 'option' }

const EXACT_VERSION = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?(\+[0-9A-Za-z.-]+)?$/
const PACKAGE_NAME = /^(@[a-z0-9~-][a-z0-9._~-]*\/)?[a-z0-9~-][a-z0-9._~-]*$/i
// A range, a wildcard or a partial version; anything else that is not exact is a tag (`latest`, `next`).
const RANGE = /^[\^~<>=]|[*|\s]|(^|\.)[xX](\.|$)|^\d+(\.\d+)?$/

/** Spec 052 AC-5.1 to AC-5.3: a stdio server from the chat runs `npx` (`npx.cmd` on Windows) with `-y` and one exactly pinned package. */
export function pinnedNpx(command: string, args: readonly string[]): PinnedNpx {
  if (!/^npx(\.cmd)?$/i.test(command)) return { ok: false, reason: 'notNpx' }
  let index = 0
  while (index < args.length && args[index].startsWith('-')) {
    if (args[index] !== '-y' && args[index] !== '--yes') return { ok: false, reason: 'option' }
    index++
  }
  const spec = args[index]
  if (!spec) return { ok: false, reason: 'unpinned' }
  const at = spec.lastIndexOf('@')
  const pkg = at > 0 ? spec.slice(0, at) : spec
  if (!PACKAGE_NAME.test(pkg)) return { ok: false, reason: 'unpinned' }
  if (at <= 0) return { ok: false, reason: 'unpinned' }
  const version = spec.slice(at + 1)
  if (EXACT_VERSION.test(version)) return { ok: true, pkg, version }
  return { ok: false, reason: RANGE.test(version) ? 'range' : 'unpinned' }
}

/** Some models send a list as a JSON string (`"[\"-y\", \"pkg@1.0.0\"]"`); a string that holds a JSON list is read as that list, anything else stays an error. */
const list = z.preprocess((value) => {
  if (typeof value !== 'string') return value
  try {
    const parsed: unknown = JSON.parse(value)
    return Array.isArray(parsed) ? parsed : value
  } catch {
    return value
  }
}, z.array(z.string()))

export const ConnectMcpInput = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('stdio'), name: z.string(), command: z.string(), args: list.optional(), envKeys: list.optional(), tools: list.optional() }),
  z.strictObject({ type: z.literal('http'), name: z.string(), url: z.string(), headerNames: list.optional(), tools: list.optional() })
])
export type ConnectMcpInput = z.infer<typeof ConnectMcpInput>
export type ProposalIssue = { code: 'name.empty' | 'name.badChars' | 'command.empty' | 'url.invalid' | 'key.badName' | 'npx.notNpx' | 'npx.unpinned' | 'npx.range' | 'npx.option'; field?: string }
/** The name as the Settings tab saves it: trimmed, runs of spaces become one `-`. */
export const normalizeServerName = (name: string): string => name.trim().replace(/\s+/g, '-')

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype'])
const NAME_CHARS = /^[\p{L}\p{N}_.-]+$/u
const KEY_NAME = /^[A-Za-z0-9_-]+$/
const STAGED_NAME = /^(email:)?[A-Za-z0-9_-]+$/
const NPX_ISSUE = { notNpx: 'npx.notNpx', unpinned: 'npx.unpinned', range: 'npx.range', option: 'npx.option' } as const

/** Spec 052 AC-2.3, AC-5.x: every problem with a proposal, so the model can fix them all in one call. */
export function proposalIssues(input: ConnectMcpInput): ProposalIssue[] {
  const issues: ProposalIssue[] = []
  const name = normalizeServerName(input.name)
  if (!name) issues.push({ code: 'name.empty' })
  else if (!NAME_CHARS.test(name) || FORBIDDEN_KEYS.has(name)) issues.push({ code: 'name.badChars' })
  const keys = input.type === 'stdio' ? input.envKeys : input.headerNames
  for (const key of keys ?? []) if (!KEY_NAME.test(key) || FORBIDDEN_KEYS.has(key)) issues.push({ code: 'key.badName', field: key })
  if (input.type === 'http') {
    let protocol = ''
    try {
      protocol = new URL(input.url).protocol
    } catch {
      // not a URL: reported below
    }
    if (protocol !== 'http:' && protocol !== 'https:') issues.push({ code: 'url.invalid' })
  } else if (!input.command.trim()) {
    issues.push({ code: 'command.empty' })
  } else {
    const pinned = pinnedNpx(input.command.trim(), input.args ?? [])
    if (!pinned.ok) issues.push({ code: NPX_ISSUE[pinned.reason] })
  }
  return issues
}

/** The secret slots of a stored entry: header names or env keys, with whether a value is set (never the value). */
const slotsOf = (config: McpServerConfig): Record<string, boolean> =>
  Object.fromEntries(Object.entries((config.type === 'stdio' ? config.env : config.headers) ?? {}).map(([key, value]) => [key, Boolean(value)]))

/** What the new entry keeps of the old one by name, and what it drops; a type switch keeps nothing. */
function valueNames(input: ConnectMcpInput, existing: McpServerConfig | undefined): { kept: string[]; removed: string[] } {
  const old = existing && existing.type === input.type ? slotsOf(existing) : {}
  const listed = new Set((input.type === 'stdio' ? input.envKeys : input.headerNames) ?? [])
  const stored = existing ? slotsOf(existing) : {}
  return {
    kept: [...listed].filter((key) => old[key]),
    removed: Object.keys(stored).filter((key) => stored[key] && !(existing?.type === input.type && listed.has(key)))
  }
}

/** The entry to save. A value kept from the stored entry is the mask: main puts the real one back from the settings of that moment, so no value passes here (BR-2). */
export function toServerConfig(input: ConnectMcpInput, existing?: McpServerConfig): McpServerConfig {
  const old = existing && existing.type === input.type ? slotsOf(existing) : {}
  const slots = (keys: string[] | undefined): Record<string, string> => Object.fromEntries((keys ?? []).map((key) => [key, old[key] ? MCP_MASK : '']))
  const tools = input.tools?.length ? { tools: input.tools } : {}
  return input.type === 'stdio'
    ? { type: 'stdio', command: input.command.trim(), args: input.args ?? [], ...(input.envKeys?.length ? { env: slots(input.envKeys) } : {}), enabled: true, ...tools }
    : { type: 'http', url: input.url.trim(), ...(input.headerNames?.length ? { headers: slots(input.headerNames) } : {}), enabled: true, ...tools }
}

function viewOfConfig(name: string, config: McpServerConfig): McpServerView {
  const slots = Object.keys(slotsOf(config))
  return {
    name,
    kind: config.type,
    ...(config.type === 'stdio' ? { commandLine: [config.command, ...(config.args ?? [])].join(' ') } : { url: config.url }),
    headerNames: config.type === 'http' ? slots : [],
    envKeys: config.type === 'stdio' ? slots : [],
    tools: config.tools ?? [],
    keptValueNames: [],
    removedValueNames: []
  }
}

/** The card's preview (AC-2.1, AC-4.1): the entry to save and the one it replaces, names only. */
export function serverView(input: ConnectMcpInput, existing: McpServerConfig | undefined): McpServerView {
  const name = normalizeServerName(input.name)
  const { kept, removed } = valueNames(input, existing)
  const pinned = input.type === 'stdio' ? pinnedNpx(input.command.trim(), input.args ?? []) : undefined
  return {
    ...viewOfConfig(name, toServerConfig(input, existing)),
    ...(pinned?.ok ? { npx: { pkg: pinned.pkg, version: pinned.version } } : {}),
    ...(existing ? { replaces: viewOfConfig(name, existing) } : {}),
    keptValueNames: kept,
    removedValueNames: removed
  }
}
/** The names the card asks a password field for: every listed header or env name that has no stored value to keep (AC-6.1). */
export function secretSlots(view: McpServerView): string[] {
  return (view.kind === 'http' ? view.headerNames : view.envKeys).filter((name) => !view.keptValueNames.includes(name))
}

/**
 * Puts the values the person typed on the card into the slots of the entry to save (AC-6.1, AC-6.2). Only slots the entry
 * lists and leaves empty take a value; the names still empty come back so the result can say so. Runs in main, where the
 * values arrive from the window: they never pass through the coordinator.
 */
export function fillSecrets(config: McpServerConfig, values: Record<string, string> | undefined): { config: McpServerConfig; empty: string[] } {
  const slots = config.type === 'stdio' ? config.env : config.headers
  if (!slots) return { config, empty: [] }
  const empty: string[] = []
  const filled = Object.fromEntries(
    Object.entries(slots).map(([key, value]) => {
      if (value !== '') return [key, value]
      const typed = values && Object.hasOwn(values, key) ? values[key] : ''
      if (!typed) empty.push(key)
      return [key, typed]
    })
  )
  return { config: config.type === 'stdio' ? { ...config, env: filled } : { ...config, headers: filled }, empty }
}

/** The values the person typed on a card, held in memory only between the window and the apply (spec 052 slice 2): taken once, dropped on a refusal, gone after `ttlMs`. */
export function createSecretStage(now: () => number, ttlMs: number): { put(key: string, values: Record<string, string>): void; take(key: string): Record<string, string> | undefined; drop(key: string): void } {
  const held = new Map<string, { values: Record<string, string>; at: number }>()
  return {
    put: (key, values) => void held.set(key, { values, at: now() }),
    take(key) {
      const entry = held.get(key)
      held.delete(key)
      return entry && now() - entry.at <= ttlMs ? entry.values : undefined
    },
    drop: (key) => void held.delete(key)
  }
}

/** What the window may send main to stage (spec 052 slice 2): plain slot names and bounded values. */
export const StagedSecrets = z.strictObject({
  threadId: z.string().min(1).max(200),
  server: z.string().min(1).max(200),
  // A secret slot of a settings card may also be a mail password by account id (spec 041 AC-4.4).
  values: z.record(z.string().regex(STAGED_NAME).max(200), z.string().max(8_192)).refine((values) => Object.keys(values).length <= 32)
})
