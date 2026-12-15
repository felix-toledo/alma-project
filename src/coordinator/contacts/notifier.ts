// Lines Alma writes into a conversation because of something an external sender did (spec 043 AC-5.9): always `automatic`
// (later turns read them as data) and built from fixed keys and counts, never from a word the sender wrote.
import type { Language } from '../../shared/i18n/language'
import { type MessageKey, type ParamsArg, translate } from '../../shared/i18n/messages'
import type { ChatMessage } from '../../shared/types'

/** The keys a contact-caused line may use. A new one is added here on purpose, with its words reviewed. */
export type ContactLineKey = Extract<MessageKey, 'initiative.contacts.inbox' | 'initiative.contacts.flood' | 'initiative.contacts.request' | 'contacts.inbox.count'>

export function contactLine<K extends ContactLineKey>(language: Language, now: number, key: K, ...params: ParamsArg<K>): ChatMessage {
  return { role: 'assistant', content: [{ type: 'text', text: translate(language, key, ...params) }], ts: now, automatic: true }
}
