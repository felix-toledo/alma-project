import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { en } from '../src/remote-client/i18n/en'
import { es } from '../src/remote-client/i18n/es'
import { createInstallCapture, type InstallAction, type InstallState, installReducer, installView } from '../src/remote-client/lib/install'

const idle: InstallState = { phase: 'idle', hasEvent: false }
const ready: InstallState = { phase: 'idle', hasEvent: true }
const prompting: InstallState = { phase: 'prompting', hasEvent: true }
const done: InstallState = { phase: 'done', hasEvent: false }
const run = (state: InstallState, ...actions: InstallAction[]): InstallState => actions.reduce(installReducer, state)

describe('install reducer: the transition table (spec 045 plan §3)', () => {
  it.each<[string, InstallState, InstallAction, InstallState]>([
    ['idle,false + event', idle, { type: 'event' }, ready],
    ['idle,true + event (a later event replaces the kept one)', ready, { type: 'event' }, ready],
    ['idle,true + prompt', ready, { type: 'prompt' }, prompting],
    ['idle,false + prompt (nothing to prompt)', idle, { type: 'prompt' }, idle],
    ['prompting + prompt (once only)', prompting, { type: 'prompt' }, prompting],
    ['prompting + accepted', prompting, { type: 'outcome', outcome: 'accepted' }, done],
    ['prompting + dismissed', prompting, { type: 'outcome', outcome: 'dismissed' }, idle],
    ['prompting + threw', prompting, { type: 'threw' }, idle],
    ['idle + threw', ready, { type: 'threw' }, idle],
    ['idle,false + installed', idle, { type: 'installed' }, done],
    ['prompting + installed', prompting, { type: 'installed' }, done],
    ['done + installed', done, { type: 'installed' }, done],
    ['prompting + event (the dialog is open)', prompting, { type: 'event' }, prompting],
    ['done + event (no button comes back)', done, { type: 'event' }, done],
  ])('AC-1.4 (045) %s', (_name, from, action, to) => {
    expect(installReducer(from, action)).toEqual(to)
  })

  it('AC-1.6 (045) dismissed hides the button and keeps the instructions', () => {
    expect(installView(run(ready, { type: 'prompt' }, { type: 'outcome', outcome: 'dismissed' }), false)).toBe('none')
  })

  it('AC-1.7 (045) a later event after a dismissal shows the button again', () => {
    const dismissed = run(ready, { type: 'prompt' }, { type: 'outcome', outcome: 'dismissed' })
    expect(installView(run(dismissed, { type: 'event' }), false)).toBe('button')
    expect(installView(run(dismissed, { type: 'event' }, { type: 'prompt' }, { type: 'outcome', outcome: 'accepted' }), false)).toBe('done')
  })

  it('AC-1.4 (045) a second tap while the dialog is open does nothing, and the view is busy', () => {
    const once = run(ready, { type: 'prompt' })
    expect(run(once, { type: 'prompt' })).toBe(once)
    expect(installView(once, false)).toBe('busy')
  })

  it('AC-1.9 (045) a prompt() that throws removes the button and shows nothing new', () => {
    expect(installView(run(ready, { type: 'prompt' }, { type: 'threw' }), false)).toBe('none')
  })

  it('AC-1.8 (045) installed hides everything whatever the state', () => {
    for (const phase of ['idle', 'prompting', 'done'] as const) {
      for (const hasEvent of [false, true]) expect(installView({ phase, hasEvent }, true)).toBe('none')
    }
  })

  it('AC-1.2 (045) a kept event on the not-installed screen is the button view', () => {
    expect(installView(ready, false)).toBe('button')
  })

  it('AC-1.3 (045) no kept event is the none view', () => {
    expect(installView(idle, false)).toBe('none')
  })

  it('AC-1.5 (045) accepted and appinstalled end in the done view', () => {
    expect(installView(run(prompting, { type: 'outcome', outcome: 'accepted' }), false)).toBe('done')
    expect(installView(run(idle, { type: 'installed' }), false)).toBe('done')
  })
})

function fakeEvent(over: { prompt?: () => Promise<void>; userChoice?: () => Promise<{ outcome: 'accepted' | 'dismissed' }> } = {}) {
  const ev = new Event('beforeinstallprompt', { cancelable: true })
  const prompt = vi.fn(over.prompt ?? (async () => undefined))
  const preventDefault = vi.spyOn(ev, 'preventDefault')
  Object.assign(ev, { prompt })
  Object.defineProperty(ev, 'userChoice', { get: over.userChoice ?? (() => Promise.resolve({ outcome: 'accepted' as const })) })
  return { ev, prompt, preventDefault }
}
const rig = () => {
  const target = new EventTarget()
  const capture = createInstallCapture()
  capture.start(target)
  return { target, capture }
}
const flush = () => new Promise((r) => setTimeout(r, 0))

