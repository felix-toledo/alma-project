import { describe, expect, it } from 'vitest'
import { waitUntilSettled } from '../src/shared/browser/settle'

function clock() {
  let t = 1000
  return { now: () => t, sleep: async (ms: number) => void (t += ms), at: () => t }
}

describe('browser settle', () => {
  it('AC-1.2 waits until the page stops changing, at most 10 s', async () => {
    const c = clock()
    const signal = new AbortController().signal
    // it changes for 1.2 s, then stays still
    const settled = await waitUntilSettled({ ...c, signal, sample: async () => String(Math.min(c.at(), 2200)) })
    expect(settled).toBe('settled')
    expect(c.at()).toBeGreaterThanOrEqual(2200 + 500)
    expect(c.at()).toBeLessThan(10_000)

    const c2 = clock()
    const start = c2.at()
    const forever = await waitUntilSettled({ ...c2, signal, sample: async () => String(c2.at()) })
    expect(forever).toBe('timeout')
    expect(c2.at() - start).toBe(10_000)
  })

  it('AC-1.2 an already still page settles after the quiet window and an abort ends the wait', async () => {
    const c = clock()
    expect(await waitUntilSettled({ ...c, signal: new AbortController().signal, sample: async () => 'same' })).toBe('settled')
    expect(c.at() - 1000).toBe(500)
    const ac = new AbortController()
    const c3 = clock()
    const aborted = waitUntilSettled({ ...c3, signal: ac.signal, sample: async () => String(c3.at()), sleep: async (ms) => { await c3.sleep(ms); ac.abort() } })
    expect(await aborted).toBe('aborted')
  })
})
