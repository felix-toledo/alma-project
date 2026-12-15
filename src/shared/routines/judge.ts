import * as z from 'zod/v4'
import { spotlight } from '../contacts/spotlight'
import { translate } from '../i18n/messages'
import { describeSchedule } from '../schedule'
import type { Routine } from '../types'
import type { RoutineRequest, Verdict } from './equivalence'

export const JudgeAnswerSchema = z.record(z.string(), z.enum(['same', 'retime', 'similar', 'different']))

const FENCE = /^```(?:json)?\s*([\s\S]*?)\s*```$/

/** The whole answer or nothing: one verdict per candidate, no more, no less, no repeated id, no text around it. */
export function parseJudgeAnswer(raw: string, candidateIds: readonly string[]): ReadonlyMap<string, Verdict> | null {
  const body = raw.trim()
  let json: unknown
  try {
    json = JSON.parse(FENCE.exec(body)?.[1] ?? body)
  } catch {
    return null
  }
  const parsed = JudgeAnswerSchema.safeParse(json)
  if (!parsed.success) return null
  // JSON.parse keeps only the last of a repeated key and the record drops `__proto__`, so the keys are read from the text:
  // every value is a string (the schema says so), so the string literals alternate key, value, key, value.
  const literals = (FENCE.exec(body)?.[1] ?? body).match(/"(?:[^"\\]|\\.)*"/g) ?? []
  const keys = literals.filter((_, i) => i % 2 === 0).map((literal) => JSON.parse(literal) as string)
  if (keys.length !== candidateIds.length || new Set(keys).size !== keys.length || !candidateIds.every((id) => keys.includes(id))) return null
  return new Map(Object.entries(parsed.data))
}

const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim()

/** The request and every candidate go inside one external-data frame: a routine's text can come from a mail or a page. */
export function judgePrompt(request: RoutineRequest, candidates: readonly Routine[], random: () => number): { system: string; prompt: string } {
  const when = (schedule: Routine['schedule']) => describeSchedule({ schedule } as Routine, 'en')
  const lines = [
    `REQUEST kind=${request.kind} schedule=${when(request.schedule)} agent=${request.agentId ?? '-'} name=${oneLine(request.name ?? '')} text=${oneLine(request.text)}`,
    ...candidates.map(
      (r) => `CANDIDATE id=${r.id} kind=${r.action === 'reminder' ? 'reminder' : 'task'}${r.enabled ? '' : ' paused'} schedule=${when(r.schedule)} agent=${r.agentId} name=${oneLine(r.name)} text=${oneLine(r.prompt)}`
    )
  ]
  const { block } = spotlight(lines.join('\n'), random, { who: 'the saved routines and the request', channel: 'routines' })
  return { system: translate('en', 'tool.routine.judge.system'), prompt: translate('en', 'tool.routine.judge.prompt', { data: block }) }
}

export type JudgeResult =
  | { kind: 'verdicts'; verdicts: ReadonlyMap<string, Verdict> }
  | { kind: 'unavailable'; reason: 'no-key' | 'offline' | 'blocked' | 'cap' | 'error' | 'invalid' }

/** What the create tools see of the judge; tests put a fake behind it. */
export interface RoutineJudgePort {
  judge(request: RoutineRequest, candidates: readonly Routine[], signal: AbortSignal): Promise<JudgeResult>
}
