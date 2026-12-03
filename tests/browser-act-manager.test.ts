import { describe, expect, it } from 'vitest'
import { ACTIONS_PER_RUN } from '../src/shared/browser/limits'
import { COUNTRY, FILE, LINK, NAME, PASSWORD, RUN, rig, SAVE, SEARCH, SEND } from './support/browser-act-fake'

const SENTINEL = 'SENTINEL-4f9a'

describe('browser acting: click', () => {
  it('AC-1.1 click scrolls into view, clicks once at the center with real mouse events and returns address, title and changed flag', async () => {
    const r = rig()
    await r.open()
    const ref = await r.ref('Search', 'button')
    r.engine.last.clickEffect = () => {
      r.engine.last.url = 'https://shop.example/results'
    }
    const reply = await r.call({ action: 'browser.click', run: RUN, ref })
    expect(reply).toMatchObject({ ok: true, url: 'https://shop.example/results', title: 'Title', changed: true })
    expect(r.engine.last.of('click')).toEqual([expect.objectContaining({ node: SEARCH })])
    const again = await r.call({ action: 'browser.click', run: RUN, ref: await r.ref('Search', 'button') })
    expect(again).toMatchObject({ ok: true, changed: false })
  })

  it('AC-1.2 a gone, hidden, covered or disabled control fails with what was found and nothing is clicked or typed', async () => {
    const cases: [Partial<{ found: boolean; visible: boolean; covered: boolean; disabled: boolean }>, string][] = [
      [{ found: false }, 'not-found'],
      [{ visible: false }, 'hidden'],
      [{ covered: true }, 'covered'],
      [{ disabled: true }, 'disabled']
    ]
    for (const [probe, code] of cases) {
      const r = rig()
      await r.open()
      const button = await r.ref('Search', 'button')
      const field = await r.ref('Name')
      r.engine.last.probes.set(SEARCH, probe)
      r.engine.last.probes.set(NAME, probe)
      expect(await r.call({ action: 'browser.click', run: RUN, ref: button }), code).toMatchObject({ ok: false, code })
      expect(await r.call({ action: 'browser.type', run: RUN, ref: field, text: 'Ana' }), code).toMatchObject({ ok: false, code })
      expect(r.engine.last.events, code).toEqual([])
    }
  })

  it('AC-1.2 an expired ref says stale reference, read the page again', async () => {
    const r = rig()
    await r.open()
    const ref = await r.ref('Search', 'button')
    r.engine.last.tree_ = [{ role: 'RootWebArea', name: '', hidden: false, children: [{ role: 'heading', name: 'Another page', hidden: false, children: [] }] }]
    expect(await r.call({ action: 'browser.click', run: RUN, ref })).toMatchObject({ ok: false, code: 'stale-ref' })
    expect(r.engine.last.events).toEqual([])
  })

  it('AC-1.9 the manager refuses every action when the switch is off or the run is unattended', async () => {
    const off = rig((s) => {
      s.browser.actions = false
    })
    await off.open()
    expect(await off.call({ action: 'browser.click', run: RUN, ref: 'e1' })).toMatchObject({ ok: false, code: 'no-actions' })
    const unattended = rig()
    const run = { ...RUN, kind: 'unattended' as const }
    await unattended.call({ action: 'browser.open', run, url: 'https://shop.example/', maxChars: 15_000 })
    expect(await unattended.call({ action: 'browser.click', run, ref: 'e1' })).toMatchObject({ ok: false, code: 'no-actions' })
    expect(unattended.engine.last.events).toEqual([])
  })
})

