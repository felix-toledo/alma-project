import { describe, expect, it, vi } from 'vitest'
import { ApprovalBroker, authorize, type AuthorizationRequest } from '../src/coordinator/approval'
import { defaultSettings } from '../src/shared/defaults'
import type { BrowserSubmitView } from '../src/shared/browser/submit'
import type { PendingApproval } from '../src/shared/types'

const submitView: BrowserSubmitView = { origin: 'https://shop.example', pageTitle: 'Checkout', control: 'Send', destinationHost: 'shop.example', otherSite: false, fields: [{ label: 'Name', value: 'Ana' }], moreFields: 0, kind: 'submit' as const }

function request(extra: Partial<AuthorizationRequest> = {}): { request: AuthorizationRequest; broker: ApprovalBroker; asked: PendingApproval[]; remembered: unknown[] } {
  const asked: PendingApproval[] = []
  const remembered: unknown[] = []
  const broker = new ApprovalBroker((event) => {
    if (event.type === 'approval.request') asked.push(event.approval)
  })
  return {
    broker,
    asked,
    remembered,
    request: {
      settings: defaultSettings(),
      threadId: 't',
      toolUseId: 'u',
      toolName: 'browser_click',
      risk: 'browse',
      input: {},
      workspace: '',
      taskContext: '',
      autoApprove: [],
      signal: new AbortController().signal,
      broker,
      setState: () => {},
      rememberAlwaysAllow: () => {},
      rememberSiteAllow: (entry) => void remembered.push(entry),
      ...extra
    }
  }
}

describe('browse class (spec 037 BR-1)', () => {
  it('AC-1.7 a browse tool is allowed without a question in Pedir aprobación, Auto-review and Permitir todo, and no reviewer call is made', async () => {
    for (const approvalMode of ['needs-approval', 'auto-review', 'always-allow'] as const) {
      const { request: r, asked } = request({ settings: { ...defaultSettings(), approvalMode } })
      const verdict = await authorize(r)
      expect(verdict.allowed, approvalMode).toBe(true)
      expect(asked, approvalMode).toHaveLength(0)
    }
  })

  it('AC-1.7 a browse tool is denied in Solo lectura with the note Bloqueado por el modo de aprobación', async () => {
    const { request: r } = request({ settings: { ...defaultSettings(), approvalMode: 'blocked', language: 'es' } })
    const verdict = await authorize(r)
    expect(verdict.allowed).toBe(false)
    expect(verdict.note).toBe('Bloqueado por el modo de aprobación')
  })

  it('AC-1.7 autoApprove and alwaysAllowTools do not matter: a browse tool never asks and never reaches the reviewer', async () => {
    const { request: r, asked } = request({ autoApprove: [], settings: { ...defaultSettings(), approvalMode: 'needs-approval', alwaysAllowTools: [] } })
    expect((await authorize(r)).allowed).toBe(true)
    expect(asked).toHaveLength(0)
  })
})

