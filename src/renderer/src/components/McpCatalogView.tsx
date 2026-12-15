import { useCallback, useEffect, useState } from 'react'
import { CATALOG_GROUPS, type CatalogRow, type SwitchResult } from '../../../shared/mcp-catalog'
import type { McpServerStatus, PublicSettings } from '../../../shared/types'
import { useT } from '../i18n/useT'
import { request } from '../lib/coordinator'

const logos = import.meta.glob('../assets/catalog-logos/*.svg', { query: '?raw', import: 'default', eager: true }) as Record<string, string>

/** The brand mark on a glass tile (currentColor, so it reads in both themes); a monogram when there is no file. The name sits beside it, so it is decorative. */
export function CatalogLogo({ logo, title }: { logo?: string; title: string }): React.JSX.Element {
  const svg = logo ? logos[`../assets/catalog-logos/${logo}`]?.replace(/<title>.*?<\/title>/, '') : undefined
  return svg ? (
    <span className="catalog-logo" aria-hidden="true" dangerouslySetInnerHTML={{ __html: svg }} />
  ) : (
    <span className="catalog-logo" aria-hidden="true">{title.slice(0, 1).toUpperCase()}</span>
  )
}

/**
 * The bundled catalog of MCP servers (spec 056 AC-5.1 to AC-5.5, AC-5.7, AC-5.12). It never needs the network: every row is bundled data.
 * A secret is typed in a password field and goes straight to main; an own-app entry shows its guide and cannot be switched on yet.
 */
export function McpCatalogView({ settings, mcp }: { settings: PublicSettings; mcp: McpServerStatus[] }): React.JSX.Element {
  const t = useT()
  const [rows, setRows] = useState<CatalogRow[]>([])
  const [open, setOpen] = useState<string>()
  const [answers, setAnswers] = useState<Record<string, string>>({})
  const [secrets, setSecrets] = useState<Record<string, string>>({})
  const [note, setNote] = useState('')
  const api = window.desktop.catalog
  const load = useCallback(() => void api.list(mcp).then(setRows), [api, mcp])
  useEffect(load, [load, settings.catalog, settings.mcpServers])

  const finish = async (id: string, result: SwitchResult, tier: string): Promise<void> => {
    if (!result.ok) {
      setNote(t(`catalog.refused.${result.reason}`, { name: result.with ?? id }))
      return
    }
    setOpen(undefined)
    setAnswers({})
    setSecrets({})
    // The sign-in is the window's own request (051 BR-3): only a switch the person made starts one.
    if (tier === 'login') void request({ method: 'mcp.login', name: id }).catch(() => undefined)
    setNote(result.agentsWithMcp.length ? t('catalog.agentsWithMcp', { agents: result.agentsWithMcp.join(', ') }) : t('catalog.noAgentsWithMcp'))
    load()
  }
  const switchOn = async (row: CatalogRow): Promise<void> => finish(row.entry.id, await api.switchOn(row.entry.id, answers, secrets), row.entry.tier)

  return (
    <div className="card">
      <h3>{t('catalog.title')}</h3>
      <p className="muted small">{t('catalog.about')}</p>
      {note && <p className="small" role="status">{note}</p>}
      {CATALOG_GROUPS.map((group) => {
        const inGroup = rows.filter((r) => r.entry.group === group)
        if (!inGroup.length) return null
        return (
          <section key={group}>
            <h4>{t(`catalog.group.${group}`)}</h4>
            {inGroup.map((row) => {
              const { entry, state } = row
              const on = state === 'connected' || state === 'failing' || state === 'needs-login' || state === 'needs-token'
              return (
                <div key={entry.id} className="mcp-row">
                  <div className="row space">
                    <span className="row">
                      <CatalogLogo logo={entry.logo} title={entry.title} />
                      <strong>{entry.title}</strong> <span className="muted small">{entry.summary}</span>
                    </span>
                    <span className={state === 'failing' ? 'badge danger' : 'badge'}>{t(`catalog.state.${state}`)}</span>
                  </div>
                  {row.reason && <div className="error small">{row.reason}</div>}
                  <div className="row wrap">
                    {on ? (
                      <>
                        <button onClick={() => void api.switchOff(entry.id).then(load)}>{t('catalog.switchOff')}</button>
                        <button onClick={() => void api.remove(entry.id).then(() => request({ method: 'mcp.logout', name: entry.id }).catch(() => undefined)).then(load)}>{t('catalog.remove')}</button>
                      </>
                    ) : state === 'off' ? (
                      <button className="primary" onClick={() => (entry.asks?.length || entry.secrets?.length ? setOpen(entry.id) : void switchOn(row))}>
                        {t('catalog.switchOn')}
                      </button>
                    ) : null}
                    {entry.tier === 'own-app' && (
                      <button onClick={() => setOpen(open === entry.id ? undefined : entry.id)}>{t('catalog.guide')}</button>
                    )}
                  </div>
                  {open === entry.id && entry.guide && (
                    <ol className="small">
                      {entry.guide.steps.map((s) => (
                        <li key={s.key}>{t(`catalog.guide.${s.key}` as 'catalog.guide.slack.create')}</li>
                      ))}
                      <li>{t('catalog.redirect', { address: entry.guide.redirectAddress })}</li>
                      {entry.guide.reuses && <li>{t('catalog.reuses')}</li>}
                    </ol>
                  )}
                  {open === entry.id && !entry.guide && (
                    <div className="field">
                      {entry.asks?.map((ask) => (
                        <label key={ask.key} className="field">
                          <span>{ask.label}</span>
                          <input value={answers[ask.key] ?? ''} placeholder={ask.kind === 'folder' ? 'C:\\...' : 'C:\\...\\file'} onChange={(e) => setAnswers({ ...answers, [ask.key]: e.target.value })} />
                        </label>
                      ))}
                      {entry.secrets?.map((s) => (
                        <label key={s.slot} className="field">
                          <span>{s.label}</span>
                          <input type="password" autoComplete="off" value={secrets[s.slot] ?? ''} onChange={(e) => setSecrets({ ...secrets, [s.slot]: e.target.value })} />
                        </label>
                      ))}
                      <button className="primary" onClick={() => void switchOn(row)}>
                        {t('catalog.switchOn')}
                      </button>
                    </div>
                  )}
                </div>
              )
            })}
          </section>
        )
      })}
    </div>
  )
}
