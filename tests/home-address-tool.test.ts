import { describe, expect, it } from 'vitest'
import type { AddressDeps } from '../src/coordinator/home/address'
import { homeSetDeviceAddressTool, homeTools } from '../src/coordinator/tools/home'

const stored = (host: string): string => JSON.stringify({ data: { entries: [{ entry_id: 'e-cam', domain: 'onvif', data: { host, username: 'u', password: 'p' } }] } })

function ctxWith(mode: 'managed' | 'external' = 'managed') {
  let file = stored('192.168.100.52')
  const audit: unknown[] = []
  const things = [
    { id: 'camera.patio', entityId: 'camera.patio', name: 'Patio', kind: 'camera' },
    { id: 'switch.patio_ir', entityId: 'switch.patio_ir', name: 'Patio IR', kind: 'switch' },
    { id: 'light.lamp', entityId: 'light.lamp', name: 'Lámpara', kind: 'light' }
  ]
  const deps: AddressDeps = {
    deviceOf: (id) => (id.includes('patio') ? { deviceId: 'dev-cam', name: 'Patio', entryIds: ['e-cam'] } : { deviceId: 'dev-lamp', name: 'Lámpara', entryIds: ['e-lamp'] }),
    entries: async () => [
      { entryId: 'e-cam', domain: 'onvif', title: 'Patio', state: 'loaded' },
      { entryId: 'e-lamp', domain: 'tplink', title: 'Lámpara', state: 'loaded' }
    ],
    readEntries: async () => file,
    rewriteEntries: async (edit) => {
      file = edit(file)
    },
    hasDevice: () => true,
    ready: () => true,
    wait: async () => undefined,
    now: () => 0
  }
  const home = {
    hub: { ready: true, find: (q: string) => things.filter((t) => t.name.toLowerCase().includes(q.toLowerCase()) || t.id === q), snapshot: () => ({ things, areas: [] }) },
    engine: { status: () => ({ state: 'ready', mode }) },
    addressDeps: () => deps
  }
  const ctx = { settings: { home: { enabled: true, mode } }, language: 'en', home, reportAudit: (d: unknown) => audit.push(d), signal: new AbortController().signal } as never
  return { ctx, audit, file: () => file }
}

const run = async (input: Record<string, unknown>, ctx: never) => homeSetDeviceAddressTool.run(homeSetDeviceAddressTool.schema.parse(input), ctx)

describe('home_set_device_address (072)', () => {
  it('AC-2.1 changes the address of the camera named, whichever of its parts matches', async () => {
    const { ctx, file } = ctxWith()
    expect(String(await run({ target: 'patio', address: '192.168.100.70' }, ctx))).toContain('192.168.100.52')
    expect(JSON.parse(file()).data.entries[0].data.host).toBe('192.168.100.70')
  })

  it('AC-2.4 is a write tool with a preview "<device>: <old> → <new>" and its own audit action', async () => {
    expect(homeSetDeviceAddressTool.risk).toBe('write')
    expect(homeSetDeviceAddressTool.auditAction).toBe('home.address')
    const { ctx } = ctxWith()
    expect(await homeSetDeviceAddressTool.preview?.(homeSetDeviceAddressTool.schema.parse({ target: 'patio', address: '192.168.100.70' }), ctx)).toEqual({ note: 'Patio: 192.168.100.52 → 192.168.100.70' })
  })

  it('AC-2.3 refuses a device that is not ONVIF, and AC-2.2 several devices', async () => {
    const { ctx } = ctxWith()
    await expect(run({ target: 'lámpara', address: '192.168.100.70' }, ctx)).rejects.toMatchObject({ text: { key: 'tool.home.address.onlyOnvif' } })
    await expect(run({ target: 'a', address: '192.168.100.70' }, ctx)).rejects.toMatchObject({ text: { key: 'tool.home.several' } })
  })

  it('AC-2.7 refuses a bad address before any card', async () => {
    const { ctx } = ctxWith()
    await expect(homeSetDeviceAddressTool.validate?.(homeSetDeviceAddressTool.schema.parse({ target: 'patio', address: '8.8.8.8' }), ctx)).rejects.toMatchObject({ text: { key: 'tool.home.address.refused.range' } })
  })

  it('AC-1.13 refuses with an external Home Assistant', async () => {
    const { ctx } = ctxWith('external')
    await expect(run({ target: 'patio', address: '192.168.100.70' }, ctx)).rejects.toMatchObject({ text: { key: 'tool.home.address.managedOnly' } })
  })

  it('AC-2.5 AC-4.1 takes no credential and audits ids, never addresses', async () => {
    expect(Object.keys((homeSetDeviceAddressTool.schema as unknown as { shape: object }).shape).sort()).toEqual(['address', 'target'])
    const { ctx, audit } = ctxWith()
    await run({ target: 'patio', address: '192.168.100.70' }, ctx)
    expect(audit).toEqual([{ deviceId: 'dev-cam', domain: 'onvif' }])
    expect(JSON.stringify(audit)).not.toContain('192.168')
  })

  it('AC-2.6 is one of the house tools, which companies never get (013 BR-19)', () => {
    expect(homeTools).toContain(homeSetDeviceAddressTool)
  })
})
