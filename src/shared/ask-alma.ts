// "Preguntale a Alma": the floating button and side chat that every main section has (Casa, Vault, Empresas).
// Each section offers its own ready questions, so the first step is one click and Alma knows what it is about.
import type { MessageKey } from './i18n/messages'

export const ASK_PLACES = ['home', 'vault', 'companies'] as const
export type AskPlace = (typeof ASK_PLACES)[number]

export interface AskSuggestion {
  key: MessageKey
  params?: Record<string, string>
}

/** What is on screen: the company shown in Empresas, the note open in the Vault (vault-relative path). */
export interface AskContext {
  company?: string
  note?: string
}

/** A note's name as people say it: the file name without its folder or `.md`. */
function noteName(path: string): string {
  const file = path.split(/[\\/]/).pop() ?? path
  return file.replace(/\.md$/i, '')
}

export function askSuggestions(place: AskPlace, at: AskContext): AskSuggestion[] {
  switch (place) {
    case 'home':
      return [{ key: 'ask.home.s1' }, { key: 'ask.home.s2' }, { key: 'ask.home.s3' }]
    case 'companies': {
      if (!at.company) return [{ key: 'ask.companies.none' }]
      const params = { name: at.company }
      return [
        { key: 'ask.companies.status', params },
        { key: 'ask.companies.stuck', params },
        { key: 'ask.companies.next', params }
      ]
    }
    case 'vault': {
      if (!at.note) return [{ key: 'ask.vault.recent' }, { key: 'ask.vault.topics' }]
      const params = { note: noteName(at.note) }
      return [{ key: 'ask.vault.summary', params }, { key: 'ask.vault.related', params }, { key: 'ask.vault.recent' }]
    }
  }
}
