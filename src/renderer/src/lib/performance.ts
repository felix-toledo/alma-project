import { useSyncExternalStore } from 'react'
import { PERFORMANCE_KEY, readPerformance } from '../../../shared/performance'

const listeners = new Set<() => void>()

function load(): boolean {
  try {
    return readPerformance(JSON.parse(localStorage.getItem(PERFORMANCE_KEY) ?? 'null'))
  } catch {
    return false
  }
}

let on = load()

function apply(): void {
  if (on) document.documentElement.dataset.perf = ''
  else delete document.documentElement.dataset.perf
}
apply()

/** The switch is a look preference of this window, like the robot's look (066 plan). */
export function setPerformance(value: boolean): void {
  on = value
  try {
    localStorage.setItem(PERFORMANCE_KEY, JSON.stringify(value))
  } catch {
    // Storage blocked: the switch still applies until the app restarts.
  }
  apply()
  for (const fn of listeners) fn()
}

export function usePerformance(): boolean {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn)
      return () => {
        listeners.delete(fn)
      }
    },
    () => on
  )
}
