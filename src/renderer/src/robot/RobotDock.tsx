import { useEffect, useRef, useState } from 'react'
import { QUIET_ACTIVITY, type RobotActivity, robotState, trackActivity } from '../../../shared/robot'
import type { VoiceState } from '../../../shared/types'
import { useT } from '../i18n/useT'
import { onEvent } from '../lib/coordinator'
import { AlmaRobot } from './AlmaRobot'
import { useRobotLook } from './useRobotLook'
import './robot.css'

/** Floating robot in a corner of the window that acts out what Alma is doing. */
export function RobotDock({ voice, running }: { voice: VoiceState; running: boolean }): React.JSX.Element | null {
  const t = useT()
  const look = useRobotLook()
  const activity = useRef<RobotActivity>(QUIET_ACTIVITY)
  const [now, setNow] = useState(() => Date.now())

  useEffect(
    () =>
      onEvent((event) => {
        const next = trackActivity(activity.current, event, Date.now())
        if (next !== activity.current) {
          activity.current = next
          setNow(Date.now())
        }
      }),
    []
  )
  // The signs fade with time (writing stops, the outfit comes off), so the state is re-read a few times a second.
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 400)
    return () => window.clearInterval(id)
  }, [])

  if (!look.visible) return null
  const { mood, costume } = robotState(voice, running, activity.current, now)
  return (
    <div className={`robot-dock ${look.corner} ${look.size}`}>
      <AlmaRobot look={look} mood={mood} costume={costume} label={t(`ambience.robot.mood.${mood}`)} />
    </div>
  )
}
