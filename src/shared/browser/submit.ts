// What counts as a submission, the card it asks on and the per-site «Always allow» (spec 037 BR-3, BR-15, AC-2.x). Pure.
import { maskSecrets } from '../attach/secrets'

export interface ControlFacts {
  role: string
  /** The accessible name. */
  name: string
  /** The `type` attribute of a button or input. */
  type?: string
  insideForm: boolean
  formDestinationHost?: string
  pageHost: string
}

// BR-3, English and Spanish: one list, one test per word.
export const COMMIT_WORDS: readonly string[] = [
  'send', 'submit', 'pay', 'buy', 'order', 'purchase', 'confirm', 'book', 'reserve', 'post', 'publish', 'delete', 'remove', 'transfer', 'subscribe',
  'enviar', 'pagar', 'comprar', 'pedir', 'confirmar', 'reservar', 'publicar', 'eliminar', 'borrar', 'transferir', 'suscribirse'
]
// AC-2.9 a: even with an «Always allow» these always ask.
export const MONEY_WORDS: readonly string[] = ['pay', 'buy', 'purchase', 'order', 'transfer', 'delete', 'remove', 'subscribe', 'pagar', 'comprar', 'pedir', 'transferir', 'eliminar', 'borrar', 'suscribirse']

const wordsOf = (name: string): string[] => name.toLowerCase().match(/\p{L}+/gu) ?? []
/** Whole words of the accessible name, case-insensitive. */
export const hasWordOf = (name: string, list: readonly string[]): boolean => wordsOf(name).some((word) => list.includes(word))

export function isSubmission(control: ControlFacts, via: 'click' | 'enter'): boolean {
  if (via === 'enter') return control.insideForm
  const type = control.type?.toLowerCase()
  if (type === 'submit' || type === 'image') return true
  if (control.role === 'button' && control.insideForm && type === undefined) return true
  return hasWordOf(control.name, COMMIT_WORDS)
}

export interface FilledField {
  label: string
  value: string
  secretLike: boolean
}
export interface SubmissionCardView {
  origin: string
  pageTitle: string
  control: string
  destinationHost: string
  otherSite: boolean
  fields: { label: string; value: string }[]
  moreFields: number
}

const MAX_FIELDS = 20
const MAX_VALUE = 200
const HIDDEN = '••••'

/** A value as a card or the outline shows it: masked when secret-like, cut at 200 characters. */
export const displayValue = (field: FilledField): string => {
  if (field.secretLike || maskSecrets(field.value).masked > 0) return HIDDEN
  return field.value.length > MAX_VALUE ? `${field.value.slice(0, MAX_VALUE)}…` : field.value
}

export function submissionCard(facts: { origin: string; pageTitle: string; control: ControlFacts; filled: FilledField[] }): SubmissionCardView {
  const destinationHost = facts.control.formDestinationHost ?? facts.control.pageHost
  return {
    origin: facts.origin,
    pageTitle: facts.pageTitle,
    control: facts.control.name,
    destinationHost,
    otherSite: destinationHost.toLowerCase() !== facts.control.pageHost.toLowerCase(),
    fields: facts.filled.slice(0, MAX_FIELDS).map((field) => ({ label: field.label, value: displayValue(field) })),
    moreFields: Math.max(0, facts.filled.length - MAX_FIELDS)
  }
}

/** The card of `browser_submit` and `browser_upload` as the approval UI and Telegram show it (spec 037 AC-2.2, AC-5.2). */
export interface BrowserSubmitView extends SubmissionCardView {
  kind: 'submit' | 'upload'
  fileName?: string
  fileSize?: number
  /** Set when «Always allow» may be offered on this card (AC-2.9 a to c). */
  siteAllow?: { host: string; kind: 'submit' | 'upload' }
}

export interface AlwaysAllowEntry {
  host: string
  kind: 'submit' | 'upload'
}

/** AC-2.9: per site and kind, never for money or deletion, another destination or a site entered under 036's exception. */
export function standingAllowed(entries: readonly AlwaysAllowEntry[], card: { kind: 'submit' | 'upload'; pageHost: string; control: string; otherSite: boolean; enteredBlocked: boolean }): boolean {
  if (card.otherSite || card.enteredBlocked || hasWordOf(card.control, MONEY_WORDS)) return false
  const host = card.pageHost.toLowerCase()
  return entries.some((entry) => entry.kind === card.kind && entry.host.toLowerCase() === host)
}
