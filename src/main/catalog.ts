// Switching bundled MCP catalog entries on and off (spec 056 S5, ADR 0029). Everything goes through the same `updateSettings`
// the Settings tab uses, so the native confirmation of a local program is the one 017 already shows (AC-5.4). The model is never involved.
import { conflictsWith, entryState, entryToServerConfig, isCatalogServer, missingAnswers, type Catalog, type CatalogEntry, type CatalogRow, type SwitchResult } from '../shared/mcp-catalog'
import type { McpServerConfig, McpServerStatus, Settings } from '../shared/types'

export interface CatalogDeps {
  data: Catalog
  settings(): Settings
  status(name: string): McpServerStatus | undefined
  /** The window's own save: asks the native confirmation for a program, throws when the person cancels. */
  updateSettings(patch: { mcpServers: Record<string, McpServerConfig> }): void
  saveCatalogState(next: Settings['catalog']): void
  /** Starts the browser login of 051; only the person's switch starts one (051 BR-3). */
  login(name: string): Promise<void>
  /** 051 log out: forgets the tokens of this server. */
  logout(name: string): Promise<void>
  pathKind(path: string): 'file' | 'folder' | 'none'
}

export type { CatalogRow, SwitchResult }

export function createCatalog(deps: CatalogDeps) {
  const find = (id: string): CatalogEntry | undefined => deps.data.entries.find((e) => e.id === id)
  const withServer = (id: string, config: McpServerConfig | undefined): Record<string, McpServerConfig> => {
    const { [id]: _old, ...others } = deps.settings().mcpServers
    return config ? { ...others, [id]: config } : others
  }
  const mcpAgents = (): string[] => deps.settings().agents.filter((a) => a.allowMcp).map((a) => a.name)

  return {
    /** Every entry with its state; works with no network, because nothing here is fetched (AC-5.12). */
    list(): CatalogRow[] {
      return deps.data.entries.map((entry) => {
        const status = deps.status(entry.id)
        const state = entryState(entry, { settings: deps.settings(), status })
        return { entry, state, ...(state === 'failing' && status?.error ? { reason: status.error } : {}) }
      })
    },

    async switchOn(id: string, answers: Record<string, string> = {}, secrets: Record<string, string> = {}): Promise<SwitchResult> {
      const entry = find(id)
      if (!entry) return { ok: false, reason: 'unknown' }
      const settings = deps.settings()
      const before = entryState(entry, { settings })
      if (before === 'configured-by-you') return { ok: false, reason: 'configured-by-you' }
      if (before === 'blocked-on-051') return { ok: false, reason: 'blocked' }
      const clash = conflictsWith(entry, settings)
      if (clash) return { ok: false, reason: 'conflict', with: clash.id }
      const missing = missingAnswers(entry, answers)
      if (missing.length) return { ok: false, reason: 'needs-answers', keys: missing }
      for (const ask of entry.asks ?? []) {
        const kind = deps.pathKind(answers[ask.key])
        if (kind !== ask.kind) return { ok: false, reason: 'bad-answer', keys: [ask.key] }
      }
      const saved = settings.mcpServers[id]
      // Switching back on keeps what was configured (and its sealed values); only a first time builds from the entry.
      const base = saved && isCatalogServer(entry, settings) ? { ...saved, enabled: true } : entryToServerConfig(entry, answers)
      const config = fillSecrets(entry, base, secrets)
      try {
        deps.updateSettings({ mcpServers: withServer(id, config) })
      } catch {
        return { ok: false, reason: 'cancelled' }
      }
      deps.saveCatalogState({ active: { ...settings.catalog.active, [id]: { server: id } } })
      let loginFailed = false
      if (entry.tier === 'login') await deps.login(id).catch(() => void (loginFailed = true))
      return { ok: true, state: entryState(entry, { settings: deps.settings(), status: deps.status(id) }), agentsWithMcp: mcpAgents(), ...(loginFailed ? { loginFailed } : {}) }
    },

    /** Off keeps the configuration and its secrets (AC-5.10). */
    switchOff(id: string): { ok: boolean } {
      const entry = find(id)
      const saved = deps.settings().mcpServers[id]
      if (!entry || !saved || !isCatalogServer(entry, deps.settings())) return { ok: false }
      deps.updateSettings({ mcpServers: withServer(id, { ...saved, enabled: false }) })
      return { ok: true }
    },

    /** Remove deletes the server, its secrets and its tokens (AC-5.10). */
    async remove(id: string): Promise<{ ok: boolean }> {
      const entry = find(id)
      if (!entry || !isCatalogServer(entry, deps.settings())) return { ok: false }
      deps.updateSettings({ mcpServers: withServer(id, undefined) })
      const { [id]: _gone, ...active } = deps.settings().catalog.active
      deps.saveCatalogState({ active })
      await deps.logout(id).catch(() => undefined)
      return { ok: true }
    }
  }
}

/** A typed value goes into its slot here, in main; main seals it when it saves (051). It is never put in a result. */
function fillSecrets(entry: CatalogEntry, config: McpServerConfig, secrets: Record<string, string>): McpServerConfig {
  if (!entry.secrets?.length) return config
  const put = (record: Record<string, string> | undefined, kind: 'header' | 'env'): Record<string, string> | undefined =>
    record && Object.fromEntries(Object.entries(record).map(([name, value]) => [name, entry.secrets!.find((s) => s.kind === kind && s.name === name && secrets[s.slot]) ? secrets[entry.secrets!.find((s) => s.kind === kind && s.name === name)!.slot] : value]))
  return config.type === 'http' ? { ...config, headers: put(config.headers, 'header') } : { ...config, env: put(config.env, 'env') }
}

export type Catalog$ = ReturnType<typeof createCatalog>
