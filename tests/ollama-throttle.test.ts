import { describe, expect, it } from 'vitest'
import { shouldEmitProgress } from '../src/shared/ollama/throttle'

describe('progress throttle', () => {
  const at = (ms: number, value: number | null, step = 'download') => ({ at: ms, value, step })

  it('AC-1.3 the first progress and a change of step always go out', () => {
    expect(shouldEmitProgress(null, at(0, 0))).toBe(true)
    expect(shouldEmitProgress(at(0, 0.5), at(1, 0.5, 'verify'))).toBe(true)
    expect(shouldEmitProgress(at(0, null), at(1, 0.2))).toBe(true)
  })

  it('AC-1.3 a chunk inside 250 ms and under 1% is dropped', () => {
    expect(shouldEmitProgress(at(0, 0.5), at(100, 0.505))).toBe(false)
    expect(shouldEmitProgress(at(0, 0.5), at(249, 0.5))).toBe(false)
  })

  it('AC-1.3 250 ms later or a 1% move goes out', () => {
    expect(shouldEmitProgress(at(0, 0.5), at(250, 0.5001))).toBe(true)
    expect(shouldEmitProgress(at(0, 0.5), at(10, 0.51))).toBe(true)
    expect(shouldEmitProgress(at(0, 0.5), at(10, 0.49))).toBe(true)
  })
})
