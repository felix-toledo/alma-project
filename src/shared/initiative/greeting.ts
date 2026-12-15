// The morning greeting built by code when no dream wrote one (spec 035 AC-6.1, AC-6.2, Q4): no model, only what is pending.
import type { Language } from '../i18n/language'
import { translate } from '../i18n/messages'
import { nextRun } from '../schedule'
import type { Routine, RoutineState } from '../types'

export interface GreetingItems {
  reminders: string[]
  routines: string[]
  /** How many approvals are waiting. */
  approvals: number
  companyTasks: string[]
  /** Spec 050 AC-5.3: today's events as one ready-made line (built by code, no model); absent when the source is off. */
  calendar?: string
  /** Candidates folded since the last greeting, oldest first (plan §10 G4). */
  folded: { text: string; why: string }[]
}

export interface GreetingTexts {
  hello: string
  nothing: string
  reminders: string
  routines: string
  approvals(count: number): string
  companyTasks: string
  folded: string
}

/** Plan §10 G4. */
export const MAX_FOLDED_LINES = 5

/** The dictionary's words for a greeting; `hello` is the dream's own salutation for the part of the day (`greetingHello`). */
export function dayGreetingTexts(language: Language, hello: string): GreetingTexts {
  return {
    hello,
    nothing: translate(language, 'initiative.greeting.nothing'),
    reminders: translate(language, 'initiative.greeting.reminders'),
    routines: translate(language, 'initiative.greeting.routines'),
    approvals: (count) => translate(language, 'initiative.greeting.approvals', { count }),
    companyTasks: translate(language, 'initiative.greeting.companyTasks'),
    folded: translate(language, 'initiative.greeting.folded')
  }
}

const list = (heading: string, lines: readonly string[]): string[] => (lines.length ? [heading, ...lines.map((line) => `- ${line}`)] : [])

/** What was folded for the next greeting, newest last and cut to the last few; null when there is none. */
export function foldedBlock(folded: GreetingItems['folded'], heading: string): string | null {
  const lines = list(
    heading,
    folded.slice(-MAX_FOLDED_LINES).map((item) => item.text)
  )
  return lines.length ? lines.join('\n') : null
}

// `_now` keeps the signature of plan §3.7: the salutation already carries the part of the day.
export function buildDayGreeting(items: GreetingItems, texts: GreetingTexts, _now: Date): string {
  const sections = [
    list(texts.reminders, items.reminders),
    list(texts.routines, items.routines),
    items.calendar ? [items.calendar] : [],
    items.approvals > 0 ? [texts.approvals(items.approvals)] : [],
    list(texts.companyTasks, items.companyTasks)
  ]
    .filter((section) => section.length > 0)
    .map((section) => section.join('\n'))
  const folded = foldedBlock(items.folded, texts.folded)
  if (folded) sections.push(folded)
  return [`${texts.hello}.`, ...(sections.length ? sections : [texts.nothing])].join('\n\n')
}

const clock = (at: Date): string => `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`

/** The reminders and routines that still run today, earliest first, each with its time. Interval routines are left out: they run all day. */
export function todaysAgenda(routines: readonly Routine[], states: Readonly<Record<string, RoutineState>>, now: Date): { reminders: string[]; routines: string[] } {
  const today = now.toDateString()
  const due = routines
    .filter((routine) => routine.schedule.kind !== 'interval')
    .flatMap((routine) => {
      const at = nextRun(routine, states[routine.id]?.lastRunAt, now)
      return at && at.toDateString() === today ? [{ routine, at }] : []
    })
    .sort((a, b) => a.at.getTime() - b.at.getTime())
  const line = ({ routine, at }: (typeof due)[number]): string => `${clock(at)} · ${routine.action === 'reminder' ? routine.prompt : routine.name}`
  return { reminders: due.filter((d) => d.routine.action === 'reminder').map(line), routines: due.filter((d) => d.routine.action !== 'reminder').map(line) }
}
