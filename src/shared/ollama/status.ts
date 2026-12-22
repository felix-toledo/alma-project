import type { MachineReport } from './requirements'
import type { OllamaEvent, OllamaFailure, OllamaState } from './types'

// Events that do not fit the current state are ignored: the state stays as it is
export function nextState(state: OllamaState, event: OllamaEvent): OllamaState {
  switch (event.type) {
    case 'install': return state === 'not-installed' || state === 'stopped' || state === 'error' ? 'installing' : state
    case 'declined': return state === 'installing' ? 'not-installed' : state
    case 'installed': return state === 'installing' ? 'stopped' : state
    case 'installFailed': return state === 'installing' ? 'error' : state
    // an update that is cancelled keeps the old program (D4); a first install has none
    case 'cancelled': return state === 'installing' ? (event.hadProgram ? 'stopped' : 'not-installed') : state
    case 'start': return state === 'stopped' || state === 'error' ? 'starting' : state
    case 'healthy': return state === 'starting' ? 'running' : state
    case 'startFailed': return state === 'starting' ? 'error' : state
    case 'stop': return state === 'starting' || state === 'running' ? 'stopped' : state
    case 'died': return state === 'starting' || state === 'running' ? 'error' : state
    case 'uninstalled': return state === 'stopped' || state === 'error' || state === 'running' ? 'not-installed' : state
    default: return state
  }
}

export interface OllamaButtons { install: boolean; update: boolean; start: boolean; stop: boolean; retry: boolean; uninstall: boolean; cancel: boolean }

export function buttonsFor(status: { state: OllamaState; updateAvailable: boolean }, machine: MachineReport): OllamaButtons {
  const b: OllamaButtons = { install: false, update: false, start: false, stop: false, retry: false, uninstall: false, cancel: false }
  switch (status.state) {
    case 'not-installed': b.install = machine.blockers.length === 0; break
    case 'installing': b.cancel = true; break
    case 'stopped': b.start = true; b.uninstall = true; b.update = status.updateAvailable; break
    case 'starting': b.stop = true; break
    case 'running': b.stop = true; b.uninstall = true; break
    case 'error': b.retry = true; b.uninstall = true; b.update = status.updateAvailable; break
  }
  return b
}

export interface OllamaStatus {
  state: OllamaState
  /** Already translated, like the home engine's step. */
  step?: string
  /** 0..1 while installing. */
  progress?: number
  /** Already translated. */
  error?: string
  failure?: OllamaFailure
  /** The server's own, once it answers. */
  version?: string
  installedVersion?: string
  pinnedVersion: string
  /** The installed program is not the version this Alma pins (D3). */
  updateAvailable: boolean
  machine: MachineReport
}
