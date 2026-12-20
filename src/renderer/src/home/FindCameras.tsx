// Finding the cameras that moved after a power cut (spec 080): the search runs when this opens, shows where each camera is,
// and nothing changes until the person presses «Actualizar» (BR-7), which moves them all in one restart of the house.
import { Loader2, RotateCw, X } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import type { FoundCamera } from '../../../shared/camera-find'
import { useT } from '../i18n/useT'
import { request } from '../lib/coordinator'
import { Icon } from '../umbra/Icon'

type Moved = { moved: { name: string; old: string | null; address: string }[]; back: { name: string; address: string }[] }

export function FindCameras({ onClose }: { onClose(): void }): React.JSX.Element {
  const t = useT()
  const [found, setFound] = useState<FoundCamera[] | null>(null)
  const [busy, setBusy] = useState<'search' | 'move' | null>('search')
  const [error, setError] = useState('')
  const [done, setDone] = useState<Moved | null>(null)

  const search = useCallback(async (): Promise<void> => {
    setBusy('search')
    setError('')
    setDone(null)
    try {
      setFound(await request<FoundCamera[]>({ method: 'home.cameras.find' }))
    } catch (failure) {
      setError((failure as Error).message)
    } finally {
      setBusy(null)
    }
  }, [])

  useEffect(() => {
    void search()
  }, [search])

  const moves = (found ?? []).flatMap((f) => (f.state.kind === 'moved' ? [{ deviceId: f.deviceId, address: f.state.address }] : []))

  const update = async (): Promise<void> => {
    setBusy('move')
    setError('')
    try {
      setDone(await request<Moved>({ method: 'home.cameras.move', cameras: moves }))
      setFound(null)
    } catch (failure) {
      setError((failure as Error).message)
    } finally {
      setBusy(null)
    }
  }

  const stateText = (f: FoundCamera): string => {
    switch (f.state.kind) {
      case 'same':
        return t('home.find.same', { address: f.state.address })
      case 'moved':
        return t('home.find.moved', { address: f.state.address })
      case 'refused':
        return t('home.find.refused')
      case 'noMac':
        return t('home.find.noMac')
      default:
        return t('home.find.notFound')
    }
  }

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && busy !== 'move' && onClose()}>
      <div className="modal" role="dialog" aria-label={t('home.find.title')} aria-busy={busy !== null}>
        <header className="modal-header">
          <h2>{t('home.find.title')}</h2>
          <button type="button" className="icon-button" onClick={onClose} disabled={busy === 'move'} title={t('home.find.close')}>
            <Icon icon={X} size="sm" />
          </button>
        </header>
        <div className="modal-body">
          {busy && (
            <p className="muted" role="status">
              <Icon icon={Loader2} size={14} className="spin" /> {busy === 'search' ? t('home.find.searching') : t('home.find.updating')}
            </p>
          )}
          {found && !busy && (
            <ul className="find-cameras">
              {found.map((f) => (
                <li key={f.deviceId} className={`find-camera ${f.state.kind}`}>
                  <b>{f.name}</b>
                  <span className={f.state.kind === 'moved' ? '' : 'muted'}>{stateText(f)}</span>
                </li>
              ))}
            </ul>
          )}
          {found && !busy && !found.length && <p className="muted">{t('tool.home.find.noCameras')}</p>}
          {found && !busy && found.length > 0 && !moves.length && <p className="muted small">{t('home.find.nothing')}</p>}
          {done && (
            <div role="status">
              {done.moved.length > 0 && <p>{t('home.find.done', { count: done.moved.length })}</p>}
              {done.back.map((b) => (
                <p key={b.name} className="small text-danger">
                  {t('home.find.back', { name: b.name })}
                </p>
              ))}
            </div>
          )}
          {error && <p className="small text-danger">{error}</p>}
          {moves.length > 0 && !busy && <p className="muted small">{t('home.find.restart')}</p>}
          <div className="row gap">
            {moves.length > 0 && !busy && (
              <button type="button" className="primary" onClick={() => void update()}>
                {t('home.find.update')}
              </button>
            )}
            {!busy && (
              <button type="button" className="ghost" onClick={() => void search()}>
                <Icon icon={RotateCw} size={14} /> {t('home.find.again')}
              </button>
            )}
            <button type="button" className="ghost" onClick={onClose} disabled={busy === 'move'}>
              {t('home.find.close')}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
