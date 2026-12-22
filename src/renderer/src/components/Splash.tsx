import { useEffect, useState } from 'react'
import { useT } from '../i18n/useT'
import { playStartup } from '../umbra/useUISound'
import { Logo } from './Logo'

const MIN_MS = 2800 // long enough for the chime and the logo animation to play out
const CAP_MS = 20000 // never trap the user behind a coordinator that does not answer
const FADE_MS = 700
const BOKEH = Array.from({ length: 14 }, (_, i) => i)

/** The console-style boot screen: covers the app until its settings and conversations are loaded (and the chime has played). */
export function Splash({ ready }: { ready: boolean }): React.JSX.Element | null {
  const t = useT()
  const [minPassed, setMinPassed] = useState(false)
  const [forced, setForced] = useState(false)
  const [gone, setGone] = useState(false)
  const [pct, setPct] = useState(0)
  const leaving = (ready && minPassed) || forced

  useEffect(() => {
    // A start hidden in the tray (launch at login) stays silent.
    if (document.visibilityState === 'visible') playStartup()
    const a = window.setTimeout(() => setMinPassed(true), MIN_MS)
    const b = window.setTimeout(() => setForced(true), CAP_MS)
    return () => (window.clearTimeout(a), window.clearTimeout(b))
  }, [])

  useEffect(() => {
    const id = window.setInterval(() => setPct((p) => p + ((leaving ? 100 : 92) - p) * (leaving ? 0.35 : 0.04)), 50)
    return () => window.clearInterval(id)
  }, [leaving])

  useEffect(() => {
    if (!leaving) return
    const id = window.setTimeout(() => setGone(true), FADE_MS)
    return () => window.clearTimeout(id)
  }, [leaving])

  if (gone) return null
  return (
    <div className={`splash${leaving ? ' splash-out' : ''}`} role="status" aria-label={t('common.appName')}>
      <div className="splash-bokeh" aria-hidden="true">
        {BOKEH.map((i) => (
          <span key={i} style={{ left: `${(i * 37) % 100}%`, animationDelay: `${(i % 7) * -1.3}s`, animationDuration: `${9 + (i % 5) * 2}s`, width: 6 + (i % 4) * 5, height: 6 + (i % 4) * 5 }} />
        ))}
      </div>
      <div className="splash-mark">
        <span className="splash-ring" />
        <span className="splash-ring splash-ring-2" />
        <Logo size={112} />
      </div>
      <div className="splash-word">{t('common.appName')}</div>
      <div className="splash-bar"><i style={{ width: `${pct}%` }} /></div>
      <div className="splash-pct">{Math.round(pct)}%</div>
    </div>
  )
}
