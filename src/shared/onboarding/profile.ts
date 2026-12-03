// Name and purpose of the person (spec 042 AC-2.1, AC-2.2, AC-2.9): pure checks and the two memory lines they become.
import type { Language } from '../i18n/language'
import { translate } from '../i18n/messages'

export const PURPOSE_TILES = ['work', 'programming', 'home', 'organization', 'messages', 'content'] as const
export type PurposeTile = (typeof PURPOSE_TILES)[number]
export const NAME_MAX = 60
export const PURPOSE_TEXT_MAX = 300

/** The non-secret answers, kept for resuming and for reopening. */
export interface OnboardingProfile {
  name: string
  purposes: PurposeTile[]
  purposeText: string
}

const oneLine = (raw: string): string => raw.replace(/\s+/g, ' ').trim()
const length = (text: string): number => Array.from(text).length

export function validateName(raw: string): { ok: true; value: string } | { ok: false; reason: 'empty' | 'too-long' } {
  const value = oneLine(raw)
  if (!value) return { ok: false, reason: 'empty' }
  return length(value) > NAME_MAX ? { ok: false, reason: 'too-long' } : { ok: true, value }
}

export function isPurposeTile(value: unknown): value is PurposeTile {
  return typeof value === 'string' && (PURPOSE_TILES as readonly string[]).includes(value)
}

export function validatePurpose(tiles: readonly string[], text: string): { ok: true; tiles: PurposeTile[]; text: string } | { ok: false; reason: 'too-long' } {
  const clean = oneLine(text)
  if (length(clean) > PURPOSE_TEXT_MAX) return { ok: false, reason: 'too-long' }
  return { ok: true, tiles: [...new Set(tiles.filter(isPurposeTile))], text: clean }
}

/** The lines as they go into Recuerdos.md in the app language; '' when there is nothing to write. */
export function profileLines(profile: OnboardingProfile, language: Language): { name: string; purpose: string } {
  const name = profile.name ? translate(language, 'onboarding.memory.name', { name: profile.name }) : ''
  const what = [...profile.purposes.map((tile) => translate(language, `onboarding.purpose.tile.${tile}`)), profile.purposeText]
    .filter(Boolean)
    .join(', ')
    .replace(/\.+$/, '')
  return { name, purpose: what ? translate(language, 'onboarding.memory.purpose', { what }) : '' }
}

type Lines = { name: string; purpose: string }

/** What to take out and what to put in so the file holds exactly the desired lines; the same text writes nothing. */
export function planProfileWrite(desired: Lines, written: Lines): { forget: string[]; add: string[] } {
  const forget: string[] = []
  const add: string[] = []
  for (const key of ['name', 'purpose'] as const) {
    if (desired[key] === written[key]) continue
    if (written[key]) forget.push(written[key])
    if (desired[key]) add.push(desired[key])
  }
  return { forget, add }
}