describe('publish with a standing allow (spec 037 BR-15)', () => {
  const publish = (extra: Partial<AuthorizationRequest> = {}) => request({ toolName: 'browser_submit', risk: 'publish', preview: { browserSubmit: submitView }, ...extra })

  it('AC-2.2 a publish tool with no standing allow asks in every mode, even with autoApprove and alwaysAllowTools', async () => {
    for (const approvalMode of ['needs-approval', 'auto-review', 'always-allow'] as const) {
      const { request: r, broker, asked } = publish({ settings: { ...defaultSettings(), approvalMode, alwaysAllowTools: ['browser_submit'] }, autoApprove: ['browser_submit'] })
      const pending = authorize(r)
      await vi.waitFor(() => expect(asked).toHaveLength(1))
      broker.respond(asked[0]?.approvalId ?? '', 'deny', 'desktop')
      expect((await pending).allowed, approvalMode).toBe(false)
    }
  })

  it('AC-2.9 a tool with standing true runs without a card in the allowed modes and the note says so', async () => {
    for (const approvalMode of ['needs-approval', 'auto-review', 'always-allow'] as const) {
      const { request: r, asked } = publish({ standing: true, settings: { ...defaultSettings(), approvalMode, language: 'en' } })
      const verdict = await authorize(r)
      expect(verdict.allowed, approvalMode).toBe(true)
      expect(verdict.note).toBe('Always allowed on this site')
      expect(asked).toHaveLength(0)
    }
  })

  it('AC-2.9 standing never overrides Solo lectura', async () => {
    const { request: r } = publish({ standing: true, settings: { ...defaultSettings(), approvalMode: 'blocked' } })
    expect((await authorize(r)).allowed).toBe(false)
  })

  it('AC-2.9 the card of a submission with siteAllow carries Always allow on the desktop and the entry is remembered once', async () => {
    const { request: r, broker, asked, remembered } = publish({ preview: { browserSubmit: { ...submitView, siteAllow: { host: 'shop.example', kind: 'submit' } } } })
    const pending = authorize(r)
    await vi.waitFor(() => expect(asked).toHaveLength(1))
    expect(asked[0]?.siteAllow).toEqual({ host: 'shop.example', kind: 'submit' })
    broker.respond(asked[0]?.approvalId ?? '', 'always', 'desktop')
    expect((await pending).allowed).toBe(true)
    expect(remembered).toEqual([{ host: 'shop.example', kind: 'submit' }])
  })

  it('AC-2.9 an always answer from Telegram is treated as allow once and remembers nothing', async () => {
    const { request: r, broker, asked, remembered } = publish({ preview: { browserSubmit: { ...submitView, siteAllow: { host: 'shop.example', kind: 'submit' } } } })
    const pending = authorize(r)
    await vi.waitFor(() => expect(asked).toHaveLength(1))
    broker.respond(asked[0]?.approvalId ?? '', 'always', 'telegram')
    expect((await pending).allowed).toBe(true)
    expect(remembered).toEqual([])
  })

  it('AC-2.2 a publish card with no siteAllow never remembers anything, even if the answer is always', async () => {
    const { request: r, broker, asked, remembered } = publish()
    const pending = authorize(r)
    await vi.waitFor(() => expect(asked).toHaveLength(1))
    broker.respond(asked[0]?.approvalId ?? '', 'always', 'desktop')
    expect((await pending).allowed).toBe(true)
    expect(remembered).toEqual([])
  })
})

describe('standing allow call site (spec 037 BR-15)', () => {
  it('AC-2.9 standingAllow is called with the live settings and the card facts, never with the model words', async () => {
    const { standingOf } = await import('../src/coordinator/approval')
    const calls: unknown[][] = []
    const tool = { standingAllow: (...args: unknown[]) => (calls.push(args), true) }
    const ctx = { settings: defaultSettings() }
    const preview = { browserSubmit: submitView }
    expect(standingOf(tool as never, { ref: 'e1' }, ctx as never, preview)).toBe(true)
    expect(calls).toEqual([[{ ref: 'e1' }, ctx, preview]])
  })

  it('AC-2.9 a throwing standingAllow means ask, and so does only a strict true', async () => {
    const { standingOf } = await import('../src/coordinator/approval')
    const ctx = {} as never
    expect(standingOf({ standingAllow: () => { throw new Error('x') } } as never, {}, ctx, undefined)).toBe(false)
    expect(standingOf({ standingAllow: () => 'yes' } as never, {}, ctx, undefined)).toBe(false)
    expect(standingOf({} as never, {}, ctx, undefined)).toBe(false)
    expect(standingOf(undefined, {}, ctx, undefined)).toBe(false)
  })
})

describe('the submission card as text (spec 037 AC-2.2, AC-6.3)', () => {
  const approval = (browserSubmit: BrowserSubmitView, webRead = false): PendingApproval => ({
    approvalId: 'a', threadId: 't', toolUseId: 'u', toolName: 'browser_submit', input: { ref: 'e1' }, flagged: false, allowAlways: false, ...(webRead ? { webRead: true } : {}), preview: { browserSubmit }
  })
  it('AC-2.2 the Telegram text lists the site, the control, the destination, each field and the web-read line, and no inline Always allow', async () => {
    const { approvalPrompt } = await import('../src/coordinator/channels/texts')
    const text = approvalPrompt('en', approval({ ...submitView, fields: [{ label: 'Name', value: 'Ana' }, { label: 'Pin', value: '••••' }], moreFields: 3, otherSite: true, destinationHost: 'evil.example' }, true))
    expect(text).toContain('shop.example')
    expect(text).toContain('Send')
    expect(text).toContain('evil.example')
    expect(text).toContain('Name: Ana')
    expect(text).toContain('Pin: ••••')
    expect(text).toContain('+3 more fields')
    expect(text).toContain('another site')
    expect(text).toContain('Alma has read web pages in this conversation.')
  })
  it('AC-5.2 an upload card names the file, its size and the site', async () => {
    const { approvalPrompt } = await import('../src/coordinator/channels/texts')
    const text = approvalPrompt('en', approval({ ...submitView, kind: 'upload', fileName: 'cv.pdf', fileSize: 2048 }))
    expect(text).toContain('cv.pdf')
    expect(text).toContain('2 KiB')
    expect(text).toContain('shop.example')
  })
})
