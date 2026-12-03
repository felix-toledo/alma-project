import { describe, expect, it } from 'vitest'
import { es } from '../src/shared/i18n/es'
import {
  canRaise,
  channelAllowsSecret,
  decideReply,
  INPUT_LIMITS,
  inputOriginOf,
  inputOutcomeText,
  type InputKind,
  type InputOrigin,
  type OpenRequest
} from '../src/shared/input/request'

const open = (kind: InputKind = 'secret'): OpenRequest => ({ requestId: 'r1', kind, surfaces: ['telegram'], openedAt: 0 })

describe('AC-1.1 decideReply', () => {
  it('AC-1.1 decideReply table', () => {
    const owner = { fromOwner: true, text: 'hunter2' }
    expect(decideReply(open(), { ...owner, fromOwner: false })).toBe('ordinary')
    expect(decideReply(open(), owner)).toBe('secret-reply')
    expect(decideReply(open(), { ...owner, text: '/start' })).toBe('secret-reply')
    expect(decideReply(open(), { ...owner, text: null })).toBe('ordinary')
    expect(decideReply(open(), { ...owner, viaVoice: true })).toBe('ordinary')
    expect(decideReply(open(), { fromOwner: true, text: null, cancelPressed: true })).toBe('cancel')
    expect(decideReply(null, owner)).toBe('ordinary')
    expect(decideReply(null, { fromOwner: true, text: null, cancelPressed: true })).toBe('ordinary')
  })

  it('AC-1.1 a non-owner cannot cancel', () => {
    expect(decideReply(open(), { fromOwner: false, text: null, cancelPressed: true })).toBe('ordinary')
  })

  it('AC-1.3 only a secret request takes the secret path', () => {
    expect(decideReply(open('value'), { fromOwner: true, text: 'x' })).toBe('ordinary')
    expect(decideReply(open('choice'), { fromOwner: true, text: 'x' })).toBe('ordinary')
  })

  it('AC-2.4 a null text is ordinary', () => {
    expect(decideReply(open(), { fromOwner: true, text: null })).toBe('ordinary')
  })
})

describe('canRaise', () => {
  it('AC-2.2 canRaise refuses a second open request in a chat', () => {
    expect(canRaise({ openInChat: true, attemptsForDestination: 0 })).toEqual({ ok: false, reason: 'busy' })
  })

  it('AC-3.2 canRaise allows three per destination and refuses the fourth', () => {
    for (const attemptsForDestination of [0, 1, 2]) expect(canRaise({ openInChat: false, attemptsForDestination })).toEqual({ ok: true })
    expect(canRaise({ openInChat: false, attemptsForDestination: INPUT_LIMITS.perDestination })).toEqual({ ok: false, reason: 'limit' })
    expect(INPUT_LIMITS).toEqual({ waitMs: 600_000, perDestination: 3 })
  })
})

describe('channelAllowsSecret', () => {
  it('AC-6.1 channelAllowsSecret table', () => {
    const table: Record<InputOrigin, boolean> = {
      desktop: true,
      telegram: true,
      whatsapp: false,
      voice: false,
      remote: false,
      company: false,
      subagent: false,
      unattended: false
    }
    for (const [origin, allowed] of Object.entries(table)) expect(channelAllowsSecret(origin as InputOrigin)).toBe(allowed)
  })

  it('AC-6.2 remote is refused', () => {
    expect(channelAllowsSecret('remote')).toBe(false)
  })
})

describe('inputOutcomeText', () => {
  it('AC-4.2 inputOutcomeText is a dictionary key for each outcome', () => {
    for (const outcome of ['given', 'cancelled', 'expired'] as const) {
      expect(Object.hasOwn(es, inputOutcomeText(outcome).key)).toBe(true)
    }
  })
})

describe('inputOriginOf', () => {
  it('AC-6.1 a run that is not a person on a channel reports the refused origin first', () => {
    expect(inputOriginOf({ unattended: true, depth: 0, channel: 'telegram' })).toBe('unattended')
    expect(inputOriginOf({ inCompany: true, depth: 0 })).toBe('company')
    expect(inputOriginOf({ depth: 1, channel: 'telegram' })).toBe('subagent')
    expect(inputOriginOf({ depth: 0, channel: 'telegram' })).toBe('telegram')
    expect(inputOriginOf({ depth: 0 })).toBe('desktop')
  })
})
