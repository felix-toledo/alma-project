import { describe, expect, it } from 'vitest'
import { coveredFamilies, dropScheduled, renderScheduled, scheduledItems } from '../src/shared/initiative/scheduled'
import type { Routine, RoutineState } from '../src/shared/types'

const at = (h: number, m = 0) => new Date(2026, 11, 2, h, m, 0)
const routine = (over: Partial<Routine>): Routine => ({ id: 'r', name: 'r', agentId: 'a', workspace: '', prompt: '', schedule: { kind: 'daily', time: '06:00', days: [] }, enabled: true, createdAt: at(0).getTime() - 5 * 86_400_000, ...over })
const mailRoutine = routine({ id: 'mail', name: 'Morning mail', prompt: 'Leé mis correos nuevos y haceme un resumen' })
const milanesas = routine({ id: 'mil', name: 'milanesas', action: 'reminder', prompt: 'dar vuelta las milanesas', schedule: { kind: 'daily', time: '12:00', days: [] } })
const cand = (over: Partial<{ itemKey: string; category: string; text: string }> = {}) => ({ itemKey: 'k', category: 'other', text: 'something', ...over })

describe('what is already scheduled is not announced (spec 035 group 10)', () => {
  it('AC-10.4 (035) the list carries next run and last run, as data', () => {
    const states: Record<string, RoutineState> = { mail: { lastRunAt: at(6).getTime() - 86_400_000 } }
    const items = scheduledItems([mailRoutine, milanesas], states, at(5, 30))
    expect(items.map((i) => [i.kind, i.label, i.nextAt])).toEqual([
      ['routine', 'Morning mail', at(6).getTime()],
      ['reminder', 'dar vuelta las milanesas', at(12).getTime()]
    ])
    const lines = renderScheduled(items)
    expect(lines[0]).toContain('Morning mail')
    expect(lines[0]).toContain('next')
    expect(lines[0]).toContain('last')
    expect(scheduledItems([{ ...mailRoutine, enabled: false }], {}, at(5, 30))).toEqual([])
  })

  it('AC-10.3 (035) a mail routine about to fire covers mail; one more than 2 hours away does not', () => {
    expect([...coveredFamilies(scheduledItems([mailRoutine], {}, at(5, 30)), at(5, 30))]).toEqual(['mail'])
    expect(coveredFamilies(scheduledItems([mailRoutine], {}, at(3, 30)), at(3, 30)).size).toBe(0)
    // A routine that touches no known source covers nothing, and a reminder never covers a source.
    expect(coveredFamilies(scheduledItems([routine({ prompt: 'water the plants' })], {}, at(5, 30)), at(5, 30)).size).toBe(0)
  })

  it('AC-10.3 (035) owner case: the heartbeat at 5:30 does not report on mail that the 6:00 routine reads', () => {
    const items = scheduledItems([mailRoutine], {}, at(5, 30))
    expect(dropScheduled([cand({ category: 'mail', text: 'You have 3 new mails' }), cand({ text: 'Tenés correos de Juan sin leer' })], items, at(5, 30))).toEqual([])
    expect(dropScheduled([cand({ text: 'The dentist is at 9' })], items, at(5, 30))).toHaveLength(1)
  })

  it('AC-10.1 (035) a reminder never becomes an initiative', () => {
    expect(dropScheduled([cand({ category: 'reminder' })], [], at(12))).toEqual([])
    // Owner case: the milanesas reminder fired at 12:00; any restatement is dropped whatever its category.
    const fired = scheduledItems([milanesas], { mil: { lastRunAt: at(12).getTime() } }, at(12, 40))
    expect(dropScheduled([cand({ text: 'Acordate de dar vuelta las milanesas' })], fired, at(12, 40))).toEqual([])
    // Still ahead today: the reminder will notify itself.
    expect(dropScheduled([cand({ text: 'En un rato: dar vuelta las milanesas' })], scheduledItems([milanesas], {}, at(10)), at(10))).toEqual([])
    expect(dropScheduled([cand({ text: 'The dentist is at 9' })], fired, at(12, 40))).toHaveLength(1)
  })

  it('AC-10.2 (035) a routine own result is not restated after it ran today or just before it runs', () => {
    const ran = scheduledItems([mailRoutine], { mail: { lastRunAt: at(6).getTime() } }, at(9))
    expect(dropScheduled([cand({ text: 'Morning mail found 2 urgent items' })], ran, at(9))).toEqual([])
    const soon = scheduledItems([routine({ name: 'Weekly report', prompt: 'write it', schedule: { kind: 'daily', time: '07:00', days: [] } })], {}, at(6))
    expect(dropScheduled([cand({ text: 'Your Weekly report is coming' })], soon, at(6))).toEqual([])
    // Next run far away and last run yesterday: it is fair game.
    const later = scheduledItems([routine({ name: 'Weekly report', prompt: 'write it', schedule: { kind: 'daily', time: '20:00', days: [] } })], { r: { lastRunAt: at(20).getTime() - 86_400_000 } }, at(9))
    expect(dropScheduled([cand({ text: 'Your Weekly report is stale' })], later, at(9))).toHaveLength(1)
  })
})
