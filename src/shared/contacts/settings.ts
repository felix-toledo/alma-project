// What the owner lists per number (spec 043 §3.1). Pure: validation for the settings window and for the file on disk.
import type { CloudProviderId } from '../types'
import type { Contact, SpaceKey } from './space'

export const CONTACT_BOUNDS = { dailyCapUsd: { min: 0.01, max: 5, default: 0.5 }, contactsPerSpace: 50, nameMax: 60 } as const

export interface SpaceSettings {
  contacts: Contact[]
  /** Handles. */
  blocked: string[]
  /** Vault-relative; '' means none. */
  faqFolder: string
  /** null: the cheapest configured model. */
  model: { provider: CloudProviderId; model: string } | null
  dailyCapUsd: number
  quietWindow: { from: string; to: string } | null
}

export interface ContactsSettings {
  spaces: Record<string, SpaceSettings>
  summariser: boolean
  /** The only thing about the owner a contact's run is told (spec 043 AC-3.3); empty reads as a generic word. */
  ownerName: string
}

export const emptySpaceSettings = (): SpaceSettings => ({ contacts: [], blocked: [], faqFolder: '', model: null, dailyCapUsd: CONTACT_BOUNDS.dailyCapUsd.default, quietWindow: null })

export const spaceKeysFor = (companyIds: readonly string[]): SpaceKey[] => ['telegram', 'whatsapp:personal', ...companyIds.map((id): SpaceKey => `whatsapp:company:${id}`)]

export const defaultContactsSettings = (companyIds: readonly string[]): ContactsSettings => ({
  spaces: Object.fromEntries(spaceKeysFor(companyIds).map((key) => [key, emptySpaceSettings()])),
  summariser: false,
  ownerName: ''
})

// Cloud providers only: a contact's reply never runs on the local server (spec 061 AC-4.9)
const PROVIDERS: readonly string[] = ['anthropic', 'xai', 'deepseek', 'vercel', 'meta']
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/

