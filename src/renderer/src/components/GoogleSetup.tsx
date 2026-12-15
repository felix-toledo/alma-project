import { useState } from 'react'
import { GOOGLE_GUIDE, isClientId } from '../../../shared/calendar/google/wizard'
import type { ConnectError, GoogleAccess, GoogleAccount, GoogleCalendarChoice, SaveClientError } from '../../../shared/calendar/google/types'
import { useT } from '../i18n/useT'
import { request } from '../lib/coordinator'

type ConnectReply = { ok: true; account: GoogleAccount; calendars: GoogleCalendarChoice[]; sessionOnly?: true } | { ok: false; error: ConnectError }

const CLIENT_ERROR = { 'malformed-id': 'calendar.google.error.malformedId', 'empty-secret': 'calendar.google.error.emptySecret', 'no-secure-storage': 'calendar.google.error.noSecureStorage' } as const satisfies Record<SaveClientError, string>

/**
 * «Connect a Google account» (spec 053 group 1 and 2): the guide the first time (the simpler way first), then the access choice and
 * the sign-in, then the calendars to use. The client secret is typed here once and never comes back.
 */
export function GoogleSetup({ clientSaved, account, onSimpler, onDone }: { clientSaved: boolean; account?: GoogleAccount; onSimpler(): void; onDone(): void }): React.JSX.Element {
  const t = useT()
  // The guide's keys come from data (wizard.ts) and take no parameters.
  const g = (key: string): string => t(key as 'calendar.google.guide.intro')
  const [fullGuide, setFullGuide] = useState(false)
  const [editClient, setEditClient] = useState(false)
  const [clientId, setClientId] = useState('')
  const [secret, setSecret] = useState('')
  const [fieldError, setFieldError] = useState<SaveClientError | null>(null)
  const [access, setAccess] = useState<GoogleAccess>(account?.access ?? 'read')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<ConnectError | null>(null)
  const [choices, setChoices] = useState<{ account: GoogleAccount; calendars: GoogleCalendarChoice[]; sessionOnly: boolean } | null>(null)
  const [picked, setPicked] = useState<Set<string>>(new Set())

  const connect = async (): Promise<void> => {
    setBusy(true)
    setError(null)
    const reply: ConnectReply = await request(account ? { method: 'calendar.google.reconnect', account: account.id, access } : { method: 'calendar.google.connect', access })
    setBusy(false)
    if (!reply.ok) return setError(reply.error)
    setPicked(new Set(reply.calendars.filter((c) => c.primary || c.chosen).map((c) => c.remoteId)))
    setChoices({ account: reply.account, calendars: reply.calendars, sessionOnly: !!reply.sessionOnly })
  }

  const saveClient = async (): Promise<void> => {
    setFieldError(null)
    if (!isClientId(clientId)) return setFieldError('malformed-id')
    if (!secret.trim()) return setFieldError('empty-secret')
    setBusy(true)
    const reply: { ok: true } | { ok: false; error: SaveClientError } = await request({ method: 'calendar.google.saveClient', clientId, clientSecret: secret })
    setBusy(false)
    if (!reply.ok) return setFieldError(reply.error)
    setSecret('')
    setEditClient(false)
    await connect()
  }

  const confirmPicks = async (): Promise<void> => {
    if (!choices) return
    setBusy(true)
    await request({ method: 'calendar.google.choose', account: choices.account.id, picks: [...picked].map((remoteId) => ({ remoteId })) })
    setBusy(false)
    onDone()
  }

  if (choices) {
    return (
      <div className="card">
        <h3>{t('calendar.google.account.title', { address: choices.account.address })}</h3>
        <p className="muted small">{t('calendar.google.connect.pick')}</p>
        {choices.sessionOnly && <p className="muted small">{t('calendar.google.connect.error.no-secure-storage')}</p>}
        {choices.calendars.map((calendar) => (
          <label key={calendar.remoteId} className="check touch-target">
            <input
              type="checkbox"
              checked={picked.has(calendar.remoteId)}
              onChange={(e) => setPicked((set) => (e.target.checked ? new Set(set).add(calendar.remoteId) : new Set([...set].filter((id) => id !== calendar.remoteId))))}
            />
            {calendar.name}
          </label>
        ))}
        <div className="row">
          <button className="primary" disabled={busy} aria-busy={busy} onClick={() => void confirmPicks()}>
            {t('calendar.google.connect.pickConfirm')}
          </button>
        </div>
      </div>
    )
  }

  const heading = account ? t('calendar.google.account.title', { address: account.address }) : t('calendar.google.connect')
  const needsFields = !clientSaved || editClient
  // The first screen: why, the simpler way and the choice to go on (AC-1.2). The steps appear only after that.
  if (needsFields && !fullGuide) {
    return (
      <div className="card">
        <h3>{t('calendar.google.guide.title')}</h3>
        <p className="muted small">{g(GOOGLE_GUIDE.intro)}</p>
        <p className="small">{g(GOOGLE_GUIDE.simplerWay)}</p>
        <div className="row">
          <button className="primary" onClick={onSimpler}>
            {t('calendar.google.guide.simplerWayButton')}
          </button>
          <button className="ghost" onClick={() => setFullGuide(true)}>
            {t('calendar.google.guide.continue')}
          </button>
          <button className="ghost" onClick={onDone}>
            {t('common.close')}
          </button>
        </div>
      </div>
    )
  }

  if (needsFields) {
    return (
      <div className="card">
        <h3>{t('calendar.google.guide.title')}</h3>
        <ol className="small">
          {GOOGLE_GUIDE.steps.map((step) => (
            <li key={step.title}>
              <strong>{g(step.title)}</strong>
              <div>{g(step.do)}</div>
              <div className="muted">{g(step.next)}</div>
            </li>
          ))}
        </ol>
        <label className="field">
          <span>{t('calendar.google.clientId')}</span>
          <input autoComplete="off" value={clientId} onChange={(e) => setClientId(e.target.value)} />
        </label>
        <label className="field">
          <span>{t('calendar.google.clientSecret')}</span>
          <input type="password" autoComplete="off" value={secret} onChange={(e) => setSecret(e.target.value)} />
        </label>
        {fieldError && (
          <p className="text-danger small" role="alert">
            {t(CLIENT_ERROR[fieldError])}
          </p>
        )}
        {error && (
          <p className="text-danger small" role="alert">
            {t(`calendar.google.connect.error.${error}`)}
          </p>
        )}
        <div className="row">
          <button className="primary" disabled={busy || !clientId.trim() || !secret.trim()} aria-busy={busy} onClick={() => void saveClient()}>
            {t('calendar.google.continue')}
          </button>
          <button className="ghost" onClick={clientSaved ? () => setEditClient(false) : onDone}>
            {t('common.close')}
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="card">
      <h3>{heading}</h3>
      <div role="radiogroup" aria-label={t('calendar.google.connect')}>
        {(['read', 'edit'] as const).map((value) => (
          <label key={value} className="check touch-target">
            <input type="radio" checked={access === value} onChange={() => setAccess(value)} />
            <span>
              {t(value === 'read' ? 'calendar.google.connect.readOnly' : 'calendar.google.connect.readEdit')}
              <span className="muted small"> {t(value === 'read' ? 'calendar.google.connect.readOnlyHint' : 'calendar.google.connect.readEditHint')}</span>
            </span>
          </label>
        ))}
      </div>
      {error && (
        <p className="text-danger small" role="alert">
          {t(`calendar.google.connect.error.${error}`)}
        </p>
      )}
      {busy && <p className="muted small">{t('calendar.google.connect.waiting')}</p>}
      <div className="row">
        <button className="primary" disabled={busy} aria-busy={busy} onClick={() => void connect()}>
          {t('calendar.google.connect.start')}
        </button>
        {busy && (
          <button className="ghost" onClick={() => void request({ method: 'calendar.google.cancel' })}>
            {t('calendar.google.connect.cancel')}
          </button>
        )}
        <button
          className="ghost"
          onClick={() => {
            setEditClient(true)
            setFullGuide(true)
          }}
        >
          {t('calendar.google.changeClient')}
        </button>
        <button className="ghost" onClick={onDone}>
          {t('common.close')}
        </button>
      </div>
    </div>
  )
}
