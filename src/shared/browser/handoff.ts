// Who has the browser: the hand-over to the person and back (spec 037 AC-3.4 to AC-3.7, BR-7). Pure; the clock is an argument.
import { HANDOFF_WAIT_MS } from './limits'

export type HandoffState = { kind: 'idle' } | { kind: 'agent' } | { kind: 'person'; reason?: string; since: number }
export type HandoffEvent = { type: 'agent-asks'; reason: string; now: number } | { type: 'person-takes'; now: number } | { type: 'give-back' } | { type: 'tick'; now: number } | { type: 'stop' }
export type HandoffOutcome = 'given-back' | 'timeout' | 'cancelled'

export function nextHandoff(state: HandoffState, event: HandoffEvent): { state: HandoffState; outcome?: HandoffOutcome } {
  if (event.type === 'stop') return state.kind === 'person' ? { state: { kind: 'idle' }, outcome: 'cancelled' } : { state: { kind: 'idle' } }
  if (state.kind === 'person') {
    if (event.type === 'give-back') return { state: { kind: 'agent' }, outcome: 'given-back' }
    if (event.type === 'tick' && event.now - state.since >= HANDOFF_WAIT_MS) return { state: { kind: 'agent' }, outcome: 'timeout' }
    return { state }
  }
  if (event.type === 'agent-asks') return { state: { kind: 'person', reason: event.reason, since: event.now } }
  if (event.type === 'person-takes') return { state: { kind: 'person', since: event.now } }
  return { state }
}

/** BR-7: while the person has the browser nothing of the page reaches the model. */
export const modelMayObserve = (state: HandoffState): boolean => state.kind !== 'person'
