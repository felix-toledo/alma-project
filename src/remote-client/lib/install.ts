// The "Install app" button's decisions (spec 045). Pure: no window, no network, no storage (BR-2, BR-4).
export type InstallPhase = 'idle' | 'prompting' | 'done'
export interface InstallState {
  phase: InstallPhase
  hasEvent: boolean
}
export type InstallAction =
  | { type: 'event' }
  | { type: 'prompt' }
  | { type: 'outcome'; outcome: 'accepted' | 'dismissed' }
  | { type: 'threw' }
  | { type: 'installed' }

export function installReducer(state: InstallState, action: InstallAction): InstallState {
  switch (action.type) {
    case 'event':
      return state.phase === 'done' ? state : state.hasEvent ? state : { ...state, hasEvent: true }
    case 'prompt':
      return state.phase === 'idle' && state.hasEvent ? { phase: 'prompting', hasEvent: true } : state
    case 'outcome':
      if (state.phase !== 'prompting') return state
      return action.outcome === 'accepted' ? { phase: 'done', hasEvent: false } : { phase: 'idle', hasEvent: false }
    case 'threw':
      return state.phase === 'done' ? state : { phase: 'idle', hasEvent: false }
    case 'installed':
      return { phase: 'done', hasEvent: false }
  }
}

export type InstallView = 'button' | 'busy' | 'done' | 'none'

export function installView(state: InstallState, installed: boolean): InstallView {
  if (installed) return 'none'
  if (state.phase === 'done') return 'done'
  if (state.phase === 'prompting') return 'busy'
  return state.hasEvent ? 'button' : 'none'
}

// The browser's event, typed locally (it is not in lib.dom).
export interface InstallPromptEvent extends Event {
  prompt(): Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

export interface InstallCapture {
  start(target: Pick<EventTarget, 'addEventListener'>): void
  subscribe(listener: () => void): () => void
  getState(): InstallState
  prompt(): Promise<void>
}

/** Keeps the install prompt event in memory only, from before React mounts (the event can fire early). */
export function createInstallCapture(): InstallCapture {
  let state: InstallState = { phase: 'idle', hasEvent: false }
  let kept: InstallPromptEvent | null = null
  let started = false
  const listeners = new Set<() => void>()
  const dispatch = (action: InstallAction): void => {
    const next = installReducer(state, action)
    if (next === state) return
    state = next
    for (const l of listeners) l()
  }
  return {
    start(target) {
      if (started) return
      started = true
      target.addEventListener('beforeinstallprompt', (e) => {
        e.preventDefault()
        kept = e as InstallPromptEvent
        dispatch({ type: 'event' })
      })
      target.addEventListener('appinstalled', () => dispatch({ type: 'installed' }))
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => void listeners.delete(listener)
    },
    getState: () => state,
    async prompt() {
      const event = kept
      if (!event || state.phase !== 'idle' || !state.hasEvent) return
      dispatch({ type: 'prompt' })
      try {
        await event.prompt()
        dispatch({ type: 'outcome', outcome: (await event.userChoice).outcome })
      } catch {
        dispatch({ type: 'threw' })
      }
    },
  }
}

export const installCapture: InstallCapture = createInstallCapture()
