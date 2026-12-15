import type { Routine, RoutineSchedule } from '../types'

export interface RoutineRequest {
  kind: 'reminder' | 'task'
  schedule: RoutineSchedule
  text: string
  name?: string
  agentId?: string
}
export type ExactVerdict = { kind: 'none' } | { kind: 'same'; match: Routine }

/** Case, accents, whitespace and punctuation at the ends do not make two texts different. */
export function normaliseText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')
}

const MINUTE = 60_000
const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6]

export function sameSchedule(a: RoutineSchedule, b: RoutineSchedule): boolean {
  if (a.kind === 'interval') return b.kind === 'interval' && a.minutes === b.minutes
  if (a.kind === 'once') return b.kind === 'once' && Math.floor(a.at / MINUTE) === Math.floor(b.at / MINUTE)
  if (b.kind !== 'daily' || a.time !== b.time) return false
  const days = (d: number[]) => [...new Set(d.length === 0 ? ALL_DAYS : d)].sort().join()
  return days(a.days) === days(b.days)
}

const kindOf = (r: Routine): RoutineRequest['kind'] => (r.action === 'reminder' ? 'reminder' : 'task')

function equal(a: string, b: string): boolean {
  const x = normaliseText(a)
  return x !== '' && x === normaliseText(b)
}

function sameWords(request: RoutineRequest, r: Routine): boolean {
  return equal(request.text, r.prompt) || (request.kind === 'task' && equal(request.name ?? '', r.name))
}

function isSame(request: RoutineRequest, r: Routine): boolean {
  if (kindOf(r) !== request.kind || !sameSchedule(r.schedule, request.schedule)) return false
  return (request.kind === 'reminder' || r.agentId === request.agentId) && sameWords(request, r)
}

/** Settings come from disk: an entry that is not shaped like a routine is skipped, never thrown on. */
function wellFormed(r: Routine | null): boolean {
  const kind = r?.schedule?.kind
  return typeof r?.prompt === 'string' && typeof r.name === 'string' && (kind === 'daily' || kind === 'interval' || kind === 'once')
}

/** A one-off whose moment has passed can never fire again (run state is not an input here), so it is not compared. */
const canStillFire = (r: Routine, now: number): boolean => wellFormed(r) && (r.schedule.kind !== 'once' || r.schedule.at >= now)

export function exactVerdict(request: RoutineRequest, saved: readonly Routine[], now: number): ExactVerdict {
  const match = saved.find((r) => canStillFire(r, now) && isSame(request, r))
  return match ? { kind: 'same', match } : { kind: 'none' }
}

export const JUDGE_CANDIDATE_CAP = 50

/** What the judge may see: same kind (and agent for a task), paused included, fired one-offs out, newest first. */
export function chooseCandidates(request: RoutineRequest, saved: readonly Routine[], now: number): Routine[] {
  const text = normaliseText(request.text)
  const pool = saved.filter(
    (r) => canStillFire(r, now) && kindOf(r) === request.kind && (request.kind === 'reminder' || r.agentId === request.agentId)
  )
  const close = (r: Routine) => sameSchedule(r.schedule, request.schedule) || (text !== '' && normaliseText(r.prompt) === text)
  const newestFirst = (a: Routine, b: Routine) => b.createdAt - a.createdAt
  if (pool.length <= JUDGE_CANDIDATE_CAP) return pool.sort(newestFirst)
  const best = [...pool.filter(close).sort(newestFirst), ...pool.filter((r) => !close(r)).sort(newestFirst)]
  return best.slice(0, JUDGE_CANDIDATE_CAP).sort(newestFirst)
}

export type Verdict = 'same' | 'retime' | 'similar' | 'different'
export type Outcome = { kind: 'none' } | { kind: 'same' | 'retime' | 'similar'; matches: Routine[]; by: 'exact' | 'judge' | 'fallback' }

const MAX_MATCHES = 3
const RANK: Record<Verdict, number> = { same: 0, retime: 1, similar: 2, different: 3 }

/** Code alone: same words at another time is `retime`, same time with other words is `similar`; it never decides two wordings mean the same. */
export function fallbackOutcome(request: RoutineRequest, candidates: readonly Routine[]): Outcome {
  const newest = (list: Routine[]) => list.sort((a, b) => b.createdAt - a.createdAt).slice(0, MAX_MATCHES)
  const retime = candidates.filter((r) => sameWords(request, r) && !sameSchedule(r.schedule, request.schedule))
  if (retime.length > 0) return { kind: 'retime', matches: newest(retime), by: 'fallback' }
  const similar = candidates.filter((r) => sameSchedule(r.schedule, request.schedule))
  return similar.length > 0 ? { kind: 'similar', matches: newest(similar), by: 'fallback' } : { kind: 'none' }
}

/** Exact same wins; then the judge's strongest verdict; an unusable judge answer (null or one that skips a candidate) falls back to code. */
export function combineVerdicts(
  exact: ExactVerdict,
  candidates: readonly Routine[],
  judged: ReadonlyMap<string, Verdict> | null,
  request: RoutineRequest
): Outcome {
  if (exact.kind === 'same') return { kind: 'same', matches: [exact.match], by: 'exact' }
  if (candidates.length === 0) return { kind: 'none' }
  if (!judged || candidates.some((c) => !judged.has(c.id))) return fallbackOutcome(request, candidates)
  const verdict = (r: Routine) => judged.get(r.id) as Verdict
  const matches = candidates
    .filter((r) => verdict(r) !== 'different')
    .sort((x, y) => RANK[verdict(x)] - RANK[verdict(y)] || y.createdAt - x.createdAt)
  if (matches.length === 0) return { kind: 'none' }
  return { kind: verdict(matches[0]) as 'same' | 'retime' | 'similar', matches: matches.slice(0, MAX_MATCHES), by: 'judge' }
}

/** Later id -> the earlier id it duplicates, by the exact check only; never a model (AC-5.1). */
export function duplicateOf(saved: readonly Routine[], now: number): ReadonlyMap<string, string> {
  const found = new Map<string, string>()
  const earlier: Routine[] = []
  for (const r of [...saved].filter((x) => canStillFire(x, now)).sort((a, b) => a.createdAt - b.createdAt)) {
    const request: RoutineRequest = { kind: kindOf(r), schedule: r.schedule, text: r.prompt, name: r.name, agentId: r.agentId }
    const same = exactVerdict(request, earlier, now)
    if (same.kind === 'same') found.set(r.id, same.match.id)
    earlier.push(r)
  }
  return found
}
