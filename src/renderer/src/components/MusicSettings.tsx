import { Monitor, Music } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { MediaStatus, SpotifyConnectError, SpotifyStatus } from '../../../shared/spotify/types'
import { connectErrorKey, musicTabView } from '../../../shared/spotify/view'
import { SPOTIFY_GUIDE } from '../../../shared/spotify/wizard'
import { useT } from '../i18n/useT'
import { request } from '../lib/coordinator'
import { Icon } from '../umbra/Icon'

type ConnectReply = { ok: true; displayName: string; sessionOnly?: true } | { ok: false; error: SpotifyConnectError }
type SaveReply = { ok: true; tokensCleared: boolean } | { ok: false; error: 'malformed-id' }

/** The Music tab of Settings (spec 046 AC-2.1, AC-2.2, AC-2.3, AC-2.6, AC-2.9): every decision comes from `musicTabView`; this only draws and asks. */
export function MusicSettings(): React.JSX.Element {
  const t = useT()
  // The guide's keys come from data (wizard.ts) and take no parameters.
  const g = (key: string): string => t(key as 'settings.music.guide.intro')
  const [status, setStatus] = useState<SpotifyStatus>()
  const [clientId, setClientId] = useState('')
  const [fieldError, setFieldError] = useState(false)
  const [cleared, setCleared] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<SpotifyConnectError | null>(null)
  const load = useCallback(() => void request<SpotifyStatus>({ method: 'spotify.status' }).then(setStatus).catch(() => setStatus(undefined)), [])
  useEffect(load, [load])
  const [media, setMedia] = useState<MediaStatus>()
  useEffect(() => void request<MediaStatus>({ method: 'media.status' }).then(setMedia).catch(() => setMedia({ failed: true })), [])
  const view = musicTabView(status, media)
  // Leaving the tab while the browser login waits would leave the fixed port taken until the timeout.
  const busyRef = useRef(false)
  useEffect(
    () => () => {
      if (busyRef.current) void request({ method: 'spotify.cancel' }).catch(() => undefined)
    },
    []
  )

  const saveClient = async (): Promise<void> => {
    setFieldError(false)
    try {
      const reply: SaveReply = await request({ method: 'spotify.saveClient', clientId })
      if (!reply.ok) return setFieldError(true)
      setClientId('')
      setCleared(reply.tokensCleared)
      setError(null)
      load()
    } catch {
      setFieldError(true)
    }
  }

  const connect = async (): Promise<void> => {
    busyRef.current = true
    setBusy(true)
    setError(null)
    setCleared(false)
    try {
      const reply: ConnectReply = await request({ method: 'spotify.connect' })
      if (!reply.ok) setError(reply.error)
    } catch {
      setError('error')
    } finally {
      busyRef.current = false
      setBusy(false)
      load()
    }
  }

  const disconnect = async (): Promise<void> => {
    try {
      await request({ method: 'spotify.disconnect' })
    } catch {
      setError('error')
    } finally {
      load()
    }
  }

  const clientBlock = (
    <>
      <label className="field">
        <span>{t('settings.music.clientId')}</span>
        <input autoComplete="off" value={clientId} onChange={(e) => setClientId(e.target.value)} />
      </label>
      {status?.clientSaved && <p className="muted small">{t('settings.music.clientSaved')}</p>}
      {fieldError && (
        <p className="text-danger small" role="alert">
          {t('settings.music.malformedId')}
        </p>
      )}
      <div className="row">
        <button type="button" className="ghost" disabled={!clientId.trim()} onClick={() => void saveClient()}>
          {t('settings.music.saveClient')}
        </button>
      </div>
    </>
  )

  return (
    <div className="card">
      <h3>
        <Icon icon={Music} size="sm" /> {t('settings.music.title')}
      </h3>
      {view.session && (
        <p className="muted small">
          <Icon icon={Monitor} size="sm" /> <strong>{t('settings.music.session.title')}</strong> {t(view.session.key as 'settings.music.session.playing', { app: view.session.params?.app ?? '' })}
        </p>
      )}
      {view.connected ? (
        <>
          <p>{view.displayName ? t('settings.music.connectedAs', { name: view.displayName }) : t('settings.music.connected')}</p>
          <p className="muted small">{t('settings.music.removeAccess')}</p>
          {view.sessionOnlyWarning && <p className="muted small">{t('settings.music.sessionOnly')}</p>}
          {clientBlock}
          <div className="row">
            <button type="button" className="ghost" onClick={() => void disconnect()}>
              {t('settings.music.disconnect')}
            </button>
          </div>
        </>
      ) : (
        <>
          {view.showGuide && (
            <>
              <p className="muted small">{g(SPOTIFY_GUIDE.intro)}</p>
              <ol className="small">
                {SPOTIFY_GUIDE.steps.map((step) => (
                  <li key={step.title}>
                    <strong>{g(step.title)}</strong>
                    <div>{g(step.text)}</div>
                  </li>
                ))}
              </ol>
              <label className="field">
                <span>{t('settings.music.redirectUri')}</span>
                <input readOnly value={view.redirectUri} onFocus={(e) => e.currentTarget.select()} />
              </label>
            </>
          )}
          {clientBlock}
          {cleared && <p className="muted small">{t('settings.music.clientChanged')}</p>}
          {view.needClientId && <p className="muted small">{t(view.needClientId as 'settings.music.needClientId')}</p>}
          {error && (
            <p className="text-danger small" role="alert">
              {t(connectErrorKey(error) as 'settings.music.error')}
            </p>
          )}
          {busy && <p className="muted small">{t('settings.music.waiting')}</p>}
          <div className="row">
            <button type="button" className="primary" disabled={view.connectDisabled || busy} aria-busy={busy} onClick={() => void connect()}>
              {t('settings.music.connect')}
            </button>
            {busy && (
              <button type="button" className="ghost" onClick={() => void request({ method: 'spotify.cancel' })}>
                {t('settings.music.cancel')}
              </button>
            )}
          </div>
        </>
      )}
    </div>
  )
}
