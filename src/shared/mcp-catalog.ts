// The bundled MCP catalog (spec 056 S5, ADR 0029): data shipped with the app, validated here, never fetched.
import * as z from 'zod/v4'
import { pinnedNpx } from './mcp-connect'
import type { McpServerConfig, McpServerStatus, Settings } from './types'

export const CATALOG_GROUPS = ['productivity', 'development', 'files-cloud', 'data'] as const
export const SETUP_TIERS = ['ready', 'login', 'token', 'own-app'] as const
/** Never in the catalog (BR-32, BR-34). */
const NOT_IN_V1 = /postgres|onedrive|sharepoint/i

const OwnAppGuide = z.object({
  steps: z.array(z.object({ key: z.string() })).min(1),
  redirectAddress: z.string(),
  scopes: z.array(z.string()),
  reuses: z.object({ spec: z.literal('050'), note: z.string() }).optional()
})
export type OwnAppGuide = z.infer<typeof OwnAppGuide>

export const CatalogEntrySchema = z.object({
  id: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/),
  title: z.string().min(1),
  /** A bundled simple-icons SVG (CC0) in src/renderer/src/assets/catalog-logos; absent = a monogram tile. Never a network address. */
  logo: z.string().regex(/^[a-z0-9-]+\.svg$/).optional(),
  group: z.enum(CATALOG_GROUPS),
  tier: z.enum(SETUP_TIERS),
  /** One line, English; the window translates the labels around it. */
  summary: z.string().min(1),
  transport: z.discriminatedUnion('type', [z.object({ type: z.literal('http'), url: z.string() }), z.object({ type: z.literal('stdio'), command: z.literal('npx'), args: z.array(z.string()) })]),
  secrets: z.array(z.object({ slot: z.string(), kind: z.enum(['header', 'env']), name: z.string(), label: z.string() })).optional(),
  asks: z.array(z.object({ key: z.string(), label: z.string(), kind: z.enum(['file', 'folder']), into: z.object({ as: z.enum(['arg', 'env', 'cwd']), name: z.string().optional() }) })).optional(),
  guide: OwnAppGuide.optional(),
  exclusiveWith: z.array(z.string()).optional(),
  source: z.string(),
  verifiedOn: z.string()
})
export type CatalogEntry = z.infer<typeof CatalogEntrySchema>

export const CatalogSchema = z.object({ entries: z.array(CatalogEntrySchema) })
export type Catalog = z.infer<typeof CatalogSchema>

