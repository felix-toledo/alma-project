import { describe, expect, it } from 'vitest'
import { ACTIONS_PER_RUN, BROWSER_MAX_TURNS, HANDOFF_WAIT_MS } from '../src/shared/browser/limits'
import { type BrowserRunFacts, offersBrowserActions } from '../src/shared/browser/offers'
import { COMMIT_WORDS, type ControlFacts, isSubmission, MONEY_WORDS, standingAllowed, submissionCard } from '../src/shared/browser/submit'
import { ALLOWED_KEYS, isAllowedKey } from '../src/shared/browser/typing'
import { actionsAllowed } from '../src/shared/browser/watch'

const control = (extra: Partial<ControlFacts> = {}): ControlFacts => ({ role: 'button', name: 'Go', insideForm: false, pageHost: 'shop.example', ...extra })

describe('browser actions: limits', () => {
  it('AC-6.1 ACTIONS_PER_RUN is 150, HANDOFF_WAIT_MS is 600000 and BROWSER_MAX_TURNS is 300', () => {
    expect(ACTIONS_PER_RUN).toBe(150)
    expect(HANDOFF_WAIT_MS).toBe(600_000)
    expect(BROWSER_MAX_TURNS).toBe(300)
  })
})

describe('browser actions: keys', () => {
  it('AC-1.4 ALLOWED_KEYS holds exactly Tab, Shift+Tab, Escape, the arrows, Home, End, PageUp, PageDown, Backspace, Delete, Space', () => {
    expect([...ALLOWED_KEYS].sort()).toEqual(['ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'Backspace', 'Delete', 'End', 'Escape', 'Home', 'PageDown', 'PageUp', 'Shift+Tab', 'Space', 'Tab'].sort())
    for (const key of ['Tab', 'Shift+Tab', 'Escape', 'ArrowUp', 'Home', 'PageDown', 'Backspace', 'Delete', 'Space']) expect(isAllowedKey(key), key).toBe(true)
    for (const key of ['Ctrl+L', 'Ctrl+W', 'Alt+Tab', 'Meta+R', 'F5', 'F12', 'Enter', 'a', '', 'tab']) expect(isAllowedKey(key), key).toBe(false)
  })
})

describe('browser actions: what is a submission', () => {
  it('AC-2.1 isSubmission recognizes submit controls and Enter in a form, not plain buttons or links', () => {
    expect(isSubmission(control({ type: 'submit' }), 'click')).toBe(true)
    expect(isSubmission(control({ type: 'image' }), 'click')).toBe(true)
    expect(isSubmission(control({ insideForm: true }), 'click')).toBe(true)
    expect(isSubmission(control({ insideForm: true, type: 'button' }), 'click')).toBe(false)
    expect(isSubmission(control({ role: 'textbox', insideForm: true }), 'enter')).toBe(true)
    expect(isSubmission(control({ role: 'textbox', insideForm: false }), 'enter')).toBe(false)
    expect(isSubmission(control(), 'click')).toBe(false)
    expect(isSubmission(control({ role: 'link', name: 'More' }), 'click')).toBe(false)
  })

  const words = [
    'send', 'submit', 'pay', 'buy', 'order', 'purchase', 'confirm', 'book', 'reserve', 'post', 'publish', 'delete', 'remove', 'transfer', 'subscribe',
    'enviar', 'pagar', 'comprar', 'pedir', 'confirmar', 'reservar', 'publicar', 'eliminar', 'borrar', 'transferir', 'suscribirse'
  ]
  it('AC-2.8 COMMIT_WORDS is exactly the list of BR-3', () => {
    expect([...COMMIT_WORDS].sort()).toEqual([...words].sort())
  })
  for (const word of words) {
    it(`AC-2.8 a control named "${word}" is a submission, whatever the case`, () => {
      expect(isSubmission(control({ name: word }), 'click')).toBe(true)
      expect(isSubmission(control({ role: 'link', name: word.toUpperCase() }), 'click')).toBe(true)
    })
  }
  it('AC-2.8 the name is matched as a whole word', () => {
    expect(isSubmission(control({ name: 'Reservar' }), 'click')).toBe(true)
    expect(isSubmission(control({ name: 'BUY' }), 'click')).toBe(true)
    expect(isSubmission(control({ name: 'pay-now' }), 'click')).toBe(true)
    expect(isSubmission(control({ name: 'Comprar ahora' }), 'click')).toBe(true)
    expect(isSubmission(control({ name: 'Payment history' }), 'click')).toBe(false)
    expect(isSubmission(control({ name: 'Ordering guide' }), 'click')).toBe(false)
  })

  it('AC-2.9 MONEY_WORDS holds pay, buy, purchase, order, transfer, delete, remove, subscribe, pagar, comprar, pedir, transferir, eliminar, borrar, suscribirse', () => {
    expect([...MONEY_WORDS].sort()).toEqual(['pay', 'buy', 'purchase', 'order', 'transfer', 'delete', 'remove', 'subscribe', 'pagar', 'comprar', 'pedir', 'transferir', 'eliminar', 'borrar', 'suscribirse'].sort())
  })
})

describe('browser actions: the submission card', () => {
  const base = { origin: 'https://shop.example', pageTitle: 'Checkout', control: control({ name: 'Send', formDestinationHost: 'shop.example' }) }
  it('AC-2.2 submissionCard masks secret-like values, cuts at 200 characters, shows at most 20 fields and warns on another destination', () => {
    const card = submissionCard({ ...base, filled: [{ label: 'Name', value: 'Ana', secretLike: false }, { label: 'Pin', value: '1234', secretLike: true }, { label: 'Key', value: 'sk-abcdefghijklmnopqrstuvwxyz', secretLike: false }, { label: 'Long', value: 'x'.repeat(300), secretLike: false }] })
    expect(card.fields[0]).toEqual({ label: 'Name', value: 'Ana' })
    expect(card.fields[1]?.value).not.toContain('1234')
    expect(card.fields[2]?.value).not.toContain('sk-abcdef')
    expect(card.fields[3]?.value.length).toBeLessThanOrEqual(201)
    expect(card.otherSite).toBe(false)
    expect(card.destinationHost).toBe('shop.example')
    expect(card.origin).toBe('https://shop.example')
    const many = submissionCard({ ...base, filled: Array.from({ length: 21 }, (_, i) => ({ label: `f${i}`, value: 'v', secretLike: false })) })
    expect(many.fields).toHaveLength(20)
    expect(many.moreFields).toBe(1)
    const other = submissionCard({ ...base, control: control({ name: 'Send', formDestinationHost: 'evil.example' }), filled: [] })
    expect(other.otherSite).toBe(true)
    expect(other.destinationHost).toBe('evil.example')
  })
})

describe('browser actions: Always allow', () => {
  const entries = [{ host: 'shop.example', kind: 'submit' as const }]
  const card = { kind: 'submit' as const, pageHost: 'shop.example', control: 'Send message', otherSite: false, enteredBlocked: false }
  it('AC-2.9 standingAllowed is per site and kind and never for money, another destination or an entered blocked site', () => {
    expect(standingAllowed(entries, card)).toBe(true)
    expect(standingAllowed(entries, { ...card, kind: 'upload' })).toBe(false)
    expect(standingAllowed(entries, { ...card, pageHost: 'other.example' })).toBe(false)
    expect(standingAllowed(entries, { ...card, pageHost: 'www.shop.example' })).toBe(false)
    expect(standingAllowed([{ host: 'www.shop.example', kind: 'submit' }], { ...card, pageHost: 'shop.example' })).toBe(false)
    expect(standingAllowed(entries, { ...card, control: 'Pagar ahora' })).toBe(false)
    expect(standingAllowed(entries, { ...card, control: 'Delete account' })).toBe(false)
    expect(standingAllowed(entries, { ...card, otherSite: true })).toBe(false)
    expect(standingAllowed(entries, { ...card, enteredBlocked: true })).toBe(false)
    expect(standingAllowed([], card)).toBe(false)
  })
})

describe('browser actions: Watch Mode and who is offered the tools', () => {
  it('AC-1.11 actionsAllowed is true only for a visible window that is not minimized', () => {
    expect(actionsAllowed({ visible: true, minimized: false })).toBe(true)
    expect(actionsAllowed({ visible: false, minimized: false })).toBe(false)
    expect(actionsAllowed({ visible: true, minimized: true })).toBe(false)
  })

  const desktop: BrowserRunFacts & { actionsOn: boolean; windowOpen: boolean; windowVisible: boolean } = {
    depth: 0, unattended: false, unattendedAsked: false, hasSeat: false, ownerTurn: true, switchOn: true, actionsOn: true, windowOpen: true, windowVisible: true
  }
  const offers = (extra: Partial<typeof desktop>) => offersBrowserActions({ ...desktop, ...extra })
  it('AC-1.9 AC-1.10 offersBrowserActions: the desktop and the owner\'s Telegram turn with a visible window, nothing else', () => {
    expect(offers({})).toBe(true)
    expect(offers({ actionsOn: false })).toBe(false)
    expect(offers({ switchOn: false })).toBe(false)
    expect(offers({ channel: 'telegram' })).toBe(true)
    expect(offers({ channel: 'telegram', windowOpen: false })).toBe(false)
    expect(offers({ channel: 'telegram', windowVisible: false })).toBe(false)
    expect(offers({ channel: 'telegram', ownerTurn: false })).toBe(false)
    expect(offers({ ownerTurn: false })).toBe(false)
    for (const channel of ['whatsapp', 'voice', 'remote', 'company'] as const) expect(offers({ channel }), channel).toBe(false)
  })
  it('AC-2.6 company, sub-agent and unattended runs get no action tool', () => {
    expect(offers({ hasSeat: true })).toBe(false)
    expect(offers({ depth: 1 })).toBe(false)
    expect(offers({ unattended: true, unattendedAsked: true })).toBe(false)
  })
})

describe('browser actions: the Chrome preset', () => {
  it('AC-7.2 chromePresetServer includes --no-usage-statistics (spike T1 assumed) and pins the version', async () => {
    const { chromePresetServer } = await import('../src/shared/browser/chrome-preset')
    expect(chromePresetServer()).toEqual({ type: 'stdio', command: 'npx', args: ['-y', 'chrome-devtools-mcp@1.11.0', '--no-usage-statistics'], enabled: true })
  })
  it('AC-7.2 an entry that already exists is not changed', async () => {
    const { withChromePreset } = await import('../src/shared/browser/chrome-preset')
    const mine = { type: 'stdio' as const, command: 'npx', args: ['-y', 'chrome-devtools-mcp@1.0.0'], enabled: true }
    expect(withChromePreset({ 'chrome-devtools': mine })['chrome-devtools']).toBe(mine)
    expect(JSON.stringify(withChromePreset({})['chrome-devtools'])).toContain('--no-usage-statistics')
  })
})
