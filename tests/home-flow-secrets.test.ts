import { EventEmitter } from 'node:events'
import { describe, expect, it } from 'vitest'
import { submittedValues, type FlowStep } from '../src/shared/home'
import { cleanFlowData, FlowSecrets } from '../src/coordinator/home/flow-secrets'
import { homeAddDeviceTool } from '../src/coordinator/tools/home'
import { guardErrors } from '../src/coordinator/tools/email'

const PASSWORD = 'hunter2-secret'
const fields: FlowStep['fields'] = [
  { name: 'host', type: 'string', required: true },
  { name: 'username', type: 'string', required: true },
  { name: 'password', type: 'password', required: true },
  { name: 'note', type: 'string', required: false }
]
const form = (over: Partial<FlowStep> = {}): FlowStep => ({ flowId: 'f1', handler: 'onvif', kind: 'form', title: 'ONVIF', description: '', fields, errors: {}, ...over })

/** A hub that records what reaches Home Assistant, and inputs that answer like the card would. */
function setup(answer: 'given' | 'cancelled' | 'expired', typed = PASSWORD) {
  const sent: (Record<string, unknown> | undefined)[] = []
  const secrets = new FlowSecrets()
  const raised: unknown[] = []
  const hub = {
    ready: true,
    stepFlow: async (_id: string, data?: Record<string, unknown>) => {
      sent.push(data)
      return data === undefined ? form() : form({ kind: 'done', fields: [] })
    }
  }
  let next = 0
  const home = { hub, engine: { status: () => ({ state: 'ready' }) }, flowSecrets: secrets, beginSecret: async () => `req-${++next}` }
  const inputs = {
    raise: async (spec: { requestId: string }) => {
      raised.push(spec)
      if (answer === 'given') secrets.put(spec.requestId, typed)
      return answer
    }
  }
  const ctx = { settings: { home: { enabled: true } }, language: 'en', home, inputs, inputOrigin: 'desktop', signal: new AbortController().signal } as never
  return { ctx, sent, raised, secrets }
}

describe('Home Assistant passwords in a card (spec 059)', () => {
  it('AC-1.1 (059) the model data loses password fields and empty optional values', () => {
    const { data, dropped } = cleanFlowData({ host: '1.2.3.4', password: 'from-the-model', note: '' }, fields)
    expect(data).toEqual({ host: '1.2.3.4' })
    expect(dropped).toEqual(['password'])
  })

  it('AC-1.2 (059) the password typed in the card goes into the step, the model value is ignored and the result never holds it', async () => {
    const { ctx, sent, raised } = setup('given')
    const result = await homeAddDeviceTool.run(homeAddDeviceTool.schema.parse({ flow_id: 'f1', data: { host: '1.2.3.4', username: 'cam', password: 'from-the-model' } }), ctx)
    expect(raised).toHaveLength(1)
    expect(raised[0]).toMatchObject({ kind: 'secret', destination: { host: 'onvif', slot: 'password' }, label: { key: 'home.secret.card.title' } })
    expect(JSON.stringify(raised[0])).not.toContain(PASSWORD)
    expect(sent.at(-1)).toEqual({ host: '1.2.3.4', username: 'cam', password: PASSWORD })
    expect(result).not.toContain(PASSWORD)
    expect(result).toMatch(/Added/)
  })

  it('AC-1.3 (059) a cancelled or expired card for a required password submits nothing', async () => {
    for (const answer of ['cancelled', 'expired'] as const) {
      const { ctx, sent } = setup(answer)
      await expect(homeAddDeviceTool.run(homeAddDeviceTool.schema.parse({ flow_id: 'f1', data: { host: '1.2.3.4', username: 'cam' } }), ctx)).rejects.toThrow(/password/)
      expect(sent).toEqual([undefined])
    }
  })

  it('AC-1.4 (059) a run with no person to ask (no inputs) is refused before anything is sent', async () => {
    const { ctx, sent } = setup('given')
    const unattended = { ...(ctx as object), inputs: undefined } as never
    await expect(homeAddDeviceTool.run(homeAddDeviceTool.schema.parse({ flow_id: 'f1', data: { host: '1.2.3.4' } }), unattended)).rejects.toThrow(/card/)
    expect(sent).toEqual([undefined])
  })

  it('AC-1.5 (059) the step tells the model not to ask for passwords', async () => {
    const { ctx } = setup('given')
    const home = (ctx as { home: { hub: { startFlow?: unknown; integrations?: unknown } } }).home
    home.hub.integrations = async () => [{ domain: 'onvif', name: 'ONVIF' }]
    home.hub.startFlow = async () => form()
    const text = await homeAddDeviceTool.run(homeAddDeviceTool.schema.parse({ brand: 'onvif' }), ctx)
    expect(text).toMatch(/Password fields: do not ask for them/)
  })

  it('AC-1.6 (059) a step that comes back with an error never shows the typed password as a default', async () => {
    const { ctx } = setup('given')
    const home = (ctx as { home: { hub: { stepFlow: unknown } } }).home
    let calls = 0
    home.hub.stepFlow = async () => {
      calls++
      const back = fields.map((f) => ({ ...f, default: f.type === 'password' ? PASSWORD : f.name === 'host' ? '1.2.3.4' : undefined }))
      return form({ fields: back, errors: { base: 'cannot connect' } })
    }
    const result = await homeAddDeviceTool.run(homeAddDeviceTool.schema.parse({ flow_id: 'f1', data: { host: '1.2.3.4', username: 'cam' } }), ctx)
    expect(calls).toBe(2)
    expect(result).toContain('default "1.2.3.4"')
    expect(result).not.toContain(PASSWORD)
  })

  it('AC-2.1 (059) a held value is taken once and dropped after the wait', () => {
    let now = 0
    const secrets = new FlowSecrets(() => now)
    secrets.put('a', 'x')
    expect(secrets.take('a')).toBe('x')
    expect(secrets.take('a')).toBeUndefined()
    secrets.put('b', 'y')
    now += 600_001
    expect(secrets.take('b')).toBeUndefined()
  })

  it('AC-3.1 (059) the window leaves out empty optional fields and keeps required ones', () => {
    expect(submittedValues({ fields }, { host: '', note: '', password: 'p' })).toEqual({ host: '', password: 'p' })
  })

  it('AC-4.1 (059) an IMAP socket error emitted outside a call does not crash the process', () => {
    const client = new EventEmitter()
    guardErrors(client)
    expect(() => client.emit('error', Object.assign(new Error('read ETIMEDOUT'), { code: 'ETIMEDOUT' }))).not.toThrow()
    const bare = new EventEmitter()
    expect(() => bare.emit('error', new Error('read ETIMEDOUT'))).toThrow(/ETIMEDOUT/)
  })
})
