import { useSyncExternalStore } from 'react'
import type { PullEvent } from '../../../shared/ollama/progress'
import { onEvent } from './coordinator'

// A pull keeps going when the settings window closes, so its progress is kept here, not in the card
let current: PullEvent | null = null
const listeners = new Set<() => void>()

onEvent((event) => {
  if (event.type !== 'ollama.pull') return
  current = event.pull
  for (const listener of listeners) listener()
})

const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export const usePull = (): PullEvent | null => useSyncExternalStore(subscribe, () => current)
