import { beforeEach, describe, expect, it } from 'vitest'
import { deliver, discard, type InputSink, registerSink, reset } from '../src/main/input-sinks'

const SENTINEL = 'S3NT1N3L-pass'

const sink = (accept: InputSink['accept'] = async () => 'ok') => {
  const received: string[] = []
  let discarded = 0
  return {
    received,
    discarded: () => discarded,
    sink: { accept: async (value: string) => (received.push(value), accept(value)), discard: () => void discarded++ } satisfies InputSink
  }
}

describe('input sinks in main', () => {
  beforeEach(reset)

  it('AC-1.4 a sink gets the value once and a second delivery is refused; discard drops it', async () => {
    const a = sink()
    registerSink('r1', a.sink)
    await expect(deliver('r1', SENTINEL)).resolves.toBe('ok')
    await expect(deliver('r1', SENTINEL)).resolves.toBe('rejected')
    expect(a.received).toEqual([SENTINEL])
    // an unknown request is refused
    await expect(deliver('nope', SENTINEL)).resolves.toBe('rejected')
    // discard drops the sink: nothing can be delivered afterwards
    const b = sink()
    registerSink('r2', b.sink)
    discard('r2')
    expect(b.discarded()).toBe(1)
    await expect(deliver('r2', SENTINEL)).resolves.toBe('rejected')
    expect(b.received).toEqual([])
  })

  it('AC-1.4 a sink that rejects or throws returns rejected and the value is not in what comes back', async () => {
    const rejecting = sink(async () => 'rejected')
    registerSink('r3', rejecting.sink)
    await expect(deliver('r3', SENTINEL)).resolves.toBe('rejected')
    const throwing = sink(async (value) => {
      throw new Error(`typing ${value} failed`)
    })
    registerSink('r4', throwing.sink)
    const result = await deliver('r4', SENTINEL)
    expect(result).toBe('rejected')
    expect(String(result)).not.toContain(SENTINEL)
  })
})
