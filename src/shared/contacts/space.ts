// A "space" is one number Alma answers on: the personal WhatsApp, each company's WhatsApp, the one Telegram bot (spec 043 AC-8.1).
export type SpaceKey = 'telegram' | 'whatsapp:personal' | `whatsapp:company:${string}`

export interface Contact {
  id: string
  name: string
  /** WhatsApp: digits. Telegram: the numeric `from.id` as a string. */
  handle: string
}

/** What one space lists. In part A both lists are empty; part B edits them. */
export interface SpaceContacts {
  contacts: Contact[]
  blocked: string[]
}

export const emptySpace = (): SpaceContacts => ({ contacts: [], blocked: [] })

export const channelOf = (space: SpaceKey): 'telegram' | 'whatsapp' => (space === 'telegram' ? 'telegram' : 'whatsapp')
