import { CalendarDays, Plus, RefreshCw, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { CALENDAR_COLOR_TOKEN } from '../../../shared/calendar/colors'
import { CALENDAR_COLORS, type CalendarAddError, type CalendarColor, type CalendarView } from '../../../shared/calendar/types'
import { PROVIDER_NAMES } from '../../../shared/defaults'
import type { InitiativeStatusView } from '../../../shared/initiative/status'
import type { PublicSettings } from '../../../shared/types'
import { useT } from '../i18n/useT'
import { request } from '../lib/coordinator'
import { Icon } from '../umbra/Icon'
import type { GoogleAccount } from '../../../shared/calendar/google/types'
import { GoogleSetup } from './GoogleSetup'

const ERROR_KEY = {
  'not-url': 'calendar.error.notUrl',
  'not-https': 'calendar.error.notHttps',
  'private-host': 'calendar.error.privateHost',
  'credentials-in-url': 'calendar.error.credentials',
  unreachable: 'calendar.error.unreachable',
  offline: 'calendar.error.offline',
  'not-a-calendar': 'calendar.error.notACalendar',
  'too-large': 'calendar.error.tooLarge',
  duplicate: 'calendar.error.duplicate',
  ceiling: 'calendar.error.ceiling',
  'no-secure-storage': 'calendar.error.noSecureStorage'
} as const satisfies Record<CalendarAddError, string>

const COLOR_LABEL = {
  accent: 'calendar.color.accent',
  warm: 'calendar.color.warm',
  success: 'calendar.color.success',
  warning: 'calendar.color.warning',
  danger: 'calendar.color.danger',
  neutral: 'calendar.color.neutral'
} as const satisfies Record<CalendarColor, string>

type AddReply = { ok: true; id: string; sessionOnly?: true } | { ok: false; error: CalendarAddError }

/** Settings → Calendars (spec 050 AC-1.8, AC-1.9, AC-2.1, AC-2.5, AC-5.6). The address is typed here once and never comes back. */
export function CalendarsSettings({ settings }: { settings: PublicSettings }): React.JSX.Element {
  const t = useT()
  const [views, setViews] = useState<CalendarView[]>([])
  const [adding, setAdding] = useState<{ replace?: string } | null>(null)
  const [provider, setProvider] = useState<string | null>(null)
  // Spec 053: the Google guide / sign-in card; `account` set means a reconnect of that account.
  const [google, setGoogle] = useState<{ account?: GoogleAccount } | null>(null)
  const accounts = settings.calendars.google.accounts
  const load = useCallback(() => void request<CalendarView[]>({ method: 'calendar.list' }).then(setViews).catch(() => setViews([])), [])
  useEffect(load, [load, settings.calendars])
  useEffect(() => {
    if (!settings.calendars.source) return
    void request<InitiativeStatusView>({ method: 'initiative.status' })
      .then((status) => setProvider(status.choice ? PROVIDER_NAMES[status.choice.provider] : null))
      .catch(() => setProvider(null))
  }, [settings.calendars.source, settings.providers])
  const update = (id: string, patch: { label?: string; color?: CalendarColor; enabled?: boolean }): void => void request({ method: 'calendar.update', id, ...patch }).then(load)

  return (
    <>
      <div className="card">
        <h3>{t('calendar.settings.title')}</h3>
        {views.length === 0 && (
          <div className="row">
            <Icon icon={CalendarDays} />
            <p className="muted">{t('calendar.empty')}</p>
          </div>
        )}
        {views.filter((view) => view.kind === 'ical').map((view) => (
          <CalendarRow key={view.id} view={view} onUpdate={(patch) => update(view.id, patch)} onReplace={() => setAdding({ replace: view.id })} onRemove={() => void request({ method: 'calendar.remove', id: view.id }).then(load)} />
        ))}
        {!adding && !google && (
          <div className="row">
            <button className="primary" onClick={() => setAdding({})}>
              <Icon icon={Plus} size="sm" /> {t('calendar.add')}
            </button>
            <button className="ghost" onClick={() => setGoogle({})}>
              <Icon icon={Plus} size="sm" /> {t('calendar.google.connect')}
            </button>
          </div>
        )}
      </div>
      {accounts.map((account) => (
        <GoogleAccountCard key={account.id} account={account} views={views.filter((view) => view.account === account.id)} onUpdate={update} onChange={load} onReconnect={(next) => setGoogle({ account: next })} onRemove={(id) => void request({ method: 'calendar.remove', id }).then(load)} />
      ))}
      {google && (
        <GoogleSetup
          key={google.account?.id ?? 'new'}
          clientSaved={!!settings.calendars.google.clientId}
          account={google.account}
          onSimpler={() => {
            setGoogle(null)
            setAdding({})
          }}
          onDone={() => {
            setGoogle(null)
            load()
          }}
        />
      )}
      {adding && (
        <AddCard
          replace={adding.replace}
          onDone={() => {
            setAdding(null)
            load()
          }}
          onCancel={() => setAdding(null)}
        />
      )}
      <div className="card">
        <label className="check touch-target">
          <input type="checkbox" checked={settings.calendars.source} onChange={(e) => void request({ method: 'calendar.setSource', on: e.target.checked })} />
          {t('calendar.settings.sourceSwitch')}
        </label>
        {settings.calendars.source && provider && <p className="muted small">{t('calendar.settings.sourceProviders', { provider })}</p>}
      </div>
    </>
  )
}

/** One signed-in Google account: its address, what it may do, its calendars with the usual switches, and the account actions (spec 053 AC-2.5, AC-2.6, AC-2.7, AC-3.1). */
function GoogleAccountCard({ account, views, onUpdate, onChange, onReconnect, onRemove }: { account: GoogleAccount; views: CalendarView[]; onUpdate(id: string, patch: { label?: string; color?: CalendarColor; enabled?: boolean }): void; onChange(): void; onReconnect(account: GoogleAccount): void; onRemove(id: string): void }): React.JSX.Element {
  const t = useT()
  const [note, setNote] = useState(false)
  const needs = views.some((view) => view.status === 'needs-reconnect')
  return (
    <div className="card">
      <div className="row space">
        <h3>{t('calendar.google.account.title', { address: account.address })}</h3>
        <span className="badge">{t(account.access === 'edit' ? 'calendar.google.account.readEdit' : 'calendar.google.account.readOnly')}</span>
      </div>
      {views.length === 0 && <p className="muted small">{t('calendar.google.account.noCalendars')}</p>}
      {views.map((view) => (
        <CalendarRow key={view.id} view={view} onUpdate={(patch) => onUpdate(view.id, patch)} onReplace={() => undefined} onRemove={() => onRemove(view.id)} />
      ))}
      {note && <p className="muted small">{t('calendar.google.account.offlineRevoke')}</p>}
      <div className="row">
        <button className="ghost small" onClick={() => void request({ method: 'calendar.google.refreshList', account: account.id }).then(onChange)}>
          <Icon icon={RefreshCw} size="sm" /> {t('calendar.google.account.refresh')}
        </button>
        {(needs || account.access === 'read') && (
          <button className="ghost small" onClick={() => onReconnect(account)}>
            {t(needs ? 'calendar.google.account.reconnect' : 'calendar.google.account.reconnectEdit')}
          </button>
        )}
        <button
          className="danger small"
          onClick={() =>
            void request<{ ok: boolean; revoked?: string }>({ method: 'calendar.google.disconnect', account: account.id }).then((reply) => {
              setNote(reply.revoked === 'local-only')
              onChange()
            })
          }
        >
          <Icon icon={Trash2} size="sm" /> {t('calendar.google.account.disconnect')}
        </button>
      </div>
    </div>
  )
}

function CalendarRow({ view, onUpdate, onReplace, onRemove }: { view: CalendarView; onUpdate(patch: { label?: string; color?: CalendarColor; enabled?: boolean }): void; onReplace(): void; onRemove(): void }): React.JSX.Element {
  const t = useT()
  const [label, setLabel] = useState(view.label)
  useEffect(() => setLabel(view.label), [view.label])
  return (
    <div className="calendar-row">
      <div className="row space">
        <label className="field">
          <span>{t('calendar.label')}</span>
          <input value={label} maxLength={80} onChange={(e) => setLabel(e.target.value)} onBlur={() => (label.trim() && label !== view.label ? onUpdate({ label }) : setLabel(view.label))} />
        </label>
        <span className={`badge ${view.status === 'ok' ? 'ok' : view.status === 'error' || view.status === 'needs-reconnect' ? 'danger' : ''}`} role="status">
          {t(`calendar.status.${view.status}`)}
        </span>
        {view.readOnly && <span className="badge">{t('calendar.readOnly')}</span>}
      </div>
      <div className="row" role="radiogroup" aria-label={t('calendar.color')}>
        {CALENDAR_COLORS.map((color) => (
          <button key={color} type="button" role="radio" aria-checked={view.color === color} aria-label={t(COLOR_LABEL[color])} className={`calendar-swatch${view.color === color ? ' selected' : ''}`} onClick={() => onUpdate({ color })}>
            <span style={{ background: CALENDAR_COLOR_TOKEN[color] }} />
          </button>
        ))}
      </div>
      <label className="check touch-target">
        <input type="checkbox" role="switch" checked={view.enabled} onChange={(e) => onUpdate({ enabled: e.target.checked })} />
        {t('calendar.enabled')}
      </label>
      <div className="row">
        {view.kind === 'ical' && (
          <button className="ghost small" onClick={onReplace}>
            {t('calendar.replaceAddress')}
          </button>
        )}
        <button className="danger small" onClick={onRemove}>
          <Icon icon={Trash2} size="sm" /> {t('calendar.remove')}
        </button>
      </div>
    </div>
  )
}

/** The help comes before the field (AC-1.8): what it is, that it is read-only and private, and the numbered steps. */
function AddCard({ replace, onDone, onCancel }: { replace?: string; onDone(): void; onCancel(): void }): React.JSX.Element {
  const t = useT()
  const [address, setAddress] = useState('')
  const [label, setLabel] = useState('')
  const [error, setError] = useState<CalendarAddError | null>(null)
  const [notice, setNotice] = useState(false)
  const [busy, setBusy] = useState(false)
  const submit = async (): Promise<void> => {
    setBusy(true)
    setError(null)
    const body: Parameters<typeof request>[0] = replace ? { method: 'calendar.replaceAddress', id: replace, address } : { method: 'calendar.add', address, ...(label.trim() ? { label } : {}) }
    const reply = (await request(body)) as AddReply
    setBusy(false)
    if (!reply.ok) return setError(reply.error)
    setAddress('')
    if (reply.sessionOnly) return setNotice(true)
    onDone()
  }
  return (
    <div className="card">
      <h3>{t('calendar.add.ical')}</h3>
      <h4>{t('calendar.add.help.title')}</h4>
      <p className="muted small">{t('calendar.add.help.what')}</p>
      <p className="muted small">{t('calendar.add.help.careful')}</p>
      <ol className="muted small">
        {t('calendar.add.help.steps')
          .split('\n')
          .map((line) => line.replace(/^\d+\.\s*/, ''))
          .map((line) => (
            <li key={line}>{line}</li>
          ))}
      </ol>
      <label className="field">
        <span>{t('calendar.add.address')}</span>
        <input type="password" autoComplete="off" value={address} onChange={(e) => setAddress(e.target.value)} />
      </label>
      {!replace && (
        <label className="field">
          <span>{t('calendar.label')}</span>
          <input value={label} maxLength={80} onChange={(e) => setLabel(e.target.value)} />
        </label>
      )}
      {error && (
        <p className="text-danger small" role="alert">
          {t(ERROR_KEY[error])}
        </p>
      )}
      {notice && <p className="muted small">{t('calendar.error.noSecureStorage')}</p>}
      <div className="row">
        <button className="primary" disabled={busy || !address.trim()} aria-busy={busy} onClick={() => void submit()}>
          {t('calendar.add.confirm')}
        </button>
        <button className="ghost" onClick={notice ? onDone : onCancel}>
          {t('common.close')}
        </button>
      </div>
    </div>
  )
}
