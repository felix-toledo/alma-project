import { X } from 'lucide-react'
import { useState } from 'react'
import { addContact, CONTACT_BOUNDS, emptySpaceSettings } from '../../../shared/contacts/settings'
import { channelOf, type SpaceKey } from '../../../shared/contacts/space'
import type { PublicSettings } from '../../../shared/types'
import { useT } from '../i18n/useT'
import { request } from '../lib/coordinator'
import { Icon } from '../umbra/Icon'

interface Props {
  settings: PublicSettings
  space: SpaceKey
  onChange(patch: Partial<PublicSettings>): Promise<void>
  /** The owner's name and the summariser switch belong to the personal and Telegram cards only. */
  withGlobals?: boolean
}

/** Trusted contacts of one number (spec 043 AC-2.1): list, invite, block list, FAQ folder, daily cap and quiet window. Rules live in shared/contacts. */
export function ContactsCard({ settings, space, onChange, withGlobals }: Props): React.JSX.Element {
  const t = useT()
  const channel = channelOf(space)
  const current = settings.contacts.spaces[space] ?? emptySpaceSettings()
  const [name, setName] = useState('')
  const [number, setNumber] = useState('')
  const [problem, setProblem] = useState<'bad' | 'duplicate' | 'limit' | ''>('')
  const [code, setCode] = useState('')

  const save = (next: Partial<typeof current>): Promise<void> =>
    onChange({ contacts: { ...settings.contacts, spaces: { ...settings.contacts.spaces, [space]: { ...current, ...next } } } })

  const add = (): void => {
    const result = addContact(current, { name, raw: number }, channel, () => crypto.randomUUID())
    if (!result.ok) return setProblem(result.reason === 'duplicate' ? 'duplicate' : result.reason === 'limit' ? 'limit' : 'bad')
    setProblem('')
    void save({ contacts: result.space.contacts, blocked: result.space.blocked }).then(() => (setName(''), setNumber('')))
  }

  const quiet = current.quietWindow ?? { from: '22:00', to: '07:00' }

  return (
    <div className="card">
      <h3>{t('settings.contacts.title')}</h3>
      <p className="muted small">{t('settings.contacts.about')}</p>
      {withGlobals && (
        <label className="field">
          <span className="muted small">{t('settings.contacts.ownerName')}</span>
          <input value={settings.contacts.ownerName} maxLength={CONTACT_BOUNDS.nameMax} onChange={(e) => void onChange({ contacts: { ...settings.contacts, ownerName: e.target.value } })} />
        </label>
      )}
      <div className="row wrap">
        {current.contacts.map((c) => (
          <span key={c.id} className="badge">
            {c.name} · {c.handle}{' '}
            <button className="icon-button" title={t('common.remove')} onClick={() => void save({ contacts: current.contacts.filter((x) => x.id !== c.id) })}>
              <Icon icon={X} size={12} />
            </button>
            <button className="ghost small" onClick={() => void save({ contacts: current.contacts.filter((x) => x.id !== c.id), blocked: [...current.blocked, c.handle] })}>
              {t('settings.contacts.block')}
            </button>
          </span>
        ))}
      </div>
      <div className="row">
        <input className="grow" placeholder={t('settings.contacts.name')} value={name} maxLength={CONTACT_BOUNDS.nameMax} onChange={(e) => setName(e.target.value)} />
        {channel === 'whatsapp' ? (
          <input className="grow" placeholder={t('settings.contacts.number')} value={number} onChange={(e) => setNumber(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} />
        ) : (
          <button
            className="ghost"
            disabled={!name.trim()}
            onClick={() => void request<{ code: string }>({ method: 'contacts.invite', name: name.trim() }).then((r) => setCode(r.code))}
          >
            {t('settings.contacts.invite')}
          </button>
        )}
        {channel === 'whatsapp' && (
          <button className="primary" onClick={add} disabled={!name.trim() || !number.trim()}>
            {t('settings.contacts.add')}
          </button>
        )}
      </div>
      {problem && <p className="text-danger small">{t(`settings.contacts.${problem}`)}</p>}
      {code && <p className="small">{t('settings.contacts.invite.shown', { code })}</p>}
      {current.blocked.length > 0 && (
        <div className="row wrap">
          <span className="muted small">{t('settings.contacts.blocked')}</span>
          {current.blocked.map((handle) => (
            <span key={handle} className="badge">
              {handle}{' '}
              <button className="ghost small" onClick={() => void save({ blocked: current.blocked.filter((b) => b !== handle) })}>
                {t('settings.contacts.unblock')}
              </button>
            </span>
          ))}
        </div>
      )}
      <label className="field">
        <span className="muted small">{t('settings.contacts.faqFolder')}</span>
        <input value={current.faqFolder} onChange={(e) => void save({ faqFolder: e.target.value })} />
      </label>
      <label className="field">
        <span className="muted small">{t('settings.contacts.cap')}</span>
        <input type="number" min={CONTACT_BOUNDS.dailyCapUsd.min} max={CONTACT_BOUNDS.dailyCapUsd.max} step={0.1} value={current.dailyCapUsd} onChange={(e) => void save({ dailyCapUsd: Number(e.target.value) })} />
      </label>
      {channel === 'whatsapp' && (
        <div className="row">
          <label className="check">
            <input type="checkbox" checked={current.quietWindow !== null} onChange={(e) => void save({ quietWindow: e.target.checked ? quiet : null })} />
            {t('settings.contacts.quietWindow')}
          </label>
          {current.quietWindow && (
            <>
              <input type="time" value={quiet.from} onChange={(e) => e.target.value && void save({ quietWindow: { ...quiet, from: e.target.value } })} />
              <span className="muted small">{t('settings.contacts.quietTo')}</span>
              <input type="time" value={quiet.to} onChange={(e) => e.target.value && void save({ quietWindow: { ...quiet, to: e.target.value } })} />
            </>
          )}
        </div>
      )}
      {withGlobals && (
        <label className="check">
          <input type="checkbox" checked={settings.contacts.summariser} onChange={(e) => void onChange({ contacts: { ...settings.contacts, summariser: e.target.checked } })} />
          {t('settings.contacts.summariser')}
        </label>
      )}
    </div>
  )
}
