// What an initiative line shows under it (spec 035 AC-4.1): the one-line reason and the three answers. Pure, so both languages are tested.
import type { Language } from '../i18n/language'
import { translate } from '../i18n/messages'
import type { ChatMessage } from '../types'
import type { Answer } from './feedback'

export interface InitiativeFooter {
  why: string
  /** Empty once the person answered. */
  actions: { answer: Answer; label: string }[]
}

/** `local`: an answer given in this window that the stored message does not carry yet. */
export function initiativeFooter(message: ChatMessage, language: Language, local?: Answer): InitiativeFooter | null {
  const initiative = message.initiative
  if (!initiative) return null
  const why = initiative.notable ? translate(language, 'initiative.notable.why', { reason: initiative.why }) : translate(language, 'initiative.why', { reason: initiative.why })
  if (initiative.answered || local) return { why, actions: [] }
  return {
    why,
    actions: [
      { answer: 'useful', label: translate(language, 'initiative.feedback.useful') },
      { answer: 'notNow', label: translate(language, 'initiative.feedback.notNow') },
      { answer: 'never', label: translate(language, 'initiative.feedback.never') }
    ]
  }
}
