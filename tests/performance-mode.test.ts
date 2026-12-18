import { describe, expect, it } from 'vitest'
import { performanceView, readPerformance } from '../src/shared/performance'

describe('performance mode (066)', () => {
  it('AC-1.2 the switch on stills the background and hides the robot', () => {
    expect(performanceView(true, { motion: true, robotVisible: true })).toEqual({ motion: false, robot: false, glass: false, decorations: false })
  })

  it("AC-2.1 the switch off gives back the person's own choices", () => {
    expect(performanceView(false, { motion: true, robotVisible: false })).toEqual({ motion: true, robot: false, glass: true, decorations: true })
    expect(performanceView(false, { motion: false, robotVisible: true })).toEqual({ motion: false, robot: true, glass: true, decorations: true })
  })

  it('AC-3.1 is off unless true was stored', () => {
    expect(readPerformance(null)).toBe(false)
    expect(readPerformance('true')).toBe(false)
    expect(readPerformance(1)).toBe(false)
    expect(readPerformance(true)).toBe(true)
  })
})
