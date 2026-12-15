import { describe, expect, it } from 'vitest'
import { doCallWouldCross, generationCallWouldCross } from '../src/shared/recommendation/cost'

describe('cost caps', () => {
  it('AC-6.7 Do caps', () => {
    const day = { spent: 0, next: 0.1, cap: 2 }
    expect(doCallWouldCross({ spent: 0.4, next: 0.1, cap: 0.5 }, day)).toBeNull()
    // an exact landing is allowed, even where floats drift (0.1 + 0.2 + 0.2 = 0.5000000000000001)
    expect(doCallWouldCross({ spent: 0.1 + 0.2, next: 0.2, cap: 0.5 }, day)).toBeNull()
    expect(doCallWouldCross({ spent: 0.4, next: 0.11, cap: 0.5 }, day)).toBe('task')
    expect(doCallWouldCross({ spent: 0, next: 0.1, cap: 0.5 }, { spent: 1.95, next: 0.1, cap: 2 })).toBe('day')
    // the task cap is named first when both are crossed
    expect(doCallWouldCross({ spent: 0.5, next: 0.1, cap: 0.5 }, { spent: 2, next: 0.1, cap: 2 })).toBe('task')
    // the day cap holds across tasks
    expect(doCallWouldCross({ spent: 0, next: 0.1, cap: 0.5 }, { spent: 1.9, next: 0.1, cap: 2 })).toBeNull()
  })
  it('AC-2.6 cap checked before the call', () => {
    expect(generationCallWouldCross({ spentToday: 0.09, capUsd: 0.1, next: 0.01 })).toBe(false)
    expect(generationCallWouldCross({ spentToday: 0.09, capUsd: 0.1, next: 0.02 })).toBe(true)
    // after a dream the night's cap holds too
    expect(generationCallWouldCross({ spentToday: 0, capUsd: 0.1, next: 0.05, night: { spent: 0.22, cap: 0.25 } })).toBe(true)
    expect(generationCallWouldCross({ spentToday: 0, capUsd: 0.1, next: 0.03, night: { spent: 0.22, cap: 0.25 } })).toBe(false)
  })
})
