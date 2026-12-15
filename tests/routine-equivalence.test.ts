import { describe, expect, it } from 'vitest'
import { chooseCandidates, fallbackOutcome, combineVerdicts, type Verdict, exactVerdict, JUDGE_CANDIDATE_CAP, normaliseText, sameSchedule, type RoutineRequest } from '../src/shared/routines/equivalence'
import type { Routine, RoutineSchedule } from '../src/shared/types'

const NOW = Date.UTC(2026, 11, 15, 12, 0)
const daily = (time = '10:00', days: number[] = [1]): RoutineSchedule => ({ kind: 'daily', time, days })

function saved(over: Partial<Routine> = {}): Routine {
  return {
    id: 'rutina-aaaaaa',
    name: 'Call the dentist',
    agentId: 'alma',
    workspace: '',
    prompt: 'Call the dentist',
    schedule: daily(),
    enabled: true,
    createdAt: NOW - 1000,
    action: 'reminder',
    ...over
  }
}

const reminder = (text: string, schedule = daily()): RoutineRequest => ({ kind: 'reminder', schedule, text })

describe('routine equivalence (058)', () => {
  it('AC-1.2 same reminder after normalisation', () => {
    expect(normaliseText('  Llamár   al\r\nDENTISTA!! ')).toBe('llamar al dentista')
    expect(normaliseText('¿Call the dentist?')).toBe('call the dentist')
    const list = [saved()]
    expect(exactVerdict(reminder('  CALL   the dentist. '), list, NOW)).toEqual({ kind: 'same', match: list[0] })
    expect(exactVerdict(reminder('Call the dentist at noon'), list, NOW)).toEqual({ kind: 'none' })
    expect(exactVerdict(reminder('call the dentist', daily('11:00')), list, NOW)).toEqual({ kind: 'none' })
    const empty = [saved({ prompt: '...' })]
    expect(normaliseText('!!! ...')).toBe('')
    expect(exactVerdict(reminder('???'), empty, NOW)).toEqual({ kind: 'none' })
  })

  it('AC-1.3 schedules that are the same', () => {
    const all = [0, 1, 2, 3, 4, 5, 6]
    expect(sameSchedule(daily('09:00', []), daily('09:00', all))).toBe(true)
    expect(sameSchedule(daily('09:00', [1, 2]), daily('09:00', [2, 1]))).toBe(true)
    expect(sameSchedule(daily('09:00', [1, 2]), daily('09:00', [1, 3]))).toBe(false)
    expect(sameSchedule(daily('09:00'), daily('09:01'))).toBe(false)
    expect(sameSchedule({ kind: 'interval', minutes: 30 }, { kind: 'interval', minutes: 30 })).toBe(true)
    expect(sameSchedule({ kind: 'interval', minutes: 30 }, { kind: 'interval', minutes: 60 })).toBe(false)
    const at = Date.UTC(2026, 11, 20, 10, 0)
    expect(sameSchedule({ kind: 'once', at }, { kind: 'once', at: at + 30_000 })).toBe(true)
    expect(sameSchedule({ kind: 'once', at }, { kind: 'once', at: at + 60_000 })).toBe(false)
    expect(sameSchedule({ kind: 'interval', minutes: 30 }, daily())).toBe(false)
  })

  const task = (text: string, over: Partial<RoutineRequest> = {}): RoutineRequest => ({ kind: 'task', schedule: daily(), text, name: 'Morning news', agentId: 'alma', ...over })
  const savedTask = (over: Partial<Routine> = {}) => saved({ id: 'rutina-tttttt', name: 'Morning news', prompt: 'Summarise the news in my folder', action: 'task', ...over })

  it('AC-1.4 same agent, same schedule, same task or name', () => {
    const list = [savedTask()]
    expect(exactVerdict(task('summarise THE news in my folder.'), list, NOW)).toEqual({ kind: 'same', match: list[0] })
    expect(exactVerdict(task('something else entirely', { name: 'morning NEWS' }), list, NOW)).toEqual({ kind: 'same', match: list[0] })
    expect(exactVerdict(task('Summarise the news in my folder', { agentId: 'other' }), list, NOW)).toEqual({ kind: 'none' })
    expect(exactVerdict(task('something else entirely', { name: 'other name' }), list, NOW)).toEqual({ kind: 'none' })
    expect(exactVerdict(task('Summarise the news in my folder', { schedule: daily('11:00') }), list, NOW)).toEqual({ kind: 'none' })
    const legacy = [savedTask({ action: undefined })]
    expect(exactVerdict(task('Summarise the news in my folder'), legacy, NOW).kind).toBe('same')
  })

  it('AC-1.5 a reminder and a task are never equivalent', () => {
    expect(exactVerdict(reminder('Summarise the news in my folder'), [savedTask()], NOW)).toEqual({ kind: 'none' })
    expect(exactVerdict(task('Call the dentist', { name: 'Call the dentist' }), [saved()], NOW)).toEqual({ kind: 'none' })
  })

  it('AC-1.1 exact verdict reads no clock, file or model', () => {
    const once: RoutineSchedule = { kind: 'once', at: NOW + 3_600_000 }
    const list = [saved({ schedule: once })]
    const before = JSON.stringify(list)
    const a = exactVerdict(reminder('Call the dentist', once), list, NOW)
    expect(a.kind).toBe('same')
    expect(exactVerdict(reminder('Call the dentist', once), list, NOW)).toEqual(a)
    // only `now` moves the answer: an hour later the one-off has fired
    expect(exactVerdict(reminder('Call the dentist', once), list, NOW + 7_200_000)).toEqual({ kind: 'none' })
    expect(JSON.stringify(list)).toBe(before)
  })

  it('AC-1.7 fired one-offs are skipped', () => {
    const past: RoutineSchedule = { kind: 'once', at: NOW - 3_600_000 }
    expect(exactVerdict(reminder('Call the dentist', past), [saved({ schedule: past })], NOW)).toEqual({ kind: 'none' })
    expect(exactVerdict(reminder('Call the dentist'), [], NOW)).toEqual({ kind: 'none' })
    expect(exactVerdict(reminder('Nothing like it'), [saved()], NOW)).toEqual({ kind: 'none' })
  })

  it('AC-1.6 candidates', () => {
    const list = [
      saved({ id: 'old', createdAt: 1 }),
      saved({ id: 'paused', createdAt: 5, enabled: false }),
      saved({ id: 'fired', createdAt: 9, schedule: { kind: 'once', at: NOW - 1 } }),
      savedTask({ id: 'task', createdAt: 8 }),
      saved({ id: 'new', createdAt: 7, prompt: 'Something else' })
    ]
    expect(chooseCandidates(reminder('x'), list, NOW).map((r) => r.id)).toEqual(['new', 'paused', 'old'])
    const taskList = [savedTask({ id: 'mine', createdAt: 1 }), savedTask({ id: 'theirs', agentId: 'other', createdAt: 2 }), saved()]
    expect(chooseCandidates(task('x'), taskList, NOW).map((r) => r.id)).toEqual(['mine'])
    expect(chooseCandidates(reminder('x'), [], NOW)).toEqual([])
    expect(chooseCandidates(reminder('x'), [savedTask()], NOW)).toEqual([])
    expect(JUDGE_CANDIDATE_CAP).toBe(50)

    const many = Array.from({ length: 51 }, (_, i) => saved({ id: `r${i}`, createdAt: 100 + i, schedule: daily('08:00', [2]), prompt: `other ${i}` }))
    const close = saved({ id: 'close', createdAt: 1 }) // oldest, but same schedule as the request
    const got = chooseCandidates(reminder('x'), [...many, close], NOW)
    expect(got).toHaveLength(50)
    expect(got.map((r) => r.id)).toContain('close')
    expect(got.map((r) => r.id)).not.toContain('r0')
    expect(got[0].id).toBe('r50')
  })

  it('AC-1.8 combination order', () => {
    const a = saved({ id: 'a', createdAt: 1 })
    const b = saved({ id: 'b', createdAt: 2 })
    const c = saved({ id: 'c', createdAt: 3 })
    const d = saved({ id: 'd', createdAt: 4 })
    const cands = [d, c, b, a]
    const req = reminder('x')
    const judged = (v: Record<string, Verdict>) => new Map(Object.entries(v))
    const none = { kind: 'none' } as const
    // an exact same wins and the verdicts are not even read
    expect(combineVerdicts({ kind: 'same', match: a }, cands, judged({ a: 'different', b: 'different', c: 'different', d: 'different' }), req)).toEqual({ kind: 'same', matches: [a], by: 'exact' })
    // judge same beats retime and similar; the same one comes first
    expect(combineVerdicts(none, cands, judged({ a: 'same', b: 'retime', c: 'similar', d: 'similar' }), req)).toEqual({ kind: 'same', matches: [a, b, d], by: 'judge' })
    expect(combineVerdicts(none, cands, judged({ a: 'different', b: 'retime', c: 'similar', d: 'different' }), req)).toEqual({ kind: 'retime', matches: [b, c], by: 'judge' })
    expect(combineVerdicts(none, cands, judged({ a: 'similar', b: 'different', c: 'different', d: 'similar' }), req)).toEqual({ kind: 'similar', matches: [d, a], by: 'judge' })
    expect(combineVerdicts(none, cands, judged({ a: 'different', b: 'different', c: 'different', d: 'different' }), req)).toEqual({ kind: 'none' })
    // at most three matches, newest first
    expect(combineVerdicts(none, cands, judged({ a: 'similar', b: 'similar', c: 'similar', d: 'similar' }), req)).toEqual({ kind: 'similar', matches: [d, c, b], by: 'judge' })
    // an answer that skips a candidate is not a valid answer: the fallback decides
    expect(combineVerdicts(none, cands, judged({ a: 'different' }), req)).toEqual(combineVerdicts(none, cands, null, req))
  })

  it('AC-1.9 fallback never creates when something is close', () => {
    const sameTime = saved({ id: 'a', prompt: 'Llamar al dentista', createdAt: 1 })
    const sameWords = saved({ id: 'b', schedule: daily('18:00'), createdAt: 2 })
    const far = saved({ id: 'c', prompt: 'Water the plants', schedule: daily('07:00'), createdAt: 3 })
    const req = reminder('Call the dentist')
    expect(fallbackOutcome(req, [sameTime])).toEqual({ kind: 'similar', matches: [sameTime], by: 'fallback' })
    expect(fallbackOutcome(req, [sameWords])).toEqual({ kind: 'retime', matches: [sameWords], by: 'fallback' })
    expect(fallbackOutcome(req, [sameTime, sameWords, far])).toEqual({ kind: 'retime', matches: [sameWords], by: 'fallback' })
    expect(fallbackOutcome(req, [far])).toEqual({ kind: 'none' })
    expect(fallbackOutcome(req, [])).toEqual({ kind: 'none' })
    // two wordings of one idea are never called the same by code
    expect(fallbackOutcome(reminder('Llamar al dentista', daily('18:00')), [sameWords]).kind).toBe('similar')
    const four = ['w', 'x', 'y', 'z'].map((id, i) => saved({ id, prompt: `Other ${id}`, createdAt: i }))
    expect(fallbackOutcome(req, four)).toMatchObject({ kind: 'similar', matches: [four[3], four[2], four[1]] })
  })

  it('AC-1.10 adversarial inputs', () => {
    const broken = [null, {}, { id: 'x', prompt: 5 }, { ...saved(), schedule: undefined }, { ...saved(), schedule: { kind: 'nope' } }] as unknown as Routine[]
    const good = saved({ id: 'good' })
    expect(() => exactVerdict(reminder('Call the dentist'), [...broken, good], NOW)).not.toThrow()
    expect(exactVerdict(reminder('Call the dentist'), [...broken, good], NOW)).toEqual({ kind: 'same', match: good })
    expect(chooseCandidates(reminder('x'), [...broken, good], NOW)).toEqual([good])
    expect(exactVerdict(reminder(''), [saved({ prompt: '' })], NOW)).toEqual({ kind: 'none' })
    expect(exactVerdict(task('', { name: '' }), [savedTask({ prompt: '', name: '' })], NOW)).toEqual({ kind: 'none' })
    const long = 'palabra '.repeat(200_000)
    expect(exactVerdict(reminder(long), [saved({ prompt: long })], NOW).kind).toBe('same')
    expect(exactVerdict(task('Run it\r\nnow', { name: 'n1' }), [savedTask({ prompt: 'run it\nnow', name: 'n2' })], NOW).kind).toBe('same')
    // a verdict for an id that is not a candidate is ignored, and one for another kind of entry is only read for candidates
    const cand = saved({ id: 'cand' })
    const stranger = savedTask({ id: 'stranger' })
    const out = combineVerdicts({ kind: 'none' }, [cand], new Map<string, Verdict>([['cand', 'different'], ['stranger', 'same']]), reminder('x'))
    expect(out).toEqual({ kind: 'none' })
    expect(combineVerdicts({ kind: 'none' }, [stranger].filter(() => false), new Map([['stranger', 'same']]), reminder('x'))).toEqual({ kind: 'none' })
  })

  it('AC-6.2 the exact functions read no state and call no model', () => {
    const list = Object.freeze([Object.freeze(saved({ id: 'a' })), Object.freeze(saved({ id: 'b', createdAt: 5 }))])
    const req = Object.freeze(reminder('Other words'))
    const out = combineVerdicts({ kind: 'none' }, chooseCandidates(req, list, NOW), new Map<string, Verdict>([['a', 'similar'], ['b', 'similar']]), req)
    expect(out).toMatchObject({ kind: 'similar' })
    expect(() => fallbackOutcome(req, list)).not.toThrow()
    expect(() => exactVerdict(req, list, NOW)).not.toThrow()
    expect(list.map((r) => r.id)).toEqual(['a', 'b'])
  })
})
