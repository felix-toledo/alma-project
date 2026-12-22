import { describe, expect, it } from 'vitest'
import { RunAborts } from '../src/main/run-aborts'

describe('RunAborts', () => {
  it('AC-6.13 two calls of one key share one signal, so a cancel ends both and neither is orphaned', () => {
    const aborts = new RunAborts()
    const first = aborts.begin('t')
    const second = aborts.begin('t')
    expect(second.signal).toBe(first.signal)
    aborts.cancel('t')
    expect(first.signal.aborted).toBe(true)
    expect(second.signal.aborted).toBe(true)
  })

  it('AC-7.6 a cancel reaches only its own key, and a later call starts clean once every call ended', () => {
    const aborts = new RunAborts()
    const mine = aborts.begin('a')
    const other = aborts.begin('b')
    aborts.cancel('a')
    expect(mine.signal.aborted).toBe(true)
    expect(other.signal.aborted).toBe(false)
    mine.end()
    const next = aborts.begin('a')
    expect(next.signal.aborted).toBe(false)
  })

  it('AC-6.13 a call that ended first does not drop the controller of the one still running', () => {
    const aborts = new RunAborts()
    const first = aborts.begin('t')
    const second = aborts.begin('t')
    first.end()
    aborts.cancel('t')
    expect(second.signal.aborted).toBe(true)
    second.end()
    expect(aborts.begin('t').signal.aborted).toBe(false)
  })

  it('AC-6.13 a call that starts after a cancel gets a fresh signal, and the old call ending does not drop it', () => {
    const aborts = new RunAborts()
    const old = aborts.begin('t')
    aborts.cancel('t')
    const fresh = aborts.begin('t')
    expect(fresh.signal.aborted).toBe(false)
    old.end()
    aborts.cancel('t')
    expect(fresh.signal.aborted).toBe(true)
  })
})
