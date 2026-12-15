import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { BrowserRun } from '../src/shared/browser/host'
import { defaultSettings } from '../src/shared/defaults'
import { RUN, rig } from './support/browser-act-fake'

const DO: BrowserRun = { threadId: 'do-1', kind: 'unattended', origin: 'desktop', do: true }
const READ = { action: 'browser.read' as const, maxChars: 15_000 }
const refOf = async (r: ReturnType<typeof rig>, run: BrowserRun, name: string) => {
  const out = await r.call({ ...READ, run })
  return new RegExp(`\\[(e\\d+)\\] \\w+ "${name}"`).exec(out.ok ? out.outline : '')?.[1] as string
}
const openDo = async () => {
  const r = rig()
  await r.call({ action: 'browser.open', run: DO, url: 'https://shop.example/', maxChars: 15_000 })
  return r
}

describe('Do run: the snapshot of an acting call (manager)', () => {
  it('AC-6.17 browser.act.snapshot names origin, page title, control and role, and sends nothing to the page', async () => {
    const r = await openDo()
    const ref = await refOf(r, DO, 'Search')
    const before = r.engine.last.events.length
    const out = await r.call({ action: 'browser.act.snapshot', run: DO, act: 'click', ref })
    expect(out).toMatchObject({ ok: true, snapshot: { card: { origin: 'https://shop.example', pageTitle: 'Title', control: 'Search' }, pageHost: 'shop.example', role: 'button' } })
    expect(r.engine.last.events.length).toBe(before)
  })
  it('AC-6.17 AC-6.4 a Do call with no snapshot, a used one or one of another control sends nothing', async () => {
    const r = await openDo()
    const search = await refOf(r, DO, 'Search')
    const send = await refOf(r, DO, 'Send')
    expect(await r.call({ action: 'browser.click', run: DO, ref: search })).toMatchObject({ ok: false, code: 'page-changed' })
    const snap = await r.call({ action: 'browser.act.snapshot', run: DO, act: 'click', ref: search })
    const id = snap.ok ? (snap.snapshot?.id as string) : ''
    // the card was for another control
    expect(await r.call({ action: 'browser.click', run: DO, ref: send, snapshotId: id })).toMatchObject({ ok: false, code: 'page-changed' })
    const again = await r.call({ action: 'browser.act.snapshot', run: DO, act: 'click', ref: search })
    const id2 = again.ok ? (again.snapshot?.id as string) : ''
    expect(await r.call({ action: 'browser.click', run: DO, ref: search, snapshotId: id2 })).toMatchObject({ ok: true })
    // used once
    expect(await r.call({ action: 'browser.click', run: DO, ref: search, snapshotId: id2 })).toMatchObject({ ok: false, code: 'page-changed' })
    expect(r.engine.last.events.filter((e) => e.kind === 'click')).toHaveLength(1)
  })
  it('AC-6.17 the page changed since the card: nothing is sent', async () => {
    const r = await openDo()
    const search = await refOf(r, DO, 'Search')
    const snap = await r.call({ action: 'browser.act.snapshot', run: DO, act: 'click', ref: search })
    r.engine.last.url = 'https://shop.example/other'
    expect(await r.call({ action: 'browser.click', run: DO, ref: search, snapshotId: snap.ok ? (snap.snapshot?.id as string) : '' })).toMatchObject({ ok: false })
    expect(r.engine.last.events.filter((e) => e.kind === 'click')).toHaveLength(0)
  })
  it('AC-6.17 type, select and press take the same card', async () => {
    const r = await openDo()
    const name = await refOf(r, DO, 'Name')
    const t = await r.call({ action: 'browser.act.snapshot', run: DO, act: 'type', ref: name })
    expect(await r.call({ action: 'browser.type', run: DO, ref: name, text: 'Ana', snapshotId: t.ok ? (t.snapshot?.id as string) : '' })).toMatchObject({ ok: true })
    const p = await r.call({ action: 'browser.act.snapshot', run: DO, act: 'press' })
    expect(p).toMatchObject({ ok: true, snapshot: { role: 'textbox', card: { control: 'Name' } } })
    expect(await r.call({ action: 'browser.press', run: DO, key: 'Tab', snapshotId: p.ok ? (p.snapshot?.id as string) : '' })).toMatchObject({ ok: true })
    expect(await r.call({ action: 'browser.press', run: DO, key: 'Tab' })).toMatchObject({ ok: false, code: 'page-changed' })
  })
  it('AC-6.19 an attended run needs no snapshot and is unchanged', async () => {
    const r = rig()
    await r.open()
    const ref = await r.ref('Search', 'button')
    expect(await r.call({ action: 'browser.click', run: RUN, ref })).toMatchObject({ ok: true })
  })
})

