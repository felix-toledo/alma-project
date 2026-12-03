// Who is offered the six browser tools (spec 036 BR-11, AC-6.x). Pure.
import type { ThreadChannel } from '../types'

export interface BrowserRunFacts {
  /** 0 for the person's own agent, more for a helper agent. */
  depth: number
  unattended: boolean
  /** An unattended run the person asked for (a routine, a follow-up they asked for, a house rule). */
  unattendedAsked: boolean
  /** A company agent. */
  hasSeat: boolean
  channel?: ThreadChannel
  /** The turn is the owner's own (043); a contact or an unknown sender is not. */
  ownerTurn: boolean
  switchOn: boolean
}

export function offersBrowser(run: BrowserRunFacts): boolean {
  if (!run.switchOn || run.depth > 0 || run.hasSeat || !run.ownerTurn) return false
  return run.unattended ? run.unattendedAsked : true
}

export interface RunKind {
  kind: 'attended' | 'unattended'
  /** Unattended only: the person asked for this run. */
  asked: boolean
  channel?: ThreadChannel
}

export function runKindOf(options: { unattended?: boolean; asked?: boolean; channel?: ThreadChannel }): RunKind {
  const unattended = options.unattended === true
  return { kind: unattended ? 'unattended' : 'attended', asked: unattended ? options.asked === true : true, ...(options.channel ? { channel: options.channel } : {}) }
}

/** Spec 037 BR-9: the action tools go to the desktop chat and to the owner's own Telegram turn while the window is open and visible; nobody else. */
export function offersBrowserActions(run: BrowserRunFacts & { actionsOn: boolean; windowOpen: boolean; windowVisible: boolean }): boolean {
  if (!run.actionsOn || !run.switchOn || run.depth > 0 || run.hasSeat || run.unattended || !run.ownerTurn) return false
  if (run.channel === undefined) return true
  return run.channel === 'telegram' && run.windowOpen && run.windowVisible
}
