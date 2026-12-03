import { TriangleAlert } from 'lucide-react'
import { sizeLabel } from '../../../shared/browser/files'
import type { BrowserSubmitView } from '../../../shared/browser/submit'
import { useT } from '../i18n/useT'
import { Icon } from '../umbra/Icon'

/** What `browser_submit` or `browser_upload` would send (spec 037 AC-2.2, AC-5.2): the site, the control, every value (secret-like ones already masked in main) and a warning when the form sends elsewhere. Allow, Deny and «Always allow» live in ToolCard. */
export function BrowserSubmitCard({ view }: { view: BrowserSubmitView }): React.JSX.Element {
  const t = useT()
  const host = view.destinationHost || view.origin
  return (
    <div className="mcp-connect">
      <strong>{view.kind === 'upload' ? t('browser.submit.upload.title', { host }) : t('browser.submit.title', { host })}</strong>
      <div className="small muted">{t('browser.submit.page', { title: view.pageTitle })}</div>
      <div className="small">{t('browser.submit.control', { name: view.control })}</div>
      {view.fileName !== undefined && <div className="small">{t('browser.submit.file', { name: view.fileName, size: sizeLabel(view.fileSize ?? 0) })}</div>}
      {view.otherSite && (
        <div className="badge danger row" role="note">
          <Icon icon={TriangleAlert} size={14} />
          {t('browser.submit.otherSite')} {t('browser.submit.destination', { host: view.destinationHost })}
        </div>
      )}
      {view.kind === 'submit' && view.fields.length === 0 && <div className="small muted">{t('browser.submit.noFields')}</div>}
      {view.fields.map((field, index) => (
        <div key={`${index}-${field.label}`} className="mcp-entry">
          <span className="detail-label">{field.label}</span>
          <pre className="code">{field.value}</pre>
        </div>
      ))}
      {view.moreFields > 0 && <div className="small muted">{t('browser.submit.more', { count: String(view.moreFields) })}</div>}
    </div>
  )
}
