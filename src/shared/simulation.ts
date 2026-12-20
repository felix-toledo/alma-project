// Idea simulation in Companies (spec 076): the rules, pure. The coordinator runs the calls; the tab only shows.
import type { EconomyProvider } from './dream/model'
import type { Language } from './i18n/language'
import { translate } from './i18n/messages'
import { namesOf, resolveName } from './i18n/names'

export interface Range {
  min: number
  max: number
  default: number
}

/** BR-3, answered by the owner (Q3): the smaller set. */
export const SIM_LIMITS: { people: Range; rounds: Range; capUsd: Range } = {
  people: { min: 3, max: 15, default: 5 },
  rounds: { min: 1, max: 10, default: 3 },
  capUsd: { min: 0.05, max: 2, default: 0.2 }
}

/** BR-9 (Q11): background notes are a cost guard as much as context. */
export const SIM_NOTES = { max: 3, chars: 4000 } as const

/** AC-4.2: this many failed turns in a row end the run. */
export const SIM_FAIL_STREAK = 3

/** BR-4: the length a persona is asked for; a longer post is kept whole, Alma never cuts what it writes. */
export const SIM_POST_WORDS = 80

/** How many recent posts a turn sees: enough to reply, bounded so late rounds do not cost more and more. */
export const SIM_CONTEXT_POSTS = 20

export const IDEA_MIN = 10

/**
 * BR-14: output limit of each call, in tokens. Claude's adaptive thinking counts against it, so a tight limit (it was 300 for
 * a turn) can leave a post cut off or empty; the first real run lost one turn that way.
 */
export const SIM_TOKENS = { personas: 4000, turn: 1500, report: 4000 } as const

/** AC-4.6: at most `max` characters, cut at the last word that fits and marked with «…». */
export function cutWords(text: string, max: number): string {
  const clean = text.trim()
  if (clean.length <= max) return clean
  const head = clean.slice(0, max)
  const space = head.lastIndexOf(' ')
  return `${(space > 0 ? head.slice(0, space) : head).replace(/[\s,.;:]+$/, '')}…`
}

export type Stance = 'for' | 'against' | 'undecided'
export const STANCES: readonly Stance[] = ['for', 'against', 'undecided']

export interface SimModel {
  provider: EconomyProvider
  model: string
}

export interface SimSettings {
  people: number
  rounds: number
  capUsd: number
}

export interface Persona {
  id: string
  name: string
  profile: string
  /** The starting stance; later ones are in the posts. */
  stance: Stance
}

export interface SimPost {
  id: string
  round: number
  personaId: string
  text: string
  stance: Stance
  replyTo?: string
}

/** A new fact the person dropped in; it counts from `round` on (AC-2.3). */
export interface SimFact {
  round: number
  text: string
}

export interface SimSkip {
  round: number
  personaId: string
}

export type SimStatus = 'running' | 'done' | 'stopped' | 'capped' | 'failed' | 'interrupted'

export interface Simulation {
  id: string
  companyId: string
  idea: string
  /** Vault paths of the background notes used. */
  notes: string[]
  settings: SimSettings & { model: SimModel }
  personas: Persona[]
  posts: SimPost[]
  facts: SimFact[]
  /** Turns that failed (AC-4.2). */
  skipped: SimSkip[]
  status: SimStatus
  /** The round in progress, or the last one reached; 0 before the first. */
  round: number
  spentUsd: number
  startedAt: number
  endedAt?: number
  reportPath?: string
}

const clampTo = (range: Range, value: number | undefined, round: (n: number) => number): number =>
  typeof value === 'number' && Number.isFinite(value) ? Math.min(range.max, Math.max(range.min, round(value))) : range.default

/** AC-3.1: anything outside the limits is pulled back in; a missing or non-finite value takes the default. */
export function clampSettings(input: Partial<SimSettings>): SimSettings {
  return {
    people: clampTo(SIM_LIMITS.people, input.people, Math.round),
    rounds: clampTo(SIM_LIMITS.rounds, input.rounds, Math.round),
    capUsd: clampTo(SIM_LIMITS.capUsd, input.capUsd, (n) => Math.round(n * 100) / 100)
  }
}

/** One call for the personas, one per turn, one for the report. */
export const callCount = (people: number, rounds: number): number => 1 + people * rounds + 1

export const ideaIssue = (idea: string): 'short' | null => (idea.trim().length < IDEA_MIN ? 'short' : null)

export function cutNotes<T extends { path: string; text: string }>(notes: readonly T[]): T[] {
  return notes.slice(0, SIM_NOTES.max).map((n) => ({ ...n, text: n.text.slice(0, SIM_NOTES.chars) }))
}

