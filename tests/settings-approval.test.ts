import { describe, expect, it, vi } from 'vitest'
import { authorize, ApprovalBroker, type AuthorizationRequest } from '../src/coordinator/approval'
import type { Provider } from '../src/coordinator/providers/types'
import { defaultSettings } from '../src/shared/defaults'
import type { LiveEvent, Settings } from '../src/shared/types'

// Spec 041 — "Always allow" for the settings tool and the forced ask for what widens agents' power (plan §3.4).
let reviewed = 0
const fakeProvider: Provider = {
  id: 'anthropic',
  streamTurn: async () => {
    throw new Error('not used')
  },
  review: async () => {
    reviewed++
    return { verdict: 'allow', reason: 'fine' }
  },
  listModels: async () => []
}
vi.mock('../src/coordinator/providers', () => ({ getProvider: () => fakeProvider }))

const setup = (settings: Partial<Settings>, over: Partial<AuthorizationRequest> = {}) => {
  const events: LiveEvent[] = []
  const broker = new ApprovalBroker((event) => events.push(event))
  const remembered: string[] = []
  reviewed = 0
  const request: AuthorizationRequest = {
    settings: { ...defaultSettings('en'), ...settings },
    threadId: 't1',
    toolUseId: 'u1',
    toolName: 'update_settings',
    risk: 'write',
    input: {},
    workspace: '',
    taskContext: '',
    autoApprove: [],
    signal: new AbortController().signal,
    broker,
    setState: () => {},
    rememberAlwaysAllow: (name) => void remembered.push(name),
    ...over
  }
  return { broker, remembered, request }
}

/** Runs the call and, if a card appears, answers it. `asked` tells whether the person was asked. */
async function run(request: AuthorizationRequest, broker: ApprovalBroker, decision: 'allow' | 'always' | 'deny' = 'allow'): Promise<{ asked: boolean; allowAlways?: boolean; allowed: boolean }> {
  const pending = authorize(request)
  await new Promise((resolve) => setTimeout(resolve, 0))
  const card = broker.pending()[0]
  if (card) broker.respond(card.approvalId, decision, 'desktop')
  const result = await pending
  return { asked: !!card, allowed: result.allowed, ...(card ? { allowAlways: card.allowAlways } : {}) }
}

describe('update_settings approvals', () => {
  it('AC-2.8 an ordinary change asks and offers Siempre permitir', async () => {
    const { broker, remembered, request } = setup({})
    expect(await run(request, broker, 'always')).toEqual({ asked: true, allowAlways: true, allowed: true })
    expect(remembered).toEqual(['update_settings'])
  })

  it('AC-2.9 an ordinary change runs without a card when it is already allowed', async () => {
    const cases: [string, Partial<Settings>, Partial<AuthorizationRequest>][] = [
      ['rule', { alwaysAllowTools: ['update_settings'] }, {}],
      ['agent auto-approve', {}, { autoApprove: ['update_settings'] }],
      ['always-allow mode', { approvalMode: 'always-allow' }, {}]
    ]
    for (const [name, settings, over] of cases) {
      const { broker, request } = setup(settings, over)
      expect(await run(request, broker), name).toEqual({ asked: false, allowed: true })
    }
    const { broker, request } = setup({ approvalMode: 'auto-review' })
    expect(await run(request, broker)).toEqual({ asked: false, allowed: true })
    expect(reviewed).toBe(1)
  })

  it('AC-2.10 a sensitive change always asks with no Siempre permitir', async () => {
    const cases: [string, Partial<Settings>, Partial<AuthorizationRequest>][] = [
      ['needs-approval', {}, {}],
      ['always-allow', { approvalMode: 'always-allow' }, {}],
      ['rule present', { alwaysAllowTools: ['update_settings'] }, {}],
      ['agent auto-approve', {}, { autoApprove: ['update_settings'] }],
      ['auto-review', { approvalMode: 'auto-review' }, {}]
    ]
    for (const [name, settings, over] of cases) {
      const { broker, request } = setup(settings, { alwaysAsk: true, ...over })
      expect(await run(request, broker), name).toEqual({ asked: true, allowAlways: false, allowed: true })
      expect(reviewed, `${name}: the reviewer is not consulted`).toBe(0)
    }
    // "always" cannot be stored from a card that did not offer it
    const { broker, remembered, request } = setup({}, { alwaysAsk: true })
    expect((await run(request, broker, 'always')).allowed).toBe(true)
    expect(remembered).toEqual([])
  })

  it('AC-2.6 read-only mode denies even a sensitive call without asking', async () => {
    const { broker, request } = setup({ approvalMode: 'blocked' }, { alwaysAsk: true })
    expect(await run(request, broker)).toEqual({ asked: false, allowed: false })
  })

  it('AC-2.12 after Quitar the next ordinary change asks again', async () => {
    const withRule = setup({ alwaysAllowTools: ['update_settings'] })
    expect((await run(withRule.request, withRule.broker)).asked).toBe(false)
    const removed = setup({ alwaysAllowTools: [] })
    expect((await run(removed.request, removed.broker)).asked).toBe(true)
  })
})

describe('the note of a call that always asks (spec 046 AC-6.2)', () => {
  const noteOf = async (over: Partial<AuthorizationRequest>): Promise<string | undefined> => {
    const { broker, request } = setup({}, { alwaysAsk: true, ...over })
    const pending = authorize(request)
    await new Promise((resolve) => setTimeout(resolve, 0))
    const card = broker.pending()[0]
    broker.respond(card.approvalId, 'allow', 'desktop')
    await pending
    return card.reason
  }

  it('AC-6.2 (046) an alwaysAsk tool can supply its own note and the settings note stays the default', async () => {
    expect(await noteOf({})).toBe('This change gives agents more power, so it always asks')
    const own = await noteOf({ askNote: 'tool.spotify.installNote' })
    expect(own).toMatch(/installs software/)
    expect(own).not.toMatch(/agents more power/)
  })
})
