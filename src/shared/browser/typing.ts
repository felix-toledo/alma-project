// What Alma may press and type into a page (spec 037 AC-1.4, BR-4). Pure.
import { maskSecrets } from '../attach/secrets'
import type { Settings } from '../types'
export const ALLOWED_KEYS: readonly string[] = ['Tab', 'Shift+Tab', 'Escape', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown', 'Backspace', 'Delete', 'Space']

export const isAllowedKey = (key: string): boolean => ALLOWED_KEYS.includes(key)


// A piece of a held secret this short would refuse ordinary words; the ceiling of the split-secret rule (a secret cut into pieces under this length can pass).
const MIN_PIECE = 4

/** AC-3.1: a value that matches a secret pattern of `maskSecrets`, contains a held secret, or is a piece of one. */
export function refusesText(text: string, held: readonly string[]): boolean {
  if (!text) return false
  if (maskSecrets(text).masked > 0) return true
  return held.some((secret) => secret !== '' && (text.includes(secret) || (text.length >= MIN_PIECE && secret.includes(text))))
}

export type FieldClass = 'password' | 'card-number' | 'card-expiry' | 'card-code' | 'one-time-code' | null

/** AC-3.2: by the field's declared type and autocomplete purpose, never by a guess at its name. */
export function fieldRefusal(field: { type?: string; autocomplete?: string; name?: string }): FieldClass {
  if (field.type?.toLowerCase() === 'password') return 'password'
  for (const token of (field.autocomplete ?? '').toLowerCase().split(/\s+/)) {
    if (token === 'cc-number') return 'card-number'
    if (token.startsWith('cc-exp')) return 'card-expiry'
    if (token === 'cc-csc') return 'card-code'
    if (token === 'one-time-code') return 'one-time-code'
    if (token === 'new-password' || token === 'current-password') return 'password'
  }
  return null
}

/** AC-3.13: the code, not the model, decides that the person insisted. */
export function lastResortAllowed(f: { text: string; personTexts: readonly string[]; fieldRefusedBefore: boolean; handoffOffered: boolean; enteredBlocked: boolean }): boolean {
  return f.text !== '' && f.fieldRefusedBefore && f.handoffOffered && !f.enteredBlocked && f.personTexts.some((said) => said.includes(f.text))
}

/** Values shorter than this are not treated as a held secret: they would refuse ordinary words (ceiling of AC-3.1). */
const MIN_HELD = 6

/** Every sealed value of the settings Alma holds: provider keys, mail and company passwords, connector headers and environment (037 AC-3.1). */
export function heldSecretsOf(settings: Pick<Settings, 'providers' | 'companySecrets' | 'mailSecrets' | 'mcpServers'>): string[] {
  const values: string[] = [
    ...Object.values(settings.providers).map((provider) => provider.apiKey),
    ...Object.values(settings.mailSecrets),
    ...Object.values(settings.companySecrets),
    ...Object.values(settings.mcpServers).flatMap((server) => (server.type === 'http' ? [...Object.values(server.headers ?? {}), server.clientSecret ?? ''] : Object.values(server.env ?? {})))
  ]
  return [...new Set(values.filter((value) => typeof value === 'string' && value.length >= MIN_HELD))]
}
