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
  /** A Do run of spec 057, the third kind of run: it gets the read tools and the action tools whether or not its conversation is open. */
  doRun?: boolean
}

export function offersBrowser(run: BrowserRunFacts): boolean {
  if (!run.switchOn || run.depth > 0 || run.hasSeat || !run.ownerTurn) return false
  if (run.doRun) return true
  return run.unattended ? run.unattendedAsked : true
}

export interface RunKind {
  kind: 'attended' | 'unattended'
  /** A Do run (057): unattended for every rule that is not about its own tools, so it has no person texts and no session unless a rule says so. */
  do?: true
  /** Unattended only: the person asked for this run. */
  asked: boolean
  channel?: ThreadChannel
}

export function runKindOf(options: { unattended?: boolean; asked?: boolean; channel?: ThreadChannel; doRun?: boolean }): RunKind {
  const unattended = options.unattended === true || options.doRun === true
  return { kind: unattended ? 'unattended' : 'attended', asked: unattended ? options.asked === true : true, ...(options.doRun ? { do: true as const } : {}), ...(options.channel ? { channel: options.channel } : {}) }
}

/** Spec 037 BR-9: the action tools go to the desktop chat and to the owner's own Telegram turn while the window is open and visible; nobody else. */
export function offersBrowserActions(run: BrowserRunFacts & { actionsOn: boolean; windowOpen: boolean; windowVisible: boolean }): boolean {
  if (!run.actionsOn || !run.switchOn || run.depth > 0 || run.hasSeat || !run.ownerTurn) return false
  // A Do run asks at every step instead of needing the window (057 AC-6.20).
  if (run.doRun) return true
  if (run.unattended) return false
  if (run.channel === undefined) return true
  return run.channel === 'telegram' && run.windowOpen && run.windowVisible
}
