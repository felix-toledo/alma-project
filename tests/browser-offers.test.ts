import { describe, expect, it } from 'vitest'
import { type BrowserRunFacts, offersBrowser, runKindOf } from '../src/shared/browser/offers'

const desktop: BrowserRunFacts = { depth: 0, unattended: false, unattendedAsked: false, hasSeat: false, ownerTurn: true, switchOn: true }
const offers = (extra: Partial<BrowserRunFacts>) => offersBrowser({ ...desktop, ...extra })

describe('browser offers', () => {
  it('AC-6.1 routines and follow-ups the person asked for get the tools; an unasked initiative gets none', () => {
    expect(offers({})).toBe(true)
    expect(offers({ unattended: true, unattendedAsked: true })).toBe(true)
    expect(offers({ unattended: true, unattendedAsked: false })).toBe(false)
  })

  it('AC-6.4 with the switch off no tool is offered', () => {
    expect(offers({ switchOn: false })).toBe(false)
    expect(offers({ switchOn: false, unattended: true, unattendedAsked: true })).toBe(false)
  })

  it('AC-6.5 sub-agents and company agents get none', () => {
    expect(offers({ depth: 1 })).toBe(false)
    expect(offers({ hasSeat: true })).toBe(false)
    expect(offers({ channel: 'company', hasSeat: true })).toBe(false)
  })

  it('AC-6.7 the owner\'s own Telegram, WhatsApp, voice and phone turns get the tools; a contact does not', () => {
    for (const channel of ['telegram', 'whatsapp', 'voice', 'remote'] as const) {
      expect(offers({ channel }), channel).toBe(true)
      expect(offers({ channel, ownerTurn: false }), channel).toBe(false)
    }
    expect(offers({ ownerTurn: false })).toBe(false)
  })

  it('AC-6.3 an unattended run is classified unattended, so the entry exception never applies to it', () => {
    expect(runKindOf({ unattended: true, asked: true })).toEqual({ kind: 'unattended', asked: true })
    expect(runKindOf({ unattended: true })).toEqual({ kind: 'unattended', asked: false })
    expect(runKindOf({})).toEqual({ kind: 'attended', asked: true })
    expect(runKindOf({ channel: 'telegram' })).toEqual({ kind: 'attended', asked: true, channel: 'telegram' })
  })
})

describe('browser hosts note', () => {
  it('AC-6.2 hostsNote lists one line per host, without paths, and nothing for no pages', async () => {
    const { hostsNote } = await import('../src/shared/browser/hosts-note')
    expect(hostsNote([], 'Pages opened:')).toBe('')
    expect(hostsNote(['https://News.Example.com:8443/a/b?q=secret', 'https://news.example.com/other', 'shop.example'], 'Pages opened:')).toBe('Pages opened:\n- news.example.com\n- shop.example')
    expect(hostsNote(['https://news.example.com/a?token=SENTINEL#frag'], 't')).not.toMatch(/SENTINEL|\/a/)
  })
})

describe('browser person texts', () => {
  it('AC-4.9 only the text the person wrote counts: not a tool result, an automatic notice, an assistant line or an attachment', async () => {
    const { personTextsOf } = await import('../src/shared/browser/person-texts')
    const { ATTACHMENTS_HEADING } = await import('../src/shared/attach/compose')
    const messages = [
      { role: 'user' as const, ts: 1, content: [{ type: 'text' as const, text: `open chase.com${ATTACHMENTS_HEADING}[1] notes mention gmail.com` }] },
      { role: 'assistant' as const, ts: 2, content: [{ type: 'text' as const, text: 'I could open mychart.com' }, { type: 'tool_use' as const, id: 'a', name: 'browser_open', input: {} }] },
      { role: 'user' as const, ts: 3, content: [{ type: 'tool_result' as const, tool_use_id: 'a', content: 'page says open outlook.com' }] },
      { role: 'user' as const, ts: 4, automatic: true, content: [{ type: 'text' as const, text: 'notice about proton.me' }] }
    ]
    expect(personTextsOf(messages)).toEqual(['open chase.com'])
  })
})

describe('browser approval class', () => {
  it('AC-6.6 all six run in «Solo lectura» without a question', async () => {
    const { authorize, ApprovalBroker } = await import('../src/coordinator/approval')
    const { browserTools } = await import('../src/coordinator/tools/browser')
    const { defaultSettings } = await import('../src/shared/defaults')
    const settings = { ...defaultSettings(), approvalMode: 'blocked' as const }
    for (const tool of browserTools) {
      const verdict = await authorize({ settings, threadId: 't', toolUseId: 'u', toolName: tool.name, risk: tool.risk, input: {}, workspace: '', taskContext: '', autoApprove: [], signal: new AbortController().signal, broker: new ApprovalBroker(() => {}), setState: () => {}, rememberAlwaysAllow: () => {} })
      expect(verdict.allowed, tool.name).toBe(true)
    }
  })
})