describe('install capture (spec 045)', () => {
  it('AC-1.1 (045) the event is captured, its default prevented, and one that fired before anyone subscribed is kept', () => {
    const { target, capture } = rig()
    const first = fakeEvent()
    target.dispatchEvent(first.ev)
    expect(first.preventDefault).toHaveBeenCalledTimes(1)
    const listener = vi.fn()
    capture.subscribe(listener)
    expect(installView(capture.getState(), false)).toBe('button')
    const second = fakeEvent()
    target.dispatchEvent(second.ev)
    expect(second.preventDefault).toHaveBeenCalledTimes(1)
    expect(capture.getState()).toEqual({ phase: 'idle', hasEvent: true })
  })

  it('AC-1.1 (045) start is idempotent and the state keeps its reference between changes', () => {
    const { target, capture } = rig()
    capture.start(target)
    const before = capture.getState()
    const f = fakeEvent()
    target.dispatchEvent(f.ev)
    const after = capture.getState()
    expect(after).not.toBe(before)
    target.dispatchEvent(fakeEvent().ev)
    expect(capture.getState()).toBe(after)
    expect(f.preventDefault).toHaveBeenCalledTimes(1)
  })

  it('AC-1.4 (045) a tap calls prompt() once and a second tap while the dialog is open does nothing', async () => {
    const { target, capture } = rig()
    const f = fakeEvent()
    target.dispatchEvent(f.ev)
    const a = capture.prompt()
    const b = capture.prompt()
    expect(capture.getState().phase).toBe('prompting')
    await Promise.all([a, b])
    expect(f.prompt).toHaveBeenCalledTimes(1)
    await capture.prompt()
    expect(f.prompt).toHaveBeenCalledTimes(1)
  })

  it('AC-1.4 (045) prompt with no event is a no-op', async () => {
    const { capture } = rig()
    await capture.prompt()
    expect(capture.getState()).toEqual({ phase: 'idle', hasEvent: false })
  })

  it('AC-1.5 (045) accepted and appinstalled both end in the done view', async () => {
    const a = rig()
    a.target.dispatchEvent(fakeEvent().ev)
    await a.capture.prompt()
    expect(installView(a.capture.getState(), false)).toBe('done')
    const b = rig()
    b.target.dispatchEvent(new Event('appinstalled'))
    expect(installView(b.capture.getState(), false)).toBe('done')
    const c = rig()
    const f = fakeEvent({ userChoice: () => flush().then(() => ({ outcome: 'dismissed' as const })) })
    c.target.dispatchEvent(f.ev)
    const p = c.capture.prompt()
    c.target.dispatchEvent(new Event('appinstalled'))
    await p
    expect(installView(c.capture.getState(), false)).toBe('done')
    c.target.dispatchEvent(fakeEvent().ev)
    expect(installView(c.capture.getState(), false)).toBe('done')
  })

  it('AC-1.5 (045) the capture never touches the URL, and nothing is stored or sent (BR-2, BR-4, AC-2.4)', () => {
    const source = readFileSync(join(__dirname, '..', 'src', 'remote-client', 'lib', 'install.ts'), 'utf8')
    for (const word of ['location', 'history', 'hash', 'localStorage', 'sessionStorage', 'indexedDB', 'document.cookie']) expect(source).not.toContain(word)
  })

  it('AC-2.4 (045) lib/install.ts makes no network request', () => {
    const source = readFileSync(join(__dirname, '..', 'src', 'remote-client', 'lib', 'install.ts'), 'utf8')
    for (const word of ['fetch', 'XMLHttpRequest', 'sendBeacon', 'WebSocket']) expect(source).not.toContain(word)
  })

  it('AC-1.7 (045) a dismissal hides the button and a later event brings it back', async () => {
    const { target, capture } = rig()
    target.dispatchEvent(fakeEvent({ userChoice: async () => ({ outcome: 'dismissed' as const }) }).ev)
    await capture.prompt()
    expect(installView(capture.getState(), false)).toBe('none')
    const later = fakeEvent()
    target.dispatchEvent(later.ev)
    expect(installView(capture.getState(), false)).toBe('button')
    await capture.prompt()
    expect(later.prompt).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['a rejecting prompt', { prompt: () => Promise.reject(new Error('used')) }],
    ['a rejecting userChoice', { userChoice: () => Promise.reject(new Error('gone')) }],
    [
      'a synchronous throw',
      {
        prompt: () => {
          throw new Error('refused')
        },
      },
    ],
  ])('AC-1.9 (045) a prompt() that throws removes the button and shows nothing new: %s', async (_n, over) => {
    const { target, capture } = rig()
    target.dispatchEvent(fakeEvent(over).ev)
    await capture.prompt()
    expect(capture.getState()).toEqual({ phase: 'idle', hasEvent: false })
    expect(installView(capture.getState(), false)).toBe('none')
  })

  it('AC-1.1 (045) subscribers hear every change and can unsubscribe', () => {
    const { target, capture } = rig()
    const listener = vi.fn()
    const off = capture.subscribe(listener)
    target.dispatchEvent(fakeEvent().ev)
    expect(listener).toHaveBeenCalledTimes(1)
    off()
    target.dispatchEvent(new Event('appinstalled'))
    expect(listener).toHaveBeenCalledTimes(1)
  })
})

describe('install capture wiring (spec 045)', () => {
  it('AC-1.1 (045) main.tsx starts the capture before it renders', () => {
    const source = readFileSync(join(__dirname, '..', 'src', 'remote-client', 'main.tsx'), 'utf8')
    const start = source.indexOf('installCapture.start(window)')
    expect(start).toBeGreaterThan(-1)
    expect(start).toBeLessThan(source.indexOf('createRoot('))
  })
})

describe('install texts (spec 045)', () => {
  it('AC-1.2 (045) the install keys exist in es and en', () => {
    expect(es['remote.pwa.install']).toBe('Instalar app')
    expect(en['remote.pwa.install']).toBe('Install app')
    expect(es['remote.pwa.install.done']).toBe('Listo. Abrí Alma desde la pantalla de inicio para seguir con el emparejamiento.')
    expect(en['remote.pwa.install.done']).toBe('Done. Open Alma from your home screen to continue pairing.')
  })
})

describe('manifest after the install change (spec 045)', () => {
  it('AC-2.2 (045) the shipped manifest still has no start_url and display standalone', () => {
    const manifest = JSON.parse(readFileSync(join(__dirname, '..', 'src', 'remote-client', 'public', 'manifest.webmanifest'), 'utf8'))
    expect(manifest).not.toHaveProperty('start_url')
    expect(manifest.display).toBe('standalone')
  })
})
