import { Bot, Glasses, HardHat, Heart, Radio, Shirt, Smile, Sparkles, Wind } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { ROBOT_DEFAULT, ROBOT_PRESETS, presetLook, type RobotCorner, type RobotHat, type RobotLook, type RobotNeck, type RobotSize } from '../../../shared/robot'
import { useT } from '../i18n/useT'
import { Icon } from '../umbra/Icon'
import { setRobotLook, useRobotLook } from './useRobotLook'
import './robot.css'

type Flag = 'visible' | 'costumes' | 'jacket' | 'glasses' | 'showHalo' | 'wings' | 'antenna' | 'cheeks' | 'heart'
type Paint = 'body' | 'accent' | 'light' | 'halo' | 'cloth'

const FLAGS: { key: Flag; icon: LucideIcon }[] = [
  { key: 'jacket', icon: Shirt },
  { key: 'glasses', icon: Glasses },
  { key: 'showHalo', icon: Sparkles },
  { key: 'wings', icon: Wind },
  { key: 'antenna', icon: Radio },
  { key: 'cheeks', icon: Smile },
  { key: 'heart', icon: Heart }
]
const PAINTS: Paint[] = ['body', 'accent', 'light', 'halo', 'cloth']
const HATS: RobotHat[] = ['none', 'cap', 'tophat', 'crown', 'bow']
const NECKS: RobotNeck[] = ['none', 'scarf', 'bowtie']
const CORNERS: RobotCorner[] = ['bottom-right', 'bottom-left', 'top-right', 'top-left']
const SIZES: RobotSize[] = ['small', 'medium', 'large']

/** Settings card (Ambience tab): colors, clothes and accessories of Alma's robot, applied live. */
export function RobotSettings(): React.JSX.Element {
  const t = useT()
  const look = useRobotLook()
  const change = (patch: Partial<RobotLook>): void => setRobotLook({ ...look, ...patch })
  const row = (key: Flag, icon: LucideIcon): React.JSX.Element => {
    const label = t(`ambience.robot.${key}`)
    return (
      <div className="setting-row" key={key}>
        <Icon icon={icon} size="sm" className="setting-icon" />
        <div className="grow">{label}</div>
        <button type="button" role="switch" aria-checked={look[key]} aria-label={label} className="switch" onClick={() => change({ [key]: !look[key] })}>
          <span className="switch-knob" />
        </button>
      </div>
    )
  }
  return (
    <div className="card">
      <h3>{t('ambience.robot.title')}</h3>
      <div className="setting-row">
        <Icon icon={Bot} size="sm" className="setting-icon" />
        <div className="grow">
          <div>{t('ambience.robot.visible')}</div>
          <div className="muted small">{t('ambience.robot.visible.hint')}</div>
        </div>
        <button type="button" role="switch" aria-checked={look.visible} aria-label={t('ambience.robot.visible')} className="switch" onClick={() => change({ visible: !look.visible })}>
          <span className="switch-knob" />
        </button>
      </div>
      <div className="setting-row">
        <Icon icon={HardHat} size="sm" className="setting-icon" />
        <div className="grow">
          <div>{t('ambience.robot.costumes')}</div>
          <div className="muted small">{t('ambience.robot.costumes.hint')}</div>
        </div>
        <button type="button" role="switch" aria-checked={look.costumes} aria-label={t('ambience.robot.costumes')} className="switch" onClick={() => change({ costumes: !look.costumes })}>
          <span className="switch-knob" />
        </button>
      </div>
      <div className="setting-row">
        <label className="grow">
          {t('ambience.robot.corner')}
          <select value={look.corner} onChange={(e) => change({ corner: e.target.value as RobotCorner })}>
            {CORNERS.map((c) => (
              <option key={c} value={c}>
                {t(`ambience.robot.corner.${c}`)}
              </option>
            ))}
          </select>
        </label>
        <label className="grow">
          {t('ambience.robot.size')}
          <select value={look.size} onChange={(e) => change({ size: e.target.value as RobotSize })}>
            {SIZES.map((s) => (
              <option key={s} value={s}>
                {t(`ambience.robot.size.${s}`)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="robot-presets">
        {ROBOT_PRESETS.map((p) => (
          <button key={p.id} type="button" onClick={() => setRobotLook(presetLook(p.id, look))}>
            {t(`ambience.robot.preset.${p.id}`)}
          </button>
        ))}
        <button type="button" onClick={() => setRobotLook({ ...ROBOT_DEFAULT, visible: look.visible, corner: look.corner, size: look.size })}>
          {t('ambience.robot.reset')}
        </button>
      </div>
      <div className="robot-colors">
        {PAINTS.map((p) => (
          <label key={p}>
            <span className="small">{t(`ambience.robot.color.${p}`)}</span>
            <input type="color" value={look[p]} onChange={(e) => change({ [p]: e.target.value })} />
          </label>
        ))}
      </div>
      <div className="setting-row">
        <label className="grow">
          {t('ambience.robot.hat')}
          <select value={look.hat} onChange={(e) => change({ hat: e.target.value as RobotHat })}>
            {HATS.map((h) => (
              <option key={h} value={h}>
                {t(`ambience.robot.hat.${h}`)}
              </option>
            ))}
          </select>
        </label>
        <label className="grow">
          {t('ambience.robot.neck')}
          <select value={look.neck} onChange={(e) => change({ neck: e.target.value as RobotNeck })}>
            {NECKS.map((n) => (
              <option key={n} value={n}>
                {t(`ambience.robot.neck.${n}`)}
              </option>
            ))}
          </select>
        </label>
      </div>
      {FLAGS.map((f) => row(f.key, f.icon))}
    </div>
  )
}
