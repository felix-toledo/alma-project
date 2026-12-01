// Independent verification of spec 045 (PWA install button): exhaustive reducer walk plus event-order cases on the capture.
import { describe, expect, it, vi } from 'vitest'
import { createInstallCapture, type InstallAction, type InstallState, installReducer, installView } from '../src/remote-client/lib/install'

const actions: InstallAction[] = [{ type: 'event' }, { type: 'prompt' }, { type: 'outcome', outcome: 'accepted' }, { type: 'outcome', outcome: 'dismissed' }, { type: 'threw' }, { type: 'installed' }]
const start: InstallState = { phase: 'idle', hasEvent: false }

// every state reachable from the first screen, by breadth-first walk (so only states the page can really be in)
function reachable(): InstallState[] {
  const seen = new Map<string, InstallState>([[JSON.stringify(start), start]])
  const queue = [start]
  while (queue.length) {
    const s = queue.shift() as InstallState
    for (const a of actions) {
      const n = installReducer(s, a)
      const k = JSON.stringify(n)
      if (!seen.has(k)) {
        seen.set(k, n)
        queue.push(n)
      }
    }
  }
  return [...seen.values()]
}

describe('install reducer over every reachable state (045)', () => {
  const states = reachable()

  it('AC-1.8 (045) installed hides everything, from every reachable state', () => {
    for (const s of states) expect(installView(s, true)).toBe('none')
  })

  it('BR-1 AC-1.3 (045) a button is only ever drawn when an event is kept and no dialog is open', () => {
    for (const s of states) if (installView(s, false) === 'button') expect(s).toEqual({ phase: 'idle', hasEvent: true })
  })

  it('AC-1.5 (045) done is absorbing: no action brings the button or the busy state back', () => {
    for (const s of states.filter((x) => x.phase === 'done')) for (const a of actions) expect(installView(installReducer(s, a), false), JSON.stringify(a)).toBe('done')
  })

  it('AC-1.4 (045) busy exists only while prompting, and a prompt from a state with no event never starts a dialog', () => {
    for (const s of states) {
      expect(installView(s, false) === 'busy').toBe(s.phase === 'prompting')
      if (!s.hasEvent) expect(installReducer(s, { type: 'prompt' }).phase).not.toBe('prompting')
    }
  })

  it('AC-1.9 AC-1.6 (045) after a throw or a dismissal there is no button until a new event arrives', () => {
    const prompting: InstallState = { phase: 'prompting', hasEvent: true }
    for (const a of [{ type: 'threw' }, { type: 'outcome', outcome: 'dismissed' }] as InstallAction[]) {
      const after = installReducer(prompting, a)
      expect(installView(after, false)).toBe('none')
      expect(installReducer(after, { type: 'prompt' })).toBe(after)
      expect(installView(installReducer(after, { type: 'event' }), false)).toBe('button')
    }
  })

  it('AC-1.4 (045) an outcome with no dialog open is ignored (a stale userChoice cannot flip an idle or finished screen)', () => {
    for (const s of states.filter((x) => x.phase !== 'prompting')) for (const outcome of ['accepted', 'dismissed'] as const) expect(installReducer(s, { type: 'outcome', outcome })).toBe(s)
  })

  it('AC-1.1 (045) an event on an idle screen with an event already kept changes nothing (no re-render storm)', () => {
    const s: InstallState = { phase: 'idle', hasEvent: true }
    expect(installReducer(s, { type: 'event' })).toBe(s)
  })
})

function fakeEvent(over: { prompt?: () => Promise<void>; choice?: () => Promise<{ outcome: 'accepted' | 'dismissed' }> } = {}) {
  const ev = new Event('beforeinstallprompt', { cancelable: true })
  const prompt = vi.fn(over.prompt ?? (async () => undefined))
  Object.assign(ev, { prompt })
  Object.defineProperty(ev, 'userChoice', { get: over.choice ?? (() => Promise.resolve({ outcome: 'accepted' as const })) })
  return { ev, prompt }
}
const rig = () => {
  const target = new EventTarget()
  const capture = createInstallCapture()
  capture.start(target)
  return { target, capture }
}
const tick = () => new Promise((r) => setTimeout(r, 0))

