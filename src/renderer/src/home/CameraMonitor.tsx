// Monitor: every camera of the house on one wall, like a security screen. A click enlarges one; the others stay
// in a strip beside it. Each camera is opened once at a time, because cheap cameras serve few video connections.
import { ChevronLeft, ChevronRight, Expand, LayoutGrid, Minimize, RotateCw, ScanSearch, VideoOff } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { needsFindShortcut } from '../../../shared/camera-find'
import { cameraStreamUrl, monitorColumns, type MonitorTile, stepTile } from '../../../shared/camera-monitor'
import { useT } from '../i18n/useT'
import { Icon } from '../umbra/Icon'

function Feed({ tile, baseUrl, index, big, onOpen }: { tile: MonitorTile; baseUrl?: string; index: number; big?: boolean; onOpen?: () => void }): React.JSX.Element {
  const t = useT()
  const [retry, setRetry] = useState(0)
  const [lost, setLost] = useState(false)
  const src = tile.available ? cameraStreamUrl(baseUrl, tile.picture, retry) : null
  const label = t('home.monitor.cam', { n: String(index + 1).padStart(2, '0') })
  return (
    <div className={`cam-feed${big ? ' big' : ''}`}>
      {src && !lost ? (
        <img src={src} alt={t('home.camera.alt', { name: tile.name })} onError={() => setLost(true)} />
      ) : (
        <div className="cam-nosignal">
          <Icon icon={VideoOff} size="md" />
          <span>{tile.available ? t('home.monitor.noSignal') : t('home.monitor.offline')}</span>
          {tile.available && (
            <button type="button" className="ghost small" onClick={(e) => (e.stopPropagation(), setLost(false), setRetry(retry + 1))}>
              <Icon icon={RotateCw} size={14} /> {t('home.monitor.retry')}
            </button>
          )}
        </div>
      )}
      <div className="cam-label">
        <span className={`cam-rec${src && !lost ? ' on' : ''}`} />
        <b>{label}</b> · {tile.name}
      </div>
      <div className="cam-room">{tile.room}</div>
      {onOpen && <button type="button" className="cam-hit" aria-label={t('home.monitor.open', { name: tile.name })} onClick={onOpen} />}
    </div>
  )
}

function Clock(): React.JSX.Element {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000)
    return () => window.clearInterval(id)
  }, [])
  const pad = (n: number): string => String(n).padStart(2, '0')
  return (
    <span className="cam-clock">
      {now.getFullYear()}-{pad(now.getMonth() + 1)}-{pad(now.getDate())} {pad(now.getHours())}:{pad(now.getMinutes())}:{pad(now.getSeconds())}
    </span>
  )
}

export function CameraMonitor({ tiles, baseUrl, onFind }: { tiles: MonitorTile[]; baseUrl?: string; onFind?: () => void }): React.JSX.Element {
  const t = useT()
  const wall = useRef<HTMLDivElement>(null)
  const [focus, setFocus] = useState<string | null>(null)
  const [full, setFull] = useState(false)
  const focused = tiles.find((x) => x.id === focus) ?? null

  useEffect(() => {
    const onChange = (): void => setFull(document.fullscreenElement === wall.current)
    document.addEventListener('fullscreenchange', onChange)
    return () => document.removeEventListener('fullscreenchange', onChange)
  }, [])
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (!focus) return
      if (e.key === 'ArrowRight') setFocus(stepTile(tiles, focus, 1))
      else if (e.key === 'ArrowLeft') setFocus(stepTile(tiles, focus, -1))
      else if (e.key === 'Escape' && !document.fullscreenElement) setFocus(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [focus, tiles])

  const toggleFull = (): void => {
    if (document.fullscreenElement) void document.exitFullscreen()
    else void wall.current?.requestFullscreen().catch(() => setFull(false))
  }

  if (tiles.length === 0) {
    return (
      <div className="card cam-empty">
        <Icon icon={VideoOff} size="lg" />
        <h3>{t('home.monitor.none')}</h3>
        <p className="muted">{t('home.monitor.noneHint')}</p>
      </div>
    )
  }
  const online = tiles.filter((x) => x.available).length
  const index = (id: string): number => tiles.findIndex((x) => x.id === id)
  return (
    <div ref={wall} className={`cam-wall${full ? ' full' : ''}`}>
      <div className="cam-bar">
        <span className="muted small">{t('home.monitor.count', { count: tiles.length, online })}</span>
        <div className="row">
          {onFind && needsFindShortcut(tiles) && (
            <button type="button" className="ghost small" onClick={onFind}>
              <Icon icon={ScanSearch} size={14} /> {t('home.find.shortcut')}
            </button>
          )}
          <Clock />
          {focused && (
            <>
              <button type="button" className="icon-button" title={t('home.monitor.prev')} onClick={() => setFocus(stepTile(tiles, focused.id, -1))}>
                <Icon icon={ChevronLeft} size="sm" />
              </button>
              <button type="button" className="icon-button" title={t('home.monitor.next')} onClick={() => setFocus(stepTile(tiles, focused.id, 1))}>
                <Icon icon={ChevronRight} size="sm" />
              </button>
              <button type="button" className="ghost small" onClick={() => setFocus(null)}>
                <Icon icon={LayoutGrid} size={14} /> {t('home.monitor.grid')}
              </button>
            </>
          )}
          <button type="button" className="ghost small" onClick={toggleFull}>
            <Icon icon={full ? Minimize : Expand} size={14} /> {full ? t('home.monitor.exitFull') : t('home.monitor.full')}
          </button>
        </div>
      </div>
      {focused ? (
        <div className="cam-focus">
          <Feed key={focused.id} tile={focused} baseUrl={baseUrl} index={index(focused.id)} big />
          {tiles.length > 1 && (
            <div className="cam-strip">
              {tiles
                .filter((x) => x.id !== focused.id)
                .map((x) => (
                  <Feed key={x.id} tile={x} baseUrl={baseUrl} index={index(x.id)} onOpen={() => setFocus(x.id)} />
                ))}
            </div>
          )}
        </div>
      ) : (
        <div className="cam-grid" style={{ gridTemplateColumns: `repeat(${monitorColumns(tiles.length)}, minmax(0, 1fr))` }}>
          {tiles.map((x, i) => (
            <Feed key={x.id} tile={x} baseUrl={baseUrl} index={i} onOpen={() => setFocus(x.id)} />
          ))}
        </div>
      )}
    </div>
  )
}
