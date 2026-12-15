import { X } from 'lucide-react'
import { useState } from 'react'
import { normalizeBlockedEntry } from '../../../shared/browser/url'
import type { PublicSettings } from '../../../shared/types'
import { useT } from '../i18n/useT'
import { Icon } from '../umbra/Icon'

type ListName = 'blocked' | 'allowed'

/** Settings → Browser (spec 036 AC-7.1): the switch, the person's blocked sites and the always-allowed ones. */
export function BrowserSettings({ settings, onChange }: { settings: PublicSettings; onChange(patch: Partial<PublicSettings>): Promise<void> }): React.JSX.Element {
  const t = useT()
  const config = settings.browser
  const save = (patch: Partial<typeof config>): Promise<void> => onChange({ browser: { ...config, ...patch } })

  return (
    <>
      <div className="card">
        <h3>{t('browser.title')}</h3>
        <p className="muted small">{t('browser.about')}</p>
        <label className="check">
          <input type="checkbox" checked={config.enabled} onChange={(e) => void save({ enabled: e.target.checked })} />
          {t('browser.switch')}
        </label>
      </div>
      <div className="card">
        <label className="check">
          <input type="checkbox" checked={config.actions} disabled={!config.enabled} onChange={(e) => void save({ actions: e.target.checked })} />
          {t('browser.actions.switch')}
        </label>
        <p className="muted small">{t('browser.actions.hint')}</p>
      </div>
      <SavedLogins config={config} save={save} />
      <AlwaysAllow config={config} save={save} />
      <HostList name="blocked" hosts={config.blocked} onChange={(hosts) => save({ blocked: hosts })} />
      <HostList name="allowed" hosts={config.allowed} onChange={(hosts) => save({ allowed: hosts })} />
    </>
  )
}

type Config = PublicSettings['browser']
type Save = (patch: Partial<Config>) => Promise<void>

/** «Keep logins» and the saved sites (spec 037 AC-4.4, AC-4.10). */
function SavedLogins({ config, save }: { config: Config; save: Save }): React.JSX.Element {
  const t = useT()
  const providerName = (id: string): string => (id === 'google' ? t('browser.provider.google') : id === 'microsoft' ? t('browser.provider.microsoft') : id === 'apple' ? t('browser.provider.apple') : id === 'facebook' ? t('browser.provider.facebook') : id)
  const label = (entry: Config['saved'][number]): string => (entry.provider ? t('browser.saved.provider', { provider: providerName(entry.provider) }) : entry.host)
  const forget = (entry: Config['saved'][number]): void => {
    void window.desktop.browser.forget(entry)
    void save({ saved: config.saved.filter((e) => e !== entry) })
  }
  const forgetAll = (): void => {
    void window.desktop.browser.forget('all')
    void save({ saved: [] })
  }
  return (
    <div className="card">
      <h3>{t('browser.saved.title')}</h3>
      {/* ponytail: no build encrypts cookies yet (T80), so the switch stays off; it is enabled when settings can carry the build's fact. */}
      <label className="check">
        <input type="checkbox" checked={config.keepLogins} disabled onChange={(e) => void save({ keepLogins: e.target.checked })} />
        {t('browser.keep.switch')}
      </label>
      <p className="muted small">{t('browser.keep.hint')}</p>
      <p className="muted small">{t('browser.keep.unavailable')}</p>
      <div className="row wrap">
        {config.saved.length === 0 && <span className="muted small">{t('browser.saved.empty')}</span>}
        {config.saved.map((entry) => (
          <span key={entry.host} className="badge">
            {label(entry)}{' '}
            <button className="icon-button" title={t('browser.saved.forget', { host: label(entry) })} aria-label={t('browser.saved.forget', { host: label(entry) })} onClick={() => forget(entry)}>
              <Icon icon={X} size={12} />
            </button>
          </span>
        ))}
      </div>
      {config.saved.map((entry) => (
        <label key={`rec-${entry.host}`} className="check">
          <input
            type="checkbox"
            checked={entry.forRecommended === true}
            disabled={!config.keepLogins}
            onChange={(e) => void save({ saved: config.saved.map((s) => (s === entry ? { ...s, forRecommended: e.target.checked } : s)) })}
          />
          {t('browser.saved.forRecommended', { host: label(entry) })}
        </label>
      ))}
      {config.saved.length > 0 && <p className="muted small">{t('browser.saved.forRecommendedHint')}</p>}
      {config.saved.length > 1 && (
        <button className="ghost" onClick={forgetAll}>
          {t('browser.saved.forgetAll')}
        </button>
      )}
    </div>
  )
}

