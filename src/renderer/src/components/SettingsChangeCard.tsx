import { TriangleAlert } from 'lucide-react'
import type { ChangeValue } from '../../../shared/settings-change'
import type { SettingsPreview } from '../../../shared/types'
import { translateText } from '../../../shared/i18n/messages'
import { useLanguage, useT, type T } from '../i18n/useT'
import { Icon } from '../umbra/Icon'

const SECRET_PREFIX = 'secret.'

/** A switch reads as On or Off; an empty text says so; everything else is a text node (what the model wrote is never markup). */
function show(value: ChangeValue | undefined, t: T): string {
  if (typeof value === 'boolean') return t(value ? 'settingsTool.on' : 'settingsTool.off')
  return value === '' ? t('settingsTool.empty') : (value ?? '')
}

/** Read-only preview of an `update_settings` call (spec 041 AC-2.1): old and new by label, the password fields for secrets, and the notes. Allow and Deny live in ToolCard. */
export function SettingsChangeCard({ preview, values, onValues }: { preview: SettingsPreview; values: Record<string, string>; onValues(values: Record<string, string>): void }): React.JSX.Element {
  const t = useT()
  const language = useLanguage()
  return (
    <div className="mcp-connect">
      <strong>{t('settingsTool.cardTitle')}</strong>
      {preview.changes.map((change) => (
        <div key={change.setting} className="mcp-entry">
          <strong>{translateText(language, { key: change.labelKey })}</strong>
          {change.subject && <span className="muted small"> {change.subject}</span>}
          {change.secret ? (
            <>
              <div className="small muted">{t('settingsTool.secretReplaced')}</div>
              {/* The typed value goes from here to main (never to the coordinator or the model); it is not part of the card's own state. */}
              <input
                type="password"
                autoComplete="off"
                aria-label={change.subject ?? change.setting.slice(SECRET_PREFIX.length)}
                value={values[change.setting.slice(SECRET_PREFIX.length)] ?? ''}
                placeholder={t('settingsTool.secretField')}
                onChange={(e) => onValues({ ...values, [change.setting.slice(SECRET_PREFIX.length)]: e.target.value })}
              />
            </>
          ) : (
            <div className={change.before === undefined ? undefined : 'mcp-compare'}>
              {change.before !== undefined && (
                <div>
                  <div className="detail-label">{t('settingsTool.from')}</div>
                  <pre className="code">{show(change.before, t)}</pre>
                </div>
              )}
              <div>
                {change.before !== undefined && <div className="detail-label">{t('settingsTool.to')}</div>}
                <pre className="code">{change.removed ? t('settingsTool.removed') : show(change.after, t)}</pre>
              </div>
            </div>
          )}
          {change.long && <div className="small muted">{t('settingsTool.truncated')}</div>}
        </div>
      ))}
      {preview.sensitive && (
        <div className="badge danger row" role="note">
          <Icon icon={TriangleAlert} size={14} />
          {t('settingsTool.sensitiveNote')}
        </div>
      )}
      {preview.alwaysNote && <div className="small muted">{t('settingsTool.alwaysNote')}</div>}
    </div>
  )
}
