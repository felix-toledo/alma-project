import { Gauge } from 'lucide-react'
import { useT } from '../i18n/useT'
import { setPerformance, usePerformance } from '../lib/performance'
import { Icon } from '../umbra/Icon'

/** Settings tab "Rendimiento": one switch that makes Alma light on an older PC (075). */
export function PerformanceSettings(): React.JSX.Element {
  const t = useT()
  const on = usePerformance()
  return (
    <div className="card">
      <h3>{t('performance.title')}</h3>
      <div className="setting-row">
        <Icon icon={Gauge} size="sm" className="setting-icon" />
        <div className="grow">
          <div>{t('performance.optimize.label')}</div>
          <div className="muted small">{t('performance.optimize.hint')}</div>
        </div>
        <button type="button" role="switch" aria-checked={on} aria-label={t('performance.optimize.label')} className="switch" onClick={() => setPerformance(!on)}>
          <span className="switch-knob" />
        </button>
      </div>
    </div>
  )
}