type Request = { action: string; [key: string]: unknown }
const toolCtx = (answer: (request: Request) => unknown, run: Record<string, unknown> | undefined = { kind: 'unattended', asked: false, do: true }) => {
  const requests: Request[] = []
  const audits: Record<string, unknown>[] = []
  const ctx = {
    workspace: '',
    signal: new AbortController().signal,
    settings: defaultSettings(),
    language: 'en' as const,
    threadId: 'do-1',
    host: { request: async (request: Request) => (requests.push(request), { ok: true, message: JSON.stringify(answer(request)) }) },
    browserLog: { addresses: [] as string[], read: false, noticed: false, handoffOffered: false },
    reportAudit: (detail: Record<string, unknown>) => void audits.push(detail),
    runKind: run
  }
  return { ctx: ctx as never, requests, audits }
}
const snap = (control = 'Send message', fields: unknown[] = []) => ({
  ok: true, url: 'https://shop.example/cart', title: 'Cart', outline: '', notes: [],
  snapshot: { id: 'snap-1', card: { origin: 'https://shop.example', pageTitle: 'Checkout', control, destinationHost: 'shop.example', otherSite: false, fields, moreFields: 0 }, pageHost: 'shop.example', enteredBlocked: false, role: 'textbox', signedIn: true }
})

describe('Do run: the card and the audit of an acting call (tools)', () => {
  it('AC-6.17 the card names origin, page title, control and, for typing, the value masked or cut', async () => {
    const { browserTypeTool, browserClickTool } = await import('../src/coordinator/tools/browser-actions')
    const { ctx, requests, audits } = toolCtx(() => snap('Email'))
    const input = { ref: 'e1', text: 'ana@example.com' }
    await browserTypeTool.validate?.(input as never, ctx)
    expect(requests[0]).toMatchObject({ action: 'browser.act.snapshot', act: 'type', ref: 'e1' })
    const preview = await browserTypeTool.preview?.(input as never, ctx)
    expect(preview).toMatchObject({ browserAct: { origin: 'https://shop.example', pageTitle: 'Checkout', control: 'Email', value: 'ana@example.com', signedIn: true, buttons: ['allow', 'deny'] } })
    const long = { ref: 'e1', text: 'x'.repeat(500) }
    await browserTypeTool.validate?.(long as never, ctx)
    expect((await browserTypeTool.preview?.(long as never, ctx))?.browserAct?.value).toBe(`${'x'.repeat(200)}…`)
    const secret = { ref: 'e1', text: 'sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789' }
    await browserTypeTool.validate?.(secret as never, ctx)
    expect((await browserTypeTool.preview?.(secret as never, ctx))?.browserAct?.value).toBe('••••••')
    // a click has no value
    const click = { ref: 'e2' }
    await browserClickTool.validate?.(click as never, ctx)
    expect((await browserClickTool.preview?.(click as never, ctx))?.browserAct).not.toHaveProperty('value')
    // the audit detail carries the host and the role, never the control's name or the value
    const text = JSON.stringify(audits)
    expect(text).toContain('shop.example')
    expect(text).toContain('textbox')
    for (const secretText of ['Email', 'ana@example.com', 'xxxxxxxx', 'sk-ant']) expect(text).not.toContain(secretText)
  })
  it('AC-6.17 the run carries the snapshot id so the page is checked, and a run that is not a Do is untouched', async () => {
    const { browserClickTool } = await import('../src/coordinator/tools/browser-actions')
    const { ctx, requests } = toolCtx(() => snap())
    const input = { ref: 'e1' }
    await browserClickTool.validate?.(input as never, ctx)
    await browserClickTool.run(input as never, ctx)
    expect(requests.at(-1)).toMatchObject({ action: 'browser.click', ref: 'e1', snapshotId: 'snap-1' })
    const plain = toolCtx(() => snap(), { kind: 'attended', asked: true })
    await browserClickTool.validate?.({ ref: 'e1' } as never, plain.ctx)
    expect(await browserClickTool.preview?.({ ref: 'e1' } as never, plain.ctx)).toBeUndefined()
    await browserClickTool.run({ ref: 'e1' } as never, plain.ctx)
    expect(plain.requests.map((r) => r.action)).toEqual(['browser.click'])
    expect(plain.requests[0]).not.toHaveProperty('snapshotId')
  })
  it('AC-6.18 the agent audits a Do acting step as browser.act with detail only', () => {
    const agent = readFileSync('src/coordinator/agent.ts', 'utf8')
    expect(agent).toMatch(/doAuditAction/)
    const tools = readFileSync('src/coordinator/tools/browser-actions.ts', 'utf8')
    expect(tools).toMatch(/doAuditAction: 'browser\.act'/)
  })
  it('AC-6.17 the Telegram text of an unattended Do step carries the same lines and no always button', async () => {
    const { approvalPrompt } = await import('../src/coordinator/channels/texts')
    const text = approvalPrompt('en', { approvalId: 'a', threadId: 't', toolName: 'browser_type', input: { ref: 'e1', text: 'secret-looking text' }, preview: { browserAct: { origin: 'https://shop.example', pageTitle: 'Checkout', control: 'Email', value: 'ana@example.com', signedIn: true, buttons: ['allow', 'deny'] } } } as never)
    expect(text).toContain('shop.example')
    expect(text).toContain('Checkout')
    expect(text).toContain('Email')
    expect(text).toContain('ana@example.com')
    expect(text).not.toContain('secret-looking text')
  })
})