/** The sites where forms and files go without a card (spec 037 AC-2.10). */
function AlwaysAllow({ config, save }: { config: Config; save: Save }): React.JSX.Element {
  const t = useT()
  const text = (entry: Config['alwaysAllow'][number]): string => t('browser.always.remove', { host: entry.host, kind: t(`browser.always.kind.${entry.kind}`) })
  return (
    <div className="card">
      <h3>{t('browser.always.title')}</h3>
      <p className="muted small">{t('browser.always.hint')}</p>
      <div className="row wrap">
        {config.alwaysAllow.length === 0 && <span className="muted small">{t('browser.always.empty')}</span>}
        {config.alwaysAllow.map((entry) => (
          <span key={`${entry.host}/${entry.kind}`} className="badge">
            {entry.host} ({t(`browser.always.kind.${entry.kind}`)}){' '}
            <button className="icon-button" title={text(entry)} aria-label={text(entry)} onClick={() => void save({ alwaysAllow: config.alwaysAllow.filter((e) => e !== entry) })}>
              <Icon icon={X} size={12} />
            </button>
          </span>
        ))}
      </div>
      {config.alwaysAllow.length > 1 && (
        <button className="ghost" onClick={() => void save({ alwaysAllow: [] })}>
          {t('browser.always.removeAll')}
        </button>
      )}
    </div>
  )
}

function HostList({ name, hosts, onChange }: { name: ListName; hosts: string[]; onChange(hosts: string[]): Promise<void> }): React.JSX.Element {
  const t = useT()
  const [text, setText] = useState('')
  const [problem, setProblem] = useState<'empty' | 'wildcard' | 'spaces' | 'not-a-host' | null>(null)
  const removeLabel = (host: string): string => (name === 'blocked' ? t('browser.blocked.remove', { host }) : t('browser.allowed.remove', { host }))
  const add = (): void => {
    const entry = normalizeBlockedEntry(text)
    if (!entry.ok) return setProblem(entry.reason)
    setProblem(null)
    if (hosts.includes(entry.host)) return setText('')
    void onChange([...hosts, entry.host]).then(() => setText(''))
  }
  return (
    <div className="card">
      <h3>{t(`browser.${name}.title`)}</h3>
      <p className="muted small">{t(`browser.${name}.hint`)}</p>
      <div className="row wrap">
        {hosts.length === 0 && <span className="muted small">{t(`browser.${name}.empty`)}</span>}
        {hosts.map((host) => (
          <span key={host} className="badge">
            {host}{' '}
            <button className="icon-button" title={removeLabel(host)} aria-label={removeLabel(host)} onClick={() => void onChange(hosts.filter((h) => h !== host))}>
              <Icon icon={X} size={12} />
            </button>
          </span>
        ))}
      </div>
      <div className="row">
        <input
          className="grow"
          placeholder={t('browser.blocked.placeholder')}
          value={text}
          onChange={(e) => {
            setText(e.target.value)
            setProblem(null)
          }}
          onKeyDown={(e) => e.key === 'Enter' && add()}
        />
        <button className="ghost" onClick={add} disabled={!text.trim()}>
          {t(`browser.${name}.add`)}
        </button>
      </div>
      {problem && <p className="text-danger small">{t(problem === 'not-a-host' ? 'browser.entry.notAHost' : `browser.entry.${problem}`)}</p>}
    </div>
  )
}