describe('install capture event order (045)', () => {
  it('AC-1.1 (045) an event that fired before start() is not seen, but one after it is kept even with no subscriber', () => {
    const target = new EventTarget()
    target.dispatchEvent(fakeEvent().ev)
    const capture = createInstallCapture()
    capture.start(target)
    expect(installView(capture.getState(), false)).toBe('none')
    target.dispatchEvent(fakeEvent().ev)
    expect(installView(capture.getState(), false)).toBe('button')
  })

  it('AC-1.1 (045) a late event, after the person already saw the instructions, brings the button; its default is prevented', () => {
    const { target, capture } = rig()
    expect(installView(capture.getState(), false)).toBe('none')
    const late = fakeEvent()
    const prevented = vi.spyOn(late.ev, 'preventDefault')
    target.dispatchEvent(late.ev)
    expect(prevented).toHaveBeenCalledTimes(1)
    expect(installView(capture.getState(), false)).toBe('button')
  })

  it('AC-1.4 (045) a double tap in the same tick calls prompt() once; a tap after a dismissal calls nothing', async () => {
    const { target, capture } = rig()
    const f = fakeEvent({ choice: async () => ({ outcome: 'dismissed' as const }) })
    target.dispatchEvent(f.ev)
    await Promise.all([capture.prompt(), capture.prompt(), capture.prompt()])
    expect(f.prompt).toHaveBeenCalledTimes(1)
    await capture.prompt()
    expect(f.prompt).toHaveBeenCalledTimes(1)
  })

  it('AC-1.4 (045) the button is busy for the whole time the dialog is open, then none after a dismissal', async () => {
    const { target, capture } = rig()
    let close: () => void = () => undefined
    const f = fakeEvent({ choice: () => new Promise((r) => (close = () => r({ outcome: 'dismissed' as const }))) })
    target.dispatchEvent(f.ev)
    const p = capture.prompt()
    await tick()
    expect(installView(capture.getState(), false)).toBe('busy')
    close()
    await p
    expect(installView(capture.getState(), false)).toBe('none')
  })

  it('AC-1.8 (045) already installed (standalone): whatever fired, the view is none', async () => {
    const { target, capture } = rig()
    target.dispatchEvent(fakeEvent().ev)
    await capture.prompt()
    target.dispatchEvent(new Event('appinstalled'))
    expect(installView(capture.getState(), true)).toBe('none')
  })

  it('AC-1.5 (045) appinstalled with no event is done; an event afterwards brings no button, though its default is still prevented', () => {
    const { target, capture } = rig()
    target.dispatchEvent(new Event('appinstalled'))
    const f = fakeEvent()
    const prevented = vi.spyOn(f.ev, 'preventDefault')
    target.dispatchEvent(f.ev)
    expect(prevented).toHaveBeenCalledTimes(1)
    expect(installView(capture.getState(), false)).toBe('done')
  })

  it('AC-1.9 (045) a throw leaves the page usable: a later event, then a good prompt, installs', async () => {
    const { target, capture } = rig()
    target.dispatchEvent(fakeEvent({ prompt: () => Promise.reject(new Error('used')) }).ev)
    await capture.prompt()
    expect(installView(capture.getState(), false)).toBe('none')
    const ok = fakeEvent()
    target.dispatchEvent(ok.ev)
    await capture.prompt()
    expect(ok.prompt).toHaveBeenCalledTimes(1)
    expect(installView(capture.getState(), false)).toBe('done')
  })

  it('AC-1.7 (045) the second event replaces the first: the tap prompts the newest event only', async () => {
    const { target, capture } = rig()
    const a = fakeEvent()
    const b = fakeEvent()
    target.dispatchEvent(a.ev)
    target.dispatchEvent(b.ev)
    await capture.prompt()
    expect(a.prompt).not.toHaveBeenCalled()
    expect(b.prompt).toHaveBeenCalledTimes(1)
  })

  it('AC-1.1 (045) a subscriber is told once per real change, and not after it unsubscribes', async () => {
    const { target, capture } = rig()
    const l = vi.fn()
    const off = capture.subscribe(l)
    target.dispatchEvent(fakeEvent().ev)
    target.dispatchEvent(fakeEvent().ev)
    expect(l).toHaveBeenCalledTimes(1)
    await capture.prompt()
    expect(l).toHaveBeenCalledTimes(3)
    off()
    target.dispatchEvent(new Event('appinstalled'))
    expect(l).toHaveBeenCalledTimes(3)
  })
})