const stanceOf = (value: unknown): Stance => (STANCES.includes(value as Stance) ? (value as Stance) : 'undecided')

/** The JSON a model wrote, even inside prose or a code fence; null when there is none. */
function jsonIn(text: string, open: '[' | '{'): unknown {
  const close = open === '[' ? ']' : '}'
  const start = text.indexOf(open)
  const end = text.lastIndexOf(close)
  if (start < 0 || end <= start) return null
  try {
    return JSON.parse(text.slice(start, end + 1))
  } catch {
    return null
  }
}

const str = (value: unknown): string => (typeof value === 'string' ? value.trim() : '')

/** AC-1.1, AC-1.4: exactly `count` personas, each with a name and a profile; anything else is null. */
export function parsePersonas(text: string, count: number): Omit<Persona, 'id'>[] | null {
  const list = jsonIn(text, '[')
  if (!Array.isArray(list) || list.length !== count) return null
  const personas = list.map((p: Record<string, unknown>) => ({ name: cutWords(str(p?.name), 60), profile: str(p?.profile), stance: stanceOf(p?.stance) }))
  return personas.every((p) => p.name && p.profile) ? personas : null
}

/** The post of an answer JSON.parse refused: unescaped quotes inside it, or cut off by the output limit (AC-2.6). */
function looseTurn(text: string): Record<string, unknown> | null {
  const start = text.search(/"post"\s*:\s*"/)
  if (start < 0) return null
  const body = text.slice(text.indexOf('"', text.indexOf(':', start)) + 1)
  // The post ends where the next key starts; without one the answer was cut off and the post runs to its end.
  const next = body.search(/"\s*,\s*"(stance|replyTo)"\s*:/)
  const post = (next >= 0 ? body.slice(0, next) : body.replace(/"?\s*}?\s*$/, '')).replace(/\\"/g, '"')
  const field = (key: string) => body.match(new RegExp(`"${key}"\\s*:\\s*"([^"]*)"`))?.[1]
  return { post, stance: field('stance'), replyTo: field('replyTo'), cut: next < 0 }
}

/** AC-2.1, AC-2.2, AC-2.6, BR-4: a whole post with a stance; a reply to an unknown post becomes a new post; a missing stance keeps `last`; an answer cut off by the output limit comes back flagged `cut`, never trimmed. */
export function parseTurn(text: string, postIds: readonly string[], last: Stance = 'undecided'): { text: string; stance: Stance; replyTo?: string; cut?: true } | null {
  const parsed = jsonIn(text, '{') as Record<string, unknown> | null
  const turn = parsed && typeof parsed.post === 'string' ? parsed : looseTurn(text)
  const post = str(turn?.post)
  if (!turn || !post) return null
  const replyTo = str(turn.replyTo)
  return {
    text: post,
    stance: turn.stance === undefined ? last : stanceOf(turn.stance),
    ...(replyTo && postIds.includes(replyTo) ? { replyTo } : {}),
    ...(turn.cut ? { cut: true as const } : {})
  }
}

/** US-5, BR-17: one of the three things the company's head proposes to simulate. */
export interface IdeaProposal {
  title: string
  product: string
  price: string
  audience: string
}

/** AC-6.1, AC-6.4: exactly three proposals, every field filled; anything else is null. */
export function parseProposals(text: string): IdeaProposal[] | null {
  const list = jsonIn(text, '[')
  if (!Array.isArray(list) || list.length !== 3) return null
  const proposals = list.map((p: Record<string, unknown>) => ({ title: str(p?.title), product: str(p?.product), price: str(p?.price), audience: str(p?.audience) }))
  return proposals.every((p) => p.title && p.product && p.price && p.audience) ? proposals : null
}

/** AC-6.2: the idea text a picked proposal fills the form with, whole. */
export function ideaFromProposal(p: IdeaProposal, language: Language): string {
  const end = (text: string) => (/[.!?]$/.test(text) ? text : `${text}.`)
  return translate(language, 'simulation.proposal.idea', { title: p.title, product: end(p.product), price: end(p.price), audience: end(p.audience) })
}

/** AC-7.2, BR-18: only a run that ended with a report can go to a company meeting. */
export const canTakeToMeeting = (sim: Pick<Simulation, 'status' | 'reportPath'>): boolean => !!sim.reportPath && (sim.status === 'done' || sim.status === 'stopped' || sim.status === 'capped')

/** AC-2.5: the same order every round, the order the personas were created in. */
export const turnOrder = (sim: Pick<Simulation, 'personas'>, _round: number): string[] => sim.personas.map((p) => p.id)

/** AC-2.3: the facts in force in a round. */
export const factsFor = (facts: readonly SimFact[], round: number): string[] => facts.filter((f) => f.round <= round).map((f) => f.text)

/** BR-10: for, against and undecided after each round; round 0 is the starting stances. */
export function stanceByRound(sim: Pick<Simulation, 'personas' | 'posts' | 'round'>): { round: number; for: number; against: number; undecided: number }[] {
  const current = new Map(sim.personas.map((p) => [p.id, p.stance]))
  const count = (round: number) => {
    const row = { round, for: 0, against: 0, undecided: 0 }
    for (const stance of current.values()) row[stance]++
    return row
  }
  const last = Math.max(sim.round, ...sim.posts.map((p) => p.round), 0)
  const rows = [count(0)]
  for (let round = 1; round <= last; round++) {
    for (const post of sim.posts) if (post.round === round) current.set(post.personaId, post.stance)
    rows.push(count(round))
  }
  return rows
}

/** `Simulaciones/<date time> <idea>.md`, or `Simulations/…`: the folder that exists, the language's own when neither does. */
export function reportPath(language: Language, date: Date, idea: string, exists: (name: string) => boolean): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  const stamp = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}${pad(date.getMinutes())}`
  const folder = resolveName(language, namesOf('names.simulationsDir'), exists)
  // Windows rejects these characters, every control character, and a name ending in a dot or a space.
  const safe = Array.from(idea, (c) => (c.charCodeAt(0) < 32 || '\\/:*?"<>|'.includes(c) ? '-' : c))
    .join('')
    .slice(0, 60)
    .replace(/[. ]+$/, '')
  return `${folder}/${stamp} ${safe}.md`
}

/** BR-10, AC-4.3: the report note; without a summary it still holds the timeline. */
export function reportNote(sim: Simulation, summary: string | null, language: Language): string {
  const t = translate
  const name = (id: string) => sim.personas.find((p) => p.id === id)?.name ?? id
  const stance = (s: Stance) => t(language, `simulation.stance.${s}`)
  const idea = sim.idea.trim()
  const out: string[] = [`# ${t(language, 'simulation.report.title', { idea: cutWords(idea.split('\n')[0], 80) })}`, '', `> ${t(language, 'simulation.report.disclaimer')}`, '']
  out.push(`## ${t(language, 'simulation.report.idea')}`, '', idea, '')
  if (sim.notes.length) out.push(`## ${t(language, 'simulation.report.background')}`, '', ...sim.notes.map((n) => `- [[${n.replace(/\.md$/, '')}]]`), '')
  out.push(
    `## ${t(language, 'simulation.report.settings')}`,
    '',
    t(language, 'simulation.report.settingsLine', { people: sim.settings.people, rounds: sim.settings.rounds, model: sim.settings.model.model, cap: sim.settings.capUsd.toFixed(2), status: t(language, `simulation.status.${sim.status}`) }),
    '',
    t(language, 'simulation.report.spend', { amount: sim.spentUsd.toFixed(4) }),
    ''
  )
  out.push(`## ${t(language, 'simulation.report.summary')}`, '', summary?.trim() || t(language, 'simulation.report.noSummary'), '')
  out.push(`## ${t(language, 'simulation.report.personas')}`, '', ...sim.personas.map((p) => `- **${p.name}** — ${p.profile} (${stance(p.stance)})`), '')
  out.push(`## ${t(language, 'simulation.report.stances')}`, '', ...stanceByRound(sim).map((r) => `- ${t(language, 'simulation.report.stanceLine', { round: r.round, for: r.for, against: r.against, undecided: r.undecided })}`), '')
  if (sim.facts.length) out.push(`## ${t(language, 'simulation.report.facts')}`, '', ...sim.facts.map((f) => `- ${t(language, 'simulation.report.factLine', { round: f.round, text: f.text })}`), '')
  out.push(`## ${t(language, 'simulation.report.timeline')}`, '')
  const rounds = [...new Set(sim.posts.map((p) => p.round))].sort((a, b) => a - b)
  for (const round of rounds) {
    out.push(`### ${t(language, 'simulation.report.round', { round })}`, '')
    for (const post of sim.posts.filter((p) => p.round === round)) {
      const reply = post.replyTo ? ` ↪ ${name(sim.posts.find((p) => p.id === post.replyTo)?.personaId ?? '')}` : ''
      out.push(`- **${name(post.personaId)}**${reply} (${stance(post.stance)}): ${post.text}`)
    }
    out.push('')
  }
  return `${out.join('\n').trimEnd()}\n`
}

/** BR-12: nothing resumes after a restart; a run cut short shows what it had. */
export const interruptOnLoad = (sims: Simulation[]): Simulation[] => sims.map((s) => (s.status === 'running' ? { ...s, status: 'interrupted' } : s))
