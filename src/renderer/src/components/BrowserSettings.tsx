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
      <HostList name="blocked" hosts={config.blocked} onChange={(hosts) => save({ blocked: hosts })} />
      <HostList name="allowed" hosts={config.allowed} onChange={(hosts) => save({ allowed: hosts })} />
    </>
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
