// The only place the order of the system prompt lives (spec 056 P-1, amends 003 BR-11). Pure: a run and the
// "What Alma is told" viewer fill the same inputs and get the same sections.

export interface PromptInputs {
  profileInstructions: string
  /** Already the output of `instructionsBlock`, or ''. */
  globalInstructions: string
  environment: string
  replyLanguage: string
  attachments: string
  subagent?: string
  delegate?: string
  followup?: string
  routines?: string
  browser: string[]
  channel?: string
  /** The company seat or the house guide: a run has one or the other. */
  seat?: string
  home?: string
  /** Spec 046: how to play music, present whenever the music tools are offered. */
  music?: string
  office?: string
  /** Already the output of `skillsBlock().text`, or ''. */
  skills?: string
  knowledge?: string
}

import type { PromptSection } from '../../shared/prompt'
export type { PromptSection, SectionKind } from '../../shared/prompt'

export function assembleSections(i: PromptInputs): PromptSection[] {
  const sections: PromptSection[] = [
    { kind: 'profile', text: i.profileInstructions.trim() },
    { kind: 'global', text: i.globalInstructions },
    { kind: 'core', text: i.environment },
    { kind: 'core', text: i.replyLanguage },
    { kind: 'core', text: i.attachments },
    { kind: 'core', text: i.subagent ?? '' },
    { kind: 'core', text: i.delegate ?? '' },
    { kind: 'core', text: i.followup ?? '' },
    { kind: 'core', text: i.routines ?? '' },
    ...i.browser.map((text): PromptSection => ({ kind: 'core', text })),
    { kind: 'perRun', text: i.channel ?? '' },
    { kind: 'perRun', text: i.seat ?? '' },
    { kind: 'perRun', text: i.home ?? '' },
    { kind: 'perRun', text: i.music ?? '' },
    { kind: 'core', text: i.office ?? '' },
    { kind: 'skills', text: i.skills ?? '' },
    { kind: 'perRun', text: i.knowledge ?? '' }
  ]
  return sections.filter((s) => s.text)
}

export const assemblePrompt = (i: PromptInputs): string =>
  assembleSections(i)
    .map((s) => s.text)
    .join('\n\n')

/** The global instructions are the owner's: a contact's or an unknown sender's turn (043) never carries them (BR-4). */
export const offersGlobalInstructions = (run: { ownerTurn?: boolean }): boolean => run.ownerTurn !== false
