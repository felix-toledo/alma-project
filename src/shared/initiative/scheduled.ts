// What the person already scheduled (spec 035 AC-10.1 to AC-10.4, BR-21): the engine must not announce it early, twice or instead.
import { nextRun } from '../schedule'
import type { Routine, RoutineState } from '../types'

export type SourceFamily = 'mail' | 'web' | 'calendar'

export interface ScheduledItem {
  kind: 'reminder' | 'routine'
  /** What the person reads: the reminder's message or the routine's name. */
  label: string
  /** Every spelling that restates it. */
  names: string[]
  nextAt?: number
  lastRunAt?: number
  /** The sources a routine reads, known from the words of its name and prompt. */
  families: SourceFamily[]
}

/** AC-10.2, AC-10.3: a routine that fires within this window will deliver by itself. */
export const COVER_WINDOW_MS = 2 * 3_600_000
const MIN_NAME = 4

// ponytail: keyword match on the routine's own words; a routine that reads a source without naming it covers nothing. Upgrade: the routine's allowed tools.
const FAMILIES: Record<SourceFamily, RegExp> = {
  mail: /e-?mail|correo|inbox|bandeja/i,
  web: /\bweb\b|internet|search|busc|búsqueda|noticia|news|precio|price/i,
  calendar: /calendar|agenda|evento|\bevents?\b|reuni[oó]n|meeting/i
}
export const familiesOf = (text: string): SourceFamily[] => (Object.keys(FAMILIES) as SourceFamily[]).filter((family) => FAMILIES[family].test(text))

export function scheduledItems(routines: readonly Routine[], states: Readonly<Record<string, RoutineState>>, now: Date): ScheduledItem[] {
  return routines
    .filter((routine) => routine.enabled)
    .map((routine) => {
      const reminder = routine.action === 'reminder'
      const lastRunAt = states[routine.id]?.lastRunAt
      const next = nextRun(routine, lastRunAt, now)
      return {
        kind: reminder ? ('reminder' as const) : ('routine' as const),
        label: reminder ? routine.prompt : routine.name,
        names: [routine.name, ...(reminder ? [routine.prompt] : [])],
        ...(next ? { nextAt: next.getTime() } : {}),
        ...(lastRunAt !== undefined ? { lastRunAt } : {}),
        families: reminder ? [] : familiesOf(`${routine.name} ${routine.prompt}`)
      }
    })
}

const stamp = (ms: number | undefined): string => (ms === undefined ? 'none' : new Date(ms).toISOString())

/** The lines of the snapshot: the person's own words, so the snapshot frames them as data. */
export const renderScheduled = (items: readonly ScheduledItem[]): string[] => items.map((item) => `${item.kind}: ${item.label} · next ${stamp(item.nextAt)} · last ${stamp(item.lastRunAt)}`)

const soon = (item: ScheduledItem, now: Date): boolean => item.nextAt !== undefined && item.nextAt - now.getTime() <= COVER_WINDOW_MS

/** AC-10.3: the sources a routine about to fire already reads. */
export function coveredFamilies(items: readonly ScheduledItem[], now: Date): Set<SourceFamily> {
  return new Set(items.filter((item) => item.kind === 'routine' && soon(item, now)).flatMap((item) => item.families))
}

const squash = (text: string): string => text.toLowerCase().replace(/\s+/g, ' ')
const sameDay = (ms: number | undefined, now: Date): boolean => ms !== undefined && new Date(ms).toDateString() === now.toDateString()

/** AC-10.1 to AC-10.3: the candidates that the person's schedule already delivers are dropped. */
export function dropScheduled<T extends { itemKey: string; category: string; text: string }>(candidates: readonly T[], items: readonly ScheduledItem[], now: Date): T[] {
  const covered = coveredFamilies(items, now)
  // A reminder tells itself all day (it fires today or fired today); a routine's result is known once it ran today or when it is about to run.
  const own = items.filter((item) => sameDay(item.lastRunAt, now) || (item.kind === 'reminder' ? sameDay(item.nextAt, now) : soon(item, now)))
  return candidates.filter((candidate) => {
    const words = squash(`${candidate.itemKey} ${candidate.text}`)
    if (candidate.category === 'reminder') return false
    if (own.some((item) => item.names.some((name) => name.trim().length >= MIN_NAME && words.includes(squash(name.trim()))))) return false
    return ![...familiesOf(words), ...(candidate.category === 'mail' ? (['mail'] as const) : [])].some((family) => covered.has(family))
  })
}
