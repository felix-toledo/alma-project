import { useEffect, useRef, useState } from 'react'
import type { RobotCostume, RobotLook, RobotMood } from '../../../shared/robot'
import { createRobotScene, type RobotScene } from './scene'

/** Alma's 3D robot on a transparent canvas; the scene is built once and only its look and mood change. */
export function AlmaRobot({ look, mood, costume, label }: { look: RobotLook; mood: RobotMood; costume: RobotCostume; label: string }): React.JSX.Element | null {
  const canvas = useRef<HTMLCanvasElement>(null)
  const scene = useRef<RobotScene | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    if (!canvas.current) return
    const s = createRobotScene(canvas.current, look)
    if (!s) {
      setFailed(true)
      return
    }
    scene.current = s
    return () => {
      s.dispose()
      scene.current = null
    }
  }, [])

  useEffect(() => scene.current?.setLook(look), [look])
  useEffect(() => scene.current?.setState(mood, costume), [mood, costume])

  if (failed) return null
  return <canvas ref={canvas} className="alma-robot-canvas" role="img" aria-label={label} />
}
