import { TriangleAlert } from 'lucide-react'
import { secretSlots } from '../../../shared/mcp-connect'
import type { McpServerView } from '../../../shared/types'
import { useT, type T } from '../i18n/useT'
import { Icon } from '../umbra/Icon'

function Names({ names, empty, t }: { names: string[]; empty: string; t: T }): React.JSX.Element {
  if (!names.length) return <span className="muted small">{empty}</span>
  return (
    <span className="row">
      {names.map((name) => (
        <span key={name} className="badge">{name}</span>
      ))}
    </span>
  )
}

function Entry({ view, t }: { view: McpServerView; t: T }): React.JSX.Element {
  return (
    <div className="mcp-entry">
      <strong>{view.name}</strong>
      <span className="muted small">{t(view.kind === 'stdio' ? 'mcpConnect.kind.stdio' : 'mcpConnect.kind.http')}</span>
      {/* Everything here is model-written: text nodes only, never markdown or HTML. */}
      {view.commandLine !== undefined && (
        <>
          <div className="detail-label">{t('mcpConnect.command')}</div>
          <pre className="code">{view.commandLine}</pre>
        </>
      )}
      {view.url !== undefined && (
        <>
          <div className="detail-label">{t('mcpConnect.url')}</div>
          <pre className="code">{view.url}</pre>
        </>
      )}
      {view.kind === 'http' && (
        <>
          <div className="detail-label">{t('mcpConnect.headers')}</div>
          <Names names={view.headerNames} empty={t('mcpConnect.none')} t={t} />
        </>
      )}
      {view.kind === 'stdio' && (
        <>
          <div className="detail-label">{t('mcpConnect.env')}</div>
          <Names names={view.envKeys} empty={t('mcpConnect.none')} t={t} />
        </>
      )}
      <div className="detail-label">{t('mcpConnect.tools')}</div>
      <Names names={view.tools} empty={t('mcpConnect.allTools')} t={t} />
    </div>
  )
}

/** Read-only: the view comes ready-made from `serverView` (names and addresses, never a value); Allow and Deny live in ToolCard. */
export function McpServerCard({ view, values, onValues }: { view: McpServerView; values: Record<string, string>; onValues(values: Record<string, string>): void }): React.JSX.Element {
  const t = useT()
  return (
    <div className="mcp-connect">
      <strong>{t('mcpConnect.cardTitle')}</strong>
      {view.fromCatalog && <span className="badge">{t('mcpConnect.fromCatalog')}</span>}
      {view.replaces && (
        <div className="badge danger row" role="note">
          <Icon icon={TriangleAlert} size={14} />
          {t('mcpConnect.existing')}
        </div>
      )}
      <div className={view.replaces ? 'mcp-compare' : undefined}>
        {view.replaces && (
          <div>
            <div className="detail-label">{t('mcpConnect.before')}</div>
            <Entry view={view.replaces} t={t} />
          </div>
        )}
        <div>
          {view.replaces && <div className="detail-label">{t('mcpConnect.after')}</div>}
          <Entry view={view} t={t} />
        </div>
      </div>
      {view.npx && (
        <div className="badge danger row" role="note">
          <Icon icon={TriangleAlert} size={14} />
          <span>
            {t('mcpConnect.npx', { pkg: view.npx.pkg, version: view.npx.version })}. {t('mcpConnect.npxWarning')}
          </span>
        </div>
      )}
      {/* The typed values go from here to main (never to the coordinator or the model); they are not part of the card's own state. */}
      {secretSlots(view).map((slot) => (
        <label key={slot} className="mcp-secret">
          <span className="detail-label">{slot}</span>
          <input type="password" autoComplete="off" value={values[slot] ?? ''} placeholder={t('mcpConnect.secretField')} onChange={(e) => onValues({ ...values, [slot]: e.target.value })} />
        </label>
      ))}
      {view.keptValueNames.length > 0 && <div className="small muted">{t('mcpConnect.valuesKept', { names: view.keptValueNames.join(', ') })}</div>}
      {view.removedValueNames.length > 0 && <div className="small muted">{t('mcpConnect.valuesRemoved', { names: view.removedValueNames.join(', ') })}</div>}
    </div>
  )
}
