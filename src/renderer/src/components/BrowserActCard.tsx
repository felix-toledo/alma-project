import { type DoActCard, hostOfOrigin } from '../../../shared/recommendation/browser'
import { useT } from '../i18n/useT'

/** One acting call of a recommended task (spec 057 AC-6.17): the site, the page, the control and, for typing, the value (masked in main when it looks secret). Allow and Deny live in ToolCard; there is no «Always allow». */
export function BrowserActCard({ view }: { view: DoActCard }): React.JSX.Element {
  const t = useT()
  const host = hostOfOrigin(view.origin)
  return (
    <div className="mcp-connect">
      <strong>{t('recommendation.act.title', { host })}</strong>
      <div className="small muted">{t('browser.submit.page', { title: view.pageTitle })}</div>
      <div className="small">{t('recommendation.act.control', { name: view.control })}</div>
      {view.value !== undefined && <pre className="code">{view.value}</pre>}
      {view.signedIn && <div className="small muted">{t('recommendation.act.signedIn')}</div>}
    </div>
  )
}
