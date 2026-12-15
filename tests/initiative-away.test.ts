import { describe, expect, it } from 'vitest'
import { AWAY_IDLE_SEC, awayFromDesktop, STALE_ACTIVITY_MS } from '../src/shared/initiative/away'

const now = 1_000_000_000

describe('away from the desktop (spec 035 T58)', () => {
  it('AC-3.4 (035) away defers the desktop only: locked, or idle over 10 minutes; unknown or stale is not away', () => {
    expect(awayFromDesktop(undefined, now)).toBe(false)
    expect(awayFromDesktop({ locked: true, idleSec: 0, at: now }, now)).toBe(true)
    expect(awayFromDesktop({ locked: false, idleSec: AWAY_IDLE_SEC, at: now }, now)).toBe(false)
    expect(awayFromDesktop({ locked: false, idleSec: AWAY_IDLE_SEC + 1, at: now }, now)).toBe(true)
    expect(awayFromDesktop({ locked: false, idleSec: 5, at: now }, now)).toBe(false)
    // A reading main stopped refreshing says nothing about now, whatever it said; a clock moved backwards neither.
    expect(awayFromDesktop({ locked: true, idleSec: 9999, at: now - STALE_ACTIVITY_MS - 1 }, now)).toBe(false)
    expect(awayFromDesktop({ locked: true, idleSec: 9999, at: now + 1 }, now)).toBe(false)
    expect(awayFromDesktop({ locked: true, idleSec: Number.NaN, at: now }, now)).toBe(true)
    expect(awayFromDesktop({ locked: false, idleSec: Number.NaN, at: now }, now)).toBe(false)
  })
})