/** AC-5.6: what a test (and the loader) checks about the bundled file. Empty = fine. */
export function catalogIssues(catalog: Catalog): string[] {
  const out: string[] = []
  const ids = new Set<string>()
  for (const e of catalog.entries) {
    const at = (text: string): number => out.push(`${e.id}: ${text}`)
    if (ids.has(e.id)) at('duplicate id')
    ids.add(e.id)
    if (NOT_IN_V1.test(e.id) || NOT_IN_V1.test(e.title)) at('not part of v1 (BR-32, BR-34)')
    if (e.transport.type === 'http') {
      if (!/^https:\/\/[^\s/]+/.test(e.transport.url)) at('a remote entry must be https')
    } else {
      const pinned = pinnedNpx(e.transport.command, e.transport.args)
      if (!pinned.ok) at(`npx must pin an exact version (${pinned.reason})`)
      else if (!/^\d+\.\d+\.\d+$/.test(pinned.version)) at('the version must be x.y.z')
    }
    for (const s of e.secrets ?? []) if (!s.name.trim() || !s.slot.trim()) at('a secret slot must be named by its header or environment key')
    if ((e.secrets?.length ?? 0) > 0 !== (e.tier === 'token')) at('only token entries have secrets, and they must have one')
    if (e.asks?.length && e.transport.type !== 'stdio') at('only a local program asks for a file or folder')
    if (e.tier === 'own-app' && !e.guide) at('an own-app entry needs its guide')
    if (!/^https:\/\//.test(e.source)) at('source must be an https address')
    if (!/^\d{4}-\d{2}-\d{2}$/.test(e.verifiedOn)) at('verifiedOn must be an ISO date')
    for (const other of e.exclusiveWith ?? []) if (!catalog.entries.some((x) => x.id === other)) at(`exclusiveWith names an unknown entry (${other})`)
  }
  return out
}

export type EntryState = 'off' | 'needs-login' | 'needs-token' | 'needs-own-app' | 'connected' | 'failing' | 'configured-by-you' | 'blocked-on-051'

/** A server saved under the entry's id that the catalog did not save is the person's own: never touched (AC-5.9). */
export const isCatalogServer = (entry: Pick<CatalogEntry, 'id'>, settings: Pick<Settings, 'catalog'>): boolean => entry.id in settings.catalog.active

/** AC-5.1, AC-5.9. */
export function entryState(entry: CatalogEntry, ctx: { settings: Pick<Settings, 'mcpServers' | 'catalog'>; status?: McpServerStatus }): EntryState {
  const saved = ctx.settings.mcpServers[entry.id]
  if (saved && !isCatalogServer(entry, ctx.settings)) return 'configured-by-you'
  // Own-app entries wait for 051 slice S3: a guide, not a switch (AC-5.7).
  if (entry.tier === 'own-app' && !saved) return 'blocked-on-051'
  if (!saved || !saved.enabled) return 'off'
  if (entry.tier === 'token' && saved.type === 'http' && Object.values(saved.headers ?? {}).some((v) => v === '')) return 'needs-token'
  if (entry.tier === 'token' && saved.type === 'stdio' && Object.values(saved.env ?? {}).some((v) => v === '')) return 'needs-token'
  if (ctx.status?.state === 'needs-login') return 'needs-login'
  if (ctx.status?.state === 'error') return 'failing'
  return 'connected'
}

/** AC-5.13: Linear read-write and read-only exclude each other. The entry that is switched on and would clash, or null. */
export function conflictsWith(entry: CatalogEntry, settings: Pick<Settings, 'mcpServers' | 'catalog'>): { id: string } | null {
  for (const id of entry.exclusiveWith ?? []) if (id in settings.catalog.active && settings.mcpServers[id]?.enabled) return { id }
  return null
}

/** The server the entry becomes. A secret is an empty slot: the value is typed in a password field and sealed by 051 (AC-5.3). */
export function entryToServerConfig(entry: CatalogEntry, answers: Record<string, string> = {}): McpServerConfig {
  const slots = (kind: 'header' | 'env'): Record<string, string> => Object.fromEntries((entry.secrets ?? []).filter((s) => s.kind === kind).map((s) => [s.name, '']))
  if (entry.transport.type === 'http') {
    const headers = slots('header')
    return { type: 'http', url: entry.transport.url, ...(Object.keys(headers).length ? { headers } : {}), enabled: true }
  }
  const asked = (entry.asks ?? []).map((a) => ({ a, value: answers[a.key] ?? '' }))
  const env = { ...slots('env'), ...Object.fromEntries(asked.filter(({ a }) => a.into.as === 'env').map(({ a, value }) => [a.into.name ?? a.key, value])) }
  const cwd = asked.find(({ a }) => a.into.as === 'cwd')?.value
  return {
    type: 'stdio',
    command: entry.transport.command,
    args: [...entry.transport.args, ...asked.filter(({ a }) => a.into.as === 'arg').map(({ value }) => value)],
    ...(Object.keys(env).length ? { env } : {}),
    ...(cwd ? { cwd } : {}),
    enabled: true
  }
}

/** What the person still has to give before the switch can finish: an answer per `asks` entry (AC-5.5). */
export const missingAnswers = (entry: CatalogEntry, answers: Record<string, string>): string[] => (entry.asks ?? []).filter((a) => !answers[a.key]?.trim()).map((a) => a.key)

/** AC-5.15: the Drive guide reuses the Google Cloud project of the Calendar setup when there is one. */
export function driveGuideMode(settings: Pick<Settings, 'mcpServers'>): 'reuse-calendar' | 'new-project' {
  return Object.values(settings.mcpServers).some((s) => s.type === 'http' && /calendar/i.test(s.url) && !!s.clientId) ? 'reuse-calendar' : 'new-project'
}

export type SwitchResult =
  | { ok: true; state: EntryState; /** Agents that may use MCP tools now, so the person knows who can use it (AC-5.8). */ agentsWithMcp: string[]; loginFailed?: boolean }
  | { ok: false; reason: 'unknown' | 'configured-by-you' | 'blocked' | 'conflict' | 'needs-answers' | 'bad-answer' | 'cancelled'; with?: string; keys?: string[] }

export interface CatalogRow {
  entry: CatalogEntry
  state: EntryState
  /** The server's last error, shown next to a failing entry (AC-5.12). */
  reason?: string
}
