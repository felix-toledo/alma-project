import { describe, expect, it } from 'vitest'
import { type HandoffState, modelMayObserve, nextHandoff } from '../src/shared/browser/handoff'

const idle: HandoffState = { kind: 'idle' }
const agent: HandoffState = { kind: 'agent' }
const person = (since: number, reason?: string): HandoffState => ({ kind: 'person', since, ...(reason ? { reason } : {}) })

describe('browser handoff', () => {
  it('AC-3.4 the agent asks and the person has the browser', () => {
    expect(nextHandoff(idle, { type: 'agent-asks', reason: 'password', now: 5 })).toEqual({ state: person(5, 'password') })
    expect(nextHandoff(agent, { type: 'agent-asks', reason: 'code', now: 7 })).toEqual({ state: person(7, 'code') })
  })
  it('AC-3.5 the person takes control at any moment, with no reason', () => {
    expect(nextHandoff(agent, { type: 'person-takes', now: 9 })).toEqual({ state: person(9) })
    expect(nextHandoff(idle, { type: 'person-takes', now: 9 })).toEqual({ state: person(9) })
  })
  it('AC-3.6 give back returns the browser to the agent', () => {
    expect(nextHandoff(person(1, 'x'), { type: 'give-back' })).toEqual({ state: agent, outcome: 'given-back' })
    expect(nextHandoff(agent, { type: 'give-back' })).toEqual({ state: agent })
  })
  it('AC-3.7 ten minutes without an answer is a timeout, one millisecond less is not', () => {
    expect(nextHandoff(person(1000), { type: 'tick', now: 1000 + 599_999 })).toEqual({ state: person(1000) })
    expect(nextHandoff(person(1000), { type: 'tick', now: 1000 + 600_000 })).toEqual({ state: agent, outcome: 'timeout' })
    expect(nextHandoff(agent, { type: 'tick', now: 10 ** 9 })).toEqual({ state: agent })
  })
  it('AC-3.4 stop ends the hand-over as cancelled', () => {
    expect(nextHandoff(person(1), { type: 'stop' })).toEqual({ state: idle, outcome: 'cancelled' })
    expect(nextHandoff(agent, { type: 'stop' })).toEqual({ state: idle })
  })
  it('BR-7 a second request while the person has the browser is ignored', () => {
    const had = person(1, 'first')
    expect(nextHandoff(had, { type: 'agent-asks', reason: 'second', now: 50 })).toEqual({ state: had })
  })
  it('AC-3.4 modelMayObserve is false only while the person has the browser', () => {
    expect(modelMayObserve(idle)).toBe(true)
    expect(modelMayObserve(agent)).toBe(true)
    expect(modelMayObserve(person(1))).toBe(false)
  })
})