describe('browser acting: type, press, select', () => {
  it('AC-1.3 type focuses and inserts; replace selects the old value first; the result never repeats another field value', async () => {
    const r = rig()
    await r.open()
    const name = await r.ref('Name')
    await r.call({ action: 'browser.type', run: RUN, ref: name, text: 'Ana' })
    expect(r.engine.last.events.map((e) => [e.kind, e.text ?? e.node])).toEqual([['focus', NAME], ['insert', 'Ana']])
    r.clearEvents()
    const reply = await r.call({ action: 'browser.type', run: RUN, ref: await r.ref('Name'), text: 'Beto', replace: true })
    expect(r.engine.last.events.map((e) => e.kind)).toEqual(['focus', 'select-content', 'insert'])
    expect(JSON.stringify(reply)).not.toContain('Ana')
    expect(JSON.stringify(reply)).not.toContain('Beto')
  })

  it('AC-1.3 type only goes into a text field', async () => {
    const r = rig()
    await r.open()
    expect(await r.call({ action: 'browser.type', run: RUN, ref: await r.ref('Search', 'button'), text: 'x' })).toMatchObject({ ok: false, code: 'not-text' })
  })

  it('AC-3.2 a password field is refused unless the last resort holds, and a card field by its autocomplete', async () => {
    const r = rig()
    await r.open()
    expect(await r.call({ action: 'browser.type', run: RUN, ref: await r.ref('Password'), text: 'hunter2' })).toMatchObject({ ok: false, code: 'secret-field' })
    r.engine.last.probes.set(NAME, { autocomplete: 'cc-number' })
    expect(await r.call({ action: 'browser.type', run: RUN, ref: await r.ref('Name'), text: '4242' })).toMatchObject({ ok: false, code: 'secret-field' })
    expect(r.engine.last.events).toEqual([])
  })

  it('AC-3.13 the last resort types into a refused field, but never on a site entered under the blocked-site exception', async () => {
    const r = rig()
    await r.open()
    const ok = await r.call({ action: 'browser.type', run: RUN, ref: await r.ref('Password'), text: 'hunter2', lastResort: true })
    expect(ok).toMatchObject({ ok: true })
    expect(r.engine.last.of('insert')).toHaveLength(1)
    const blocked = rig()
    await blocked.call({ action: 'browser.open', run: RUN, url: 'https://mychart.com/', maxChars: 15_000, entry: { host: 'mychart.com' } })
    expect(await blocked.call({ action: 'browser.type', run: RUN, ref: await blocked.ref('Password'), text: 'x', lastResort: true })).toMatchObject({ ok: false, code: 'secret-field' })
  })

  it('AC-3.3 the outline shows no field value except what Alma typed, masked if secret-like; password fields read (hidden)', async () => {
    const r = rig()
    await r.open()
    await r.call({ action: 'browser.type', run: RUN, ref: await r.ref('Name'), text: 'Ana' })
    const outline = (await r.call({ action: 'browser.read', run: RUN, maxChars: 15_000 }))
    const text = outline.ok ? outline.outline : ''
    expect(text).toContain('textbox "Name" = "Ana"')
    expect(text).toMatch(/textbox "Password" \(hidden\)/)
    expect(text).not.toMatch(/Country" =/)
    // a secret-looking value Alma typed is masked
    await r.call({ action: 'browser.type', run: RUN, ref: await r.ref('Name'), text: 'sk-abcdefghijklmnopqrstuvwxyz', replace: true })
    const masked = await r.call({ action: 'browser.read', run: RUN, maxChars: 15_000 })
    expect(masked.ok ? masked.outline : '').not.toContain('sk-abcdef')
  })

  it('AC-1.4 press sends an allowed key to the focused element; any combination, function key or other key is refused before sending', async () => {
    const r = rig()
    await r.open()
    expect(await r.call({ action: 'browser.press', run: RUN, key: 'Tab' })).toMatchObject({ ok: true })
    expect(await r.call({ action: 'browser.press', run: RUN, key: 'Shift+Tab' })).toMatchObject({ ok: true })
    expect(r.engine.last.of('key').map((e) => e.text)).toEqual(['Tab', 'Shift+Tab'])
    r.clearEvents()
    for (const key of ['Ctrl+L', 'Ctrl+W', 'Alt+Tab', 'Meta+R', 'F5', 'F12', 'a', 'Enter']) {
      expect(await r.call({ action: 'browser.press', run: RUN, key }), key).toMatchObject({ ok: false, code: 'key-refused' })
    }
    expect(r.engine.last.events).toEqual([])
  })

  it('AC-2.1 Enter in a form field and Space on a submit control send nothing and say to use browser_submit', async () => {
    const r = rig()
    await r.open()
    r.engine.last.focus_ = { insideForm: true, role: 'textbox', name: 'Name' }
    expect(await r.call({ action: 'browser.press', run: RUN, key: 'Enter' })).toMatchObject({ ok: false, code: 'use-submit' })
    r.engine.last.focus_ = { insideForm: true, role: 'button', name: 'Go', type: 'submit' }
    expect(await r.call({ action: 'browser.press', run: RUN, key: 'Space' })).toMatchObject({ ok: false, code: 'use-submit' })
    expect(r.engine.last.events).toEqual([])
  })

  it('AC-1.5 select chooses by visible label; an unknown label fails with the labels that exist', async () => {
    const r = rig()
    await r.open()
    const ref = await r.ref('Country', 'combobox')
    expect(await r.call({ action: 'browser.select', run: RUN, ref, label: 'Chile' })).toMatchObject({ ok: true })
    expect(r.engine.last.of('choose')).toEqual([expect.objectContaining({ node: COUNTRY, text: 'Chile' })])
    r.clearEvents()
    expect(await r.call({ action: 'browser.select', run: RUN, ref: await r.ref('Country', 'combobox'), label: 'Peru' })).toMatchObject({ ok: false, code: 'no-option', options: ['Argentina', 'Chile'] })
    expect(r.engine.last.events).toEqual([])
  })
})

describe('browser acting: Stop, Watch Mode and the limit', () => {
  it('AC-1.8 after Stop nothing is sent to the page: the signal is checked before every click, key and insertion', async () => {
    const r = rig()
    await r.open()
    const ref = await r.ref('Name')
    // Stop arrives while the control is being looked at: nothing is inserted
    const page = r.engine.last
    const probe = page.acting.probe
    page.acting.probe = async (n) => {
      page.stopCb()
      return probe(n)
    }
    expect(await r.call({ action: 'browser.type', run: RUN, ref, text: 'Ana' })).toMatchObject({ ok: false, code: 'cancelled' })
    expect(page.events.filter((e) => e.kind === 'insert' || e.kind === 'click' || e.kind === 'key')).toEqual([])
    expect(r.stops).toEqual([RUN.threadId])
  })

  it('AC-1.11 a hidden or minimized window sends nothing and the call fails; read tools still work; visible again works', async () => {
    const r = rig()
    await r.open()
    const ref = await r.ref('Search', 'button')
    for (const window of [{ visible: false, minimized: false }, { visible: true, minimized: true }]) {
      r.engine.last.window = window
      expect(await r.call({ action: 'browser.click', run: RUN, ref })).toMatchObject({ ok: false, code: 'window-hidden' })
      expect(await r.call({ action: 'browser.read', run: RUN, maxChars: 15_000 })).toMatchObject({ ok: true })
      expect(await r.call({ action: 'browser.press', run: RUN, key: 'Tab' })).toMatchObject({ ok: false, code: 'window-hidden' })
    }
    expect(r.engine.last.events).toEqual([])
    r.engine.last.window = { visible: true, minimized: false }
    expect(await r.call({ action: 'browser.click', run: RUN, ref: await r.ref('Search', 'button') })).toMatchObject({ ok: true })
  })

  it('AC-6.1 the 151st action fails with the limit; clicks, typing, keys, selections, submissions, uploads and secret inputs all count; reads and handoff do not', async () => {
    const r = rig()
    await r.open()
    const kinds = ['click', 'type', 'press'] as const
    for (let i = 0; i < ACTIONS_PER_RUN; i++) {
      const kind = kinds[i % 3]
      const reply =
        kind === 'click'
          ? await r.call({ action: 'browser.click', run: RUN, ref: await r.ref('Search', 'button') })
          : kind === 'type'
            ? await r.call({ action: 'browser.type', run: RUN, ref: await r.ref('Name'), text: 'a' })
            : await r.call({ action: 'browser.press', run: RUN, key: 'Tab' })
      expect(reply.ok, `${kind} ${i}`).toBe(true)
      if (i === 10) await r.call({ action: 'browser.look', run: RUN })
    }
    expect(await r.call({ action: 'browser.click', run: RUN, ref: await r.ref('Search', 'button') })).toMatchObject({ ok: false, code: 'action-limit', limit: ACTIONS_PER_RUN })
    expect(await r.call({ action: 'browser.press', run: RUN, key: 'Tab' })).toMatchObject({ ok: false, code: 'action-limit' })
    expect(await r.call({ action: 'browser.select', run: RUN, ref: await r.ref('Country', 'combobox'), label: 'Chile' })).toMatchObject({ ok: false, code: 'action-limit' })
    expect(await r.call({ action: 'browser.submit.snapshot', run: RUN, ref: await r.ref('Send', 'button') })).toMatchObject({ ok: false, code: 'action-limit' })
    expect(await r.call({ action: 'browser.secret.begin', run: RUN, ref: await r.ref('Password'), label: 'x' })).toMatchObject({ ok: false, code: 'action-limit' })
    expect(await r.call({ action: 'browser.read', run: RUN, maxChars: 15_000 })).toMatchObject({ ok: true })
  })
})

describe('browser acting: submissions', () => {
  it('AC-2.1 click on a submission sends nothing and says to use browser_submit', async () => {
    const r = rig()
    await r.open()
    r.engine.last.probes.set(SAVE, { insideForm: true, formKey: 'f1' })
    expect(await r.call({ action: 'browser.click', run: RUN, ref: await r.ref('Save', 'button') })).toMatchObject({ ok: false, code: 'use-submit' })
    r.engine.last.probes.set(SEARCH, { type: 'submit' })
    expect(await r.call({ action: 'browser.click', run: RUN, ref: await r.ref('Search', 'button') })).toMatchObject({ ok: false, code: 'use-submit' })
    expect(r.engine.last.events).toEqual([])
  })

  it('AC-2.8 a commit-word control is treated as a submission', async () => {
    const r = rig()
    await r.open()
    expect(await r.call({ action: 'browser.click', run: RUN, ref: await r.ref('Send', 'button') })).toMatchObject({ ok: false, code: 'use-submit' })
    expect(r.engine.last.events).toEqual([])
  })

  it('browser.submit.snapshot returns a snapshot id and the card facts; browser.submit with the same snapshot clicks exactly once and never retries', async () => {
    const r = rig()
    await r.open()
    await r.call({ action: 'browser.type', run: RUN, ref: await r.ref('Name'), text: 'Ana' })
    r.engine.last.probes.set(SEND, { insideForm: true, formKey: 'f1', formDestinationHost: 'pay.other.example' })
    const ref = await r.ref('Send', 'button')
    const snapshot = await r.call({ action: 'browser.submit.snapshot', run: RUN, ref })
    expect(snapshot.ok && snapshot.snapshot).toMatchObject({
      pageHost: 'shop.example',
      enteredBlocked: false,
      role: 'button',
      card: { origin: 'https://shop.example', pageTitle: 'Title', control: 'Send', destinationHost: 'pay.other.example', otherSite: true, fields: [{ label: 'Name', value: 'Ana' }], moreFields: 0 }
    })
    expect(r.engine.last.of('click')).toEqual([])
    const id = snapshot.ok && snapshot.snapshot ? snapshot.snapshot.id : ''
    expect(await r.call({ action: 'browser.submit', run: RUN, ref, snapshotId: id })).toMatchObject({ ok: true })
    expect(r.engine.last.of('click')).toHaveLength(1)
    // the snapshot is used up: a second allow clicks nothing
    expect(await r.call({ action: 'browser.submit', run: RUN, ref, snapshotId: id })).toMatchObject({ ok: false, code: 'page-changed' })
    expect(r.engine.last.of('click')).toHaveLength(1)
  })

  it('AC-2.3 a page that errors on click is not retried', async () => {
    const r = rig()
    await r.open()
    const ref = await r.ref('Send', 'button')
    const snapshot = await r.call({ action: 'browser.submit.snapshot', run: RUN, ref })
    r.engine.last.clickFails = true
    expect(await r.call({ action: 'browser.submit', run: RUN, ref, snapshotId: snapshot.ok && snapshot.snapshot ? snapshot.snapshot.id : '' })).toMatchObject({ ok: false, code: 'act-failed' })
    expect(r.engine.last.of('click')).toHaveLength(1)
  })

  const changes: [string, (page: ReturnType<typeof rig>['engine']['last']) => void][] = [
    ['address', (page) => void (page.url = 'https://shop.example/other')],
    ['control', (page) => void page.probes.set(SEND, { name: 'Remove everything' })],
    ['form', (page) => void page.probes.set(SEND, { formKey: 'f2' })],
    ['values', (page) => void page.probes.set(SEND, { valuesKey: 'v1' })]
  ]
  for (const [what, change] of changes) {
    it(`AC-2.4 a changed ${what} between the card and the allow clicks nothing and says to start again`, async () => {
      const r = rig()
      await r.open()
      const ref = await r.ref('Send', 'button')
      const snapshot = await r.call({ action: 'browser.submit.snapshot', run: RUN, ref })
      change(r.engine.last)
      expect(await r.call({ action: 'browser.submit', run: RUN, ref, snapshotId: snapshot.ok && snapshot.snapshot ? snapshot.snapshot.id : '' })).toMatchObject({ ok: false, code: 'page-changed' })
      expect(r.engine.last.of('click')).toEqual([])
    })
  }

  it('AC-2.5 only a submit in flight may navigate with data: the rule flag is true during browser.submit and false otherwise', async () => {
    const r = rig()
    await r.open()
    const page = r.engine.last
    const seen: boolean[] = []
    page.clickEffect = () => void seen.push(page.rules.submitting())
    expect(page.rules.submitting()).toBe(false)
    const ref = await r.ref('Send', 'button')
    const snapshot = await r.call({ action: 'browser.submit.snapshot', run: RUN, ref })
    await r.call({ action: 'browser.submit', run: RUN, ref, snapshotId: snapshot.ok && snapshot.snapshot ? snapshot.snapshot.id : '' })
    expect(seen).toEqual([true])
    expect(page.rules.submitting()).toBe(false)
    seen.length = 0
    await r.call({ action: 'browser.click', run: RUN, ref: await r.ref('Search', 'button') })
    expect(seen).toEqual([false])
  })

  it('AC-2.5 a data navigation the page started is cancelled and the next result says so', async () => {
    const r = rig()
    await r.open()
    r.engine.last.clickEffect = () => r.engine.last.rules.refused('non-get-navigation', 'shop.example')
    const reply = await r.call({ action: 'browser.click', run: RUN, ref: await r.ref('Search', 'button') })
    expect(reply).toMatchObject({ ok: true, notes: ['non-get'] })
  })

  it('AC-6.2 a click that leads to a blocked site is stopped as browser_open would be', async () => {
    const r = rig()
    await r.open()
    r.engine.last.clickEffect = () => r.engine.last.rules.refused('category', 'chase.com')
    expect(await r.call({ action: 'browser.click', run: RUN, ref: await r.ref('Search', 'button') })).toMatchObject({ ok: false, code: 'category', category: 'bank' })
    // a click that landed on a blocked site the filter missed is caught by the second look
    const second = rig()
    await second.open()
    second.engine.last.clickEffect = () => void (second.engine.last.url = 'https://chase.com/login')
    expect(await second.call({ action: 'browser.click', run: RUN, ref: await second.ref('Search', 'button') })).toMatchObject({ ok: false, code: 'category' })
  })

  it('AC-6.5 AC-2.7 the audit lines carry scalars only and never a name or a value', async () => {
    const r = rig()
    await r.open()
    await r.call({ action: 'browser.type', run: RUN, ref: await r.ref('Name'), text: SENTINEL })
    r.engine.last.tree_ = [{ role: 'RootWebArea', name: '', hidden: false, children: [{ role: 'button', name: `Go ${SENTINEL}`, hidden: false, id: SEND + 100, children: [] }, ...r.engine.last.tree_[0]!.children] }]
    await r.call({ action: 'browser.click', run: RUN, ref: await r.ref('Search', 'button') })
    const ref = await r.ref('Search', 'button')
    const snapshot = await r.call({ action: 'browser.submit.snapshot', run: RUN, ref })
    await r.call({ action: 'browser.submit', run: RUN, ref, snapshotId: snapshot.ok && snapshot.snapshot ? snapshot.snapshot.id : '' })
    const acts = r.audits.filter((a) => a.action === 'browser.act')
    expect(acts.length).toBeGreaterThanOrEqual(3)
    expect(acts[0]?.detail).toMatchObject({ tool: 'type', host: 'shop.example', role: 'textbox', outcome: 'ok' })
    expect(JSON.stringify(r.audits)).not.toContain(SENTINEL)
    expect(JSON.stringify(r.audits)).not.toContain('Ana')
    for (const event of r.audits) for (const value of Object.values(event.detail ?? {})) expect(['string', 'number', 'boolean']).toContain(typeof value)
  })
})

describe('browser acting: the hand-over', () => {
  it('AC-3.4 during a hand-over no outline, screenshot or event of the page reaches the model; Stop works', async () => {
    const r = rig()
    await r.open()
    const page = r.engine.last
    let done: unknown
    const pending = r.call({ action: 'browser.handoff', run: RUN, reason: 'password please' }).then((x) => (done = x))
    await Promise.resolve()
    await Promise.resolve()
    expect(page.handoffs).toEqual(['password please'])
    const treeBefore = (await page.tree(), 0)
    void treeBefore
    let read: unknown
    void r.call({ action: 'browser.read', run: RUN, maxChars: 15_000 }).then((x) => (read = x))
    let look: unknown
    void r.call({ action: 'browser.look', run: RUN }).then((x) => (look = x))
    await new Promise((resolve) => setTimeout(resolve, 5))
    expect(read).toBeUndefined()
    expect(look).toBeUndefined()
    page.stopCb()
    await pending
    expect(done).toMatchObject({ ok: false, code: 'cancelled' })
    expect(page.handoffs.at(-1)).toBeNull()
  })

  it('AC-3.5 Take control at any moment pauses the tools until Give back', async () => {
    const r = rig()
    await r.open()
    const page = r.engine.last
    page.takeCb()
    let read: unknown
    const pending = r.call({ action: 'browser.read', run: RUN, maxChars: 15_000 }).then((x) => (read = x))
    await new Promise((resolve) => setTimeout(resolve, 5))
    expect(read).toBeUndefined()
    page.giveCb()
    await pending
    expect(read).toMatchObject({ ok: true })
  })

  it('AC-3.6 after Give back the typed values are not shown and the first thing is a fresh outline', async () => {
    const r = rig()
    await r.open()
    const page = r.engine.last
    await r.call({ action: 'browser.type', run: RUN, ref: await r.ref('Name'), text: 'Ana' })
    const pending = r.call({ action: 'browser.handoff', run: RUN, reason: 'code' })
    await new Promise((resolve) => setTimeout(resolve, 5))
    page.giveCb()
    const back = await pending
    expect(back).toMatchObject({ ok: true, handoff: 'given-back' })
    expect(back.ok ? back.outline : '').toContain('textbox "Name"')
    expect(back.ok ? back.outline : '').not.toContain('Ana')
    expect(page.handoffs.at(-1)).toBeNull()
  })

  it('AC-3.7 ten minutes gives timeout and the browser stays', async () => {
    const r = rig()
    await r.open()
    let result: unknown
    const pending = r.call({ action: 'browser.handoff', run: RUN, reason: 'code' }).then((x) => (result = x))
    await new Promise((resolve) => setTimeout(resolve, 5))
    r.advance(599_999)
    await new Promise((resolve) => setTimeout(resolve, 5))
    expect(result).toBeUndefined()
    r.advance(1)
    await pending
    expect(result).toMatchObject({ ok: false, code: 'handoff-timeout' })
    expect(r.engine.last.destroyed).toBe(0)
    // the browser is the agent's again
    expect(await r.call({ action: 'browser.read', run: RUN, maxChars: 15_000 })).toMatchObject({ ok: true })
  })
})

describe('browser acting: the secret input', () => {
  it('AC-3.10 browser.secret.begin returns the request id and the origin taken by main; the sink types the value with real keys and it appears nowhere else', async () => {
    const r = rig()
    await r.open()
    const ref = await r.ref('Password')
    const begin = await r.call({ action: 'browser.secret.begin', run: RUN, ref, label: 'Your password' })
    expect(begin.ok && begin.secret).toMatchObject({ origin: 'https://shop.example' })
    const requestId = begin.ok && begin.secret ? begin.secret.requestId : ''
    const sink = r.sinks.get(requestId)
    expect(sink).toBeDefined()
    expect(r.engine.last.events).toEqual([])
    expect(await sink?.accept(SENTINEL)).toBe('ok')
    expect(r.engine.last.of('key').map((e) => e.text).join('')).toBe(SENTINEL)
    expect(r.engine.last.of('insert')).toEqual([])
    // the value is in no reply, audit, status or outline
    const after = await r.call({ action: 'browser.read', run: RUN, maxChars: 15_000 })
    for (const where of [JSON.stringify(begin), JSON.stringify(after), JSON.stringify(r.audits), JSON.stringify(r.engine.last.statuses)]) expect(where).not.toContain(SENTINEL)
  })

  it('AC-3.10 a secret request on a field that AC-3.2 does not refuse fails with use browser_type', async () => {
    const r = rig()
    await r.open()
    expect(await r.call({ action: 'browser.secret.begin', run: RUN, ref: await r.ref('Name'), label: 'x' })).toMatchObject({ ok: false, code: 'not-secret-field' })
    expect(r.sinks.size).toBe(0)
  })

  it('AC-3.11 cancel, close or Stop types nothing and discards the value', async () => {
    for (const how of ['discard', 'stop', 'close'] as const) {
      const r = rig()
      await r.open()
      const begin = await r.call({ action: 'browser.secret.begin', run: RUN, ref: await r.ref('Password'), label: 'x' })
      const sink = r.sinks.get(begin.ok && begin.secret ? begin.secret.requestId : '')
      if (how === 'discard') sink?.discard()
      else if (how === 'stop') r.engine.last.stopCb()
      else r.engine.last.closedCb()
      expect(await sink?.accept(SENTINEL), how).toBe('rejected')
      expect(r.engine.last.events, how).toEqual([])
    }
  })

  it('AC-1.8 a Stop between two keys of the secret stops the rest', async () => {
    const r = rig()
    await r.open()
    const begin = await r.call({ action: 'browser.secret.begin', run: RUN, ref: await r.ref('Password'), label: 'x' })
    const sink = r.sinks.get(begin.ok && begin.secret ? begin.secret.requestId : '')
    r.engine.last.onKey = (_key, n) => {
      if (n === 3) r.engine.last.stopCb()
    }
    expect(await sink?.accept('abcdefgh')).toBe('rejected')
    expect(r.engine.last.of('key')).toHaveLength(3)
  })
})

describe('browser acting: downloads and uploads', () => {
  it('AC-5.1 a download is saved to the attachment store as id, name and size, otherwise cancelled with the reason', async () => {
    const r = rig()
    await r.open()
    const page = r.engine.last
    await page.rules.downloaded?.({ name: 'notes.txt', bytes: new Uint8Array(10).fill(65) })
    await page.rules.downloaded?.({ name: 'setup.exe', bytes: new Uint8Array(10).fill(65) })
    expect(r.attachments.saved).toEqual([{ name: 'notes.txt', size: 10, threadId: RUN.threadId }])
    const reply = await r.call({ action: 'browser.read', run: RUN, maxChars: 15_000 })
    expect(reply).toMatchObject({ ok: true, downloads: [{ name: 'notes.txt', size: 10 }], notes: ['download-refused'] })
    expect(r.engine.last.statuses.some((s) => s === 'browser.status.downloaded')).toBe(true)
    const lines = r.audits.filter((a) => a.action === 'browser.download')
    expect(lines.map((l) => l.detail)).toEqual([expect.objectContaining({ host: 'shop.example', kind: 'download', size: 10, outcome: 'ok' }), expect.objectContaining({ kind: 'download', outcome: 'executable' })])
    expect(JSON.stringify(lines)).not.toContain('notes.txt')
  })

  it('AC-5.3 a chooser opened without browser_upload is cancelled and nothing is set', async () => {
    const r = rig()
    await r.open()
    r.engine.last.rules.note('chooser')
    const reply = await r.call({ action: 'browser.read', run: RUN, maxChars: 15_000 })
    expect(reply).toMatchObject({ ok: true, notes: ['chooser'] })
    expect(r.engine.last.of('files')).toEqual([])
  })

  it('AC-5.2 browser.upload.snapshot refuses before any card (outside, secret-like name, executable) and with a good file returns the card facts; browser.upload sets the file once', async () => {
    const r = rig()
    await r.open()
    const ref = await r.ref('Choose file', 'button')
    r.engine.last.probes.set(FILE, { type: 'file' })
    expect(await r.call({ action: 'browser.upload.snapshot', run: RUN, ref, file: { path: 'C:\\Elsewhere\\a.pdf' } })).toMatchObject({ ok: false, code: 'upload-outside' })
    expect(await r.call({ action: 'browser.upload.snapshot', run: RUN, ref, file: { path: 'C:\\Work\\proj\\.env' } })).toMatchObject({ ok: false, code: 'upload-secret-name' })
    expect(await r.call({ action: 'browser.upload.snapshot', run: RUN, ref, file: { path: 'C:\\Work\\proj\\tool.exe' } })).toMatchObject({ ok: false, code: 'upload-executable' })
    expect(await r.call({ action: 'browser.upload.snapshot', run: RUN, ref, file: { attachmentId: 'nope' } })).toMatchObject({ ok: false, code: 'upload-missing' })
    expect(r.engine.last.events).toEqual([])
    const good = await r.call({ action: 'browser.upload.snapshot', run: RUN, ref, file: { path: 'C:\\Work\\proj\\cv.pdf' } })
    expect(good.ok && good.snapshot).toMatchObject({ pageHost: 'shop.example', file: { name: 'cv.pdf', size: 2048 } })
    const id = good.ok && good.snapshot ? good.snapshot.id : ''
    expect(await r.call({ action: 'browser.upload', run: RUN, ref, snapshotId: id })).toMatchObject({ ok: true })
    expect(r.engine.last.filesSet).toEqual(['C:\\Work\\proj\\cv.pdf'])
    expect(await r.call({ action: 'browser.upload', run: RUN, ref, snapshotId: id })).toMatchObject({ ok: false })
    expect(r.engine.last.filesSet).toHaveLength(1)
    const lines = r.audits.filter((a) => a.action === 'browser.upload')
    expect(lines[0]?.detail).toMatchObject({ host: 'shop.example', kind: 'upload', size: 2048 })
    expect(JSON.stringify(r.audits)).not.toContain('cv.pdf')
  })

  it('AC-5.2 an upload of an attachment of the conversation resolves its stored path', async () => {
    const r = rig()
    await r.open()
    const ref = await r.ref('Choose file', 'button')
    r.engine.last.probes.set(FILE, { type: 'file' })
    const good = await r.call({ action: 'browser.upload.snapshot', run: RUN, ref, file: { attachmentId: 'att-1' } })
    expect(await r.call({ action: 'browser.upload', run: RUN, ref, snapshotId: good.ok && good.snapshot ? good.snapshot.id : '' })).toMatchObject({ ok: true })
    expect(r.engine.last.filesSet).toEqual(['C:\\store\\att-1.pdf'])
  })

  it('AC-5.2 a control that is not a file input is refused', async () => {
    const r = rig()
    await r.open()
    expect(await r.call({ action: 'browser.upload.snapshot', run: RUN, ref: await r.ref('Search', 'button'), file: { attachmentId: 'att-1' } })).toMatchObject({ ok: false, code: 'act-failed' })
  })
})

describe('browser acting: nothing reaches the page that is not a reference', () => {
  it('BR-2 a request carries a reference, never a node id or script: an unknown reference is stale', async () => {
    const r = rig()
    await r.open()
    await r.ref('Search', 'button')
    expect(await r.call({ action: 'browser.click', run: RUN, ref: String(LINK) })).toMatchObject({ ok: false, code: 'stale-ref' })
    expect(await r.call({ action: 'browser.click', run: RUN, ref: 'e999' })).toMatchObject({ ok: false, code: 'stale-ref' })
    expect(r.engine.last.events).toEqual([])
    void PASSWORD
  })
})
