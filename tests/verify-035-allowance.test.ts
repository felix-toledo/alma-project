// Independent verification of spec 035 AC-9.4 / BR-19 / Q27 (the daily allowance).
import { describe, expect, it } from 'vitest'
import { allowanceFromAverage, averagePrompts, dailyAllowance, daysOfUse, recordPrompt } from '../src/shared/initiative/allowance'

const day = (d: number, h = 12, m = 0) => new Date(2026, 10, d, h, m, 0)
function usageOf(perDay: Record<number, number>): Record<string, number> {
  let u: Record<string, number> = {}
  for (const [d, n] of Object.entries(perDay)) for (let i = 0; i < n; i++) u = recordPrompt(u, day(Number(d)))
  return u
}

describe('daily allowance AC-9.4', () => {
  it('AC-9.4 no usage and fewer than 5 days of use give 5, however heavy', () => {
    expect(dailyAllowance({}, day(10))).toBe(5)
    expect(dailyAllowance(usageOf({ 6: 100, 7: 100, 8: 100, 9: 100 }), day(10))).toBe(5)
  })
  it('AC-9.4 from 5 days of use it is ceil(avg/3): avg 1 -> 1, 3 -> 1, 3.4 -> 2, 10 -> 4', () => {
    expect(dailyAllowance(usageOf({ 5: 1, 6: 1, 7: 1, 8: 1, 9: 1 }), day(10))).toBe(1)
    expect(dailyAllowance(usageOf({ 5: 3, 6: 3, 7: 3, 8: 3, 9: 3 }), day(10))).toBe(1)
    expect(dailyAllowance(usageOf({ 5: 4, 6: 3, 7: 3, 8: 3, 9: 4 }), day(10))).toBe(2)
    expect(dailyAllowance(usageOf({ 5: 10, 6: 10, 7: 10, 8: 10, 9: 10 }), day(10))).toBe(4)
  })
  it('AC-9.4 the pure mapping for A = 0.4, 3, 10 (A below 1 cannot come from 5 days of use, so the spec example 0.4 is only reachable through this function)', () => {
    expect(allowanceFromAverage(0.4)).toBe(1)
    expect(allowanceFromAverage(3)).toBe(1)
    expect(allowanceFromAverage(10)).toBe(4)
  })
  it('AC-9.4 a day without prompts is not a day of use', () => {
    const u = { ...usageOf({ 5: 2, 6: 2, 7: 2, 8: 2 }), '2026-11-09': 0 }
    expect(daysOfUse(u, day(10))).toBe(4)
    expect(dailyAllowance(u, day(10))).toBe(5)
  })
  it('AC-9.4 only the last 5 days of use count: an old heavy day is ignored', () => {
    const u = usageOf({ 1: 300, 5: 3, 6: 3, 7: 3, 8: 3, 9: 3 })
    expect(averagePrompts(u, day(10))).toBe(3)
    expect(dailyAllowance(u, day(10))).toBe(1)
  })
  it('AC-9.4 the 02:00 edge: a prompt at 01:59 belongs to the previous day, 02:00 to the new one', () => {
    const a = recordPrompt({}, day(10, 1, 59))
    expect(Object.keys(a)).toEqual(['2026-11-09'])
    const b = recordPrompt(a, day(10, 2, 0))
    expect(Object.keys(b).sort()).toEqual(['2026-11-09', '2026-11-10'])
  })
  it('AC-9.4 the edge decides whether there are 4 or 5 days of use', () => {
    let u = usageOf({ 5: 1, 6: 1, 7: 1 })
    u = recordPrompt(u, day(9, 1, 59))
    expect(daysOfUse(u, day(9))).toBe(4)
    u = recordPrompt(u, day(9, 2, 0))
    expect(daysOfUse(u, day(9))).toBe(5)
  })
  it('AC-9.4 a clock moved backwards never lowers days of use nor the allowance', () => {
    const u = usageOf({ 5: 10, 6: 10, 7: 10, 8: 10, 9: 10 })
    expect(dailyAllowance(u, day(2))).toBe(4)
    expect(daysOfUse(u, day(2))).toBe(5)
    expect(recordPrompt(u, day(1))['2026-11-09']).toBe(10)
  })
})
