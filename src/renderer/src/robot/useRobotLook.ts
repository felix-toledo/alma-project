import { useSyncExternalStore } from 'react'
import { normalizeLook, type RobotLook } from '../../../shared/robot'

const KEY = 'alma.robot'
const listeners = new Set<() => void>()

function load(): RobotLook {
  try {
    return normalizeLook(JSON.parse(localStorage.getItem(KEY) ?? 'null'))
  } catch {
    return normalizeLook(null)
  }
}

let current = load()

/** The robot's look lives in this window only (a personal preference, not an app setting). */
export function setRobotLook(look: RobotLook): void {
  current = look
  try {
    localStorage.setItem(KEY, JSON.stringify(look))
  } catch {
    // Storage full or blocked: the change still applies until the app restarts.
  }
  for (const fn of listeners) fn()
}

export function useRobotLook(): RobotLook {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn)
      return () => {
        listeners.delete(fn)
      }
    },
    () => current
  )
}