export function normalizeHandle(channel: 'whatsapp' | 'telegram', raw: string): string | null {
  const text = raw.trim()
  if (channel === 'telegram') return /^\d{1,15}$/.test(text) ? text : null
  if (!/^[+\d\s().-]+$/.test(text)) return null
  const digits = text.replace(/\D/g, '')
  return digits.length >= 8 && digits.length <= 15 ? digits : null
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

const validName = (name: unknown): name is string => typeof name === 'string' && name.trim().length > 0 && name.trim().length <= CONTACT_BOUNDS.nameMax

export type AddContactResult = { ok: true; space: SpaceSettings } | { ok: false; reason: 'bad-number' | 'bad-name' | 'duplicate' | 'limit' }

export function addContact(space: SpaceSettings, input: { name: string; raw: string }, channel: 'whatsapp' | 'telegram', id: () => string): AddContactResult {
  if (!validName(input.name)) return { ok: false, reason: 'bad-name' }
  const handle = normalizeHandle(channel, input.raw)
  if (!handle) return { ok: false, reason: 'bad-number' }
  if (space.contacts.some((c) => c.handle === handle)) return { ok: false, reason: 'duplicate' }
  if (space.contacts.length >= CONTACT_BOUNDS.contactsPerSpace) return { ok: false, reason: 'limit' }
  return { ok: true, space: { ...space, contacts: [...space.contacts, { id: id(), name: input.name.trim(), handle }], blocked: space.blocked.filter((b) => b !== handle) } }
}

function readContacts(value: unknown, channel: 'whatsapp' | 'telegram'): Contact[] | null {
  if (!Array.isArray(value) || value.length > CONTACT_BOUNDS.contactsPerSpace) return null
  const out: Contact[] = []
  for (const item of value) {
    if (!isObject(item) || typeof item.id !== 'string' || !item.id || !validName(item.name) || typeof item.handle !== 'string') return null
    const handle = normalizeHandle(channel, item.handle)
    if (!handle || out.some((c) => c.handle === handle)) return null
    out.push({ id: item.id, name: item.name.trim(), handle })
  }
  return out
}

function readBlocked(value: unknown, channel: 'whatsapp' | 'telegram'): string[] | null {
  if (!Array.isArray(value) || value.length > 500) return null
  const out: string[] = []
  for (const item of value) {
    const handle = typeof item === 'string' ? normalizeHandle(channel, item) : null
    if (!handle) return null
    if (!out.includes(handle)) out.push(handle)
  }
  return out
}

function readSpace(previous: SpaceSettings, input: unknown, channel: 'whatsapp' | 'telegram'): SpaceSettings {
  if (!isObject(input)) return previous
  const next = { ...previous }
  const contacts = 'contacts' in input ? readContacts(input.contacts, channel) : null
  if (contacts) next.contacts = contacts
  const blocked = 'blocked' in input ? readBlocked(input.blocked, channel) : null
  if (blocked) next.blocked = blocked
  if (typeof input.faqFolder === 'string' && input.faqFolder.length <= 200 && !input.faqFolder.includes('..') && !/^([a-zA-Z]:|[\\/])/.test(input.faqFolder)) next.faqFolder = input.faqFolder
  if (input.model === null) next.model = null
  else if (isObject(input.model) && typeof input.model.provider === 'string' && PROVIDERS.includes(input.model.provider) && typeof input.model.model === 'string' && input.model.model.length > 0 && input.model.model.length <= 120)
    next.model = { provider: input.model.provider as CloudProviderId, model: input.model.model }
  const cap = input.dailyCapUsd
  if (typeof cap === 'number' && Number.isFinite(cap) && cap >= CONTACT_BOUNDS.dailyCapUsd.min && cap <= CONTACT_BOUNDS.dailyCapUsd.max) next.dailyCapUsd = cap
  if (input.quietWindow === null) next.quietWindow = null
  else if (isObject(input.quietWindow) && typeof input.quietWindow.from === 'string' && typeof input.quietWindow.to === 'string' && HHMM.test(input.quietWindow.from) && HHMM.test(input.quietWindow.to)) next.quietWindow = { from: input.quietWindow.from, to: input.quietWindow.to }
  return next
}

const channelOfKey = (key: string): 'whatsapp' | 'telegram' => (key === 'telegram' ? 'telegram' : 'whatsapp')

function merge(previous: ContactsSettings, input: unknown, companyIds: readonly string[]): ContactsSettings {
  const keys = spaceKeysFor(companyIds)
  const spaces: Record<string, SpaceSettings> = {}
  const given = isObject(input) && isObject(input.spaces) ? input.spaces : {}
  for (const key of keys) spaces[key] = readSpace(previous.spaces[key] ?? emptySpaceSettings(), given[key], channelOfKey(key))
  const name = isObject(input) && typeof input.ownerName === 'string' ? input.ownerName.trim() : null
  return {
    spaces,
    summariser: isObject(input) && typeof input.summariser === 'boolean' ? input.summariser : previous.summariser,
    ownerName: name !== null && name.length <= CONTACT_BOUNDS.nameMax && ![...name].some((c) => c < ' ' || c === '<' || c === '>') ? name : previous.ownerName
  }
}

/** From disk or an older version: a missing or invalid field reads as its default; spaces of deleted companies are dropped. */
export const sanitizeContactsSettings = (stored: unknown, companyIds: readonly string[]): ContactsSettings => merge(defaultContactsSettings(companyIds), stored, companyIds)

/** A change from the window: an invalid field keeps its previous value (AC-2.3). */
export function acceptContactsPatch(previous: ContactsSettings, patch: unknown, companyIds?: readonly string[]): ContactsSettings {
  const ids = companyIds ?? Object.keys(previous.spaces).filter((k) => k.startsWith('whatsapp:company:')).map((k) => k.slice('whatsapp:company:'.length))
  return merge(previous, patch, ids)
}
