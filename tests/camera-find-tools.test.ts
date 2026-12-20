import { describe, expect, it } from 'vitest'
import type { AddressDeps } from '../src/coordinator/home/address'
import type { FindDeps } from '../src/coordinator/home/find'
import { homeFindCamerasTool, homeMoveCamerasTool, homeTools } from '../src/coordinator/tools/home'

const stored = (hab: string, afu: string) =>
  JSON.stringify({
    data: {
      entries: [
        { entry_id: 'e-hab', domain: 'onvif', unique_id: 'cc:ba:bd:74:49:56', data: { host: hab, password: 'p' } },
        { entry_id: 'e-afu', domain: 'onvif', unique_id: 'cc:ba:bd:74:5f:28', data: { host: afu, password: 'p' } }
      ]
    }
  })

function ctxWith(opts: { mode?: 'managed' | 'external'; arp?: string } = {}) {
  const mode = opts.mode ?? 'managed'
  let file = stored('192.168.100.52', '192.168.100.53')
  const audit: unknown[] = []
  const pokes: string[] = []
  const entries = async () => [
    { entryId: 'e-hab', domain: 'onvif', title: 'Habitación', state: 'loaded' },
    { entryId: 'e-afu', domain: 'onvif', title: 'Afuera', state: 'loaded' }
  ]
  const findDeps: FindDeps = {
    interfaces: () => ({ Ethernet: [{ address: '192.168.100.25', netmask: '255.255.255.0', family: 'IPv4', internal: false }] }),
    poke: (ip) => void pokes.push(ip),
    readArp: async () => opts.arp ?? '  192.168.100.61   cc-ba-bd-74-49-56   dinámico\n  192.168.100.53   cc-ba-bd-74-5f-28   dinámico\n',
    readEntries: async () => file,
    cameras: async () => [
      { deviceId: 'd-hab', name: 'Habitación', entryId: 'e-hab' },
      { deviceId: 'd-afu', name: 'Afuera', entryId: 'e-afu' }
    ],
    entries,
    learned: { get: () => undefined, set: () => undefined },
    wait: async () => undefined,
    limit: () => new Promise(() => undefined)
  }
  const addressDeps: AddressDeps = {
    deviceOf: (id) => (id === 'd-hab' ? { deviceId: 'd-hab', name: 'Habitación', entryIds: ['e-hab'] } : id === 'd-afu' ? { deviceId: 'd-afu', name: 'Afuera', entryIds: ['e-afu'] } : null),
    entries,
    readEntries: async () => file,
    rewriteEntries: async (edit) => {
      file = edit(file)
    },
    hasDevice: () => true,
    ready: () => true,
    wait: async () => undefined,
    now: () => 0
  }
  const home = { hub: { ready: true }, engine: { status: () => ({ state: 'ready', mode }) }, addressDeps: () => addressDeps, findDeps: () => findDeps }
  const ctx = { settings: { home: { enabled: true, mode } }, language: 'es', home, reportAudit: (d: unknown) => audit.push(d), signal: new AbortController().signal } as never
  return { ctx, audit, pokes, file: () => file }
}

const findRun = (ctx: never) => homeFindCamerasTool.run(homeFindCamerasTool.schema.parse({}), ctx)
const moveRun = (ctx: never) => homeMoveCamerasTool.run(homeMoveCamerasTool.schema.parse({}), ctx)

describe('find and move cameras from an agent (080)', () => {
  it('AC-1.8 BR-6 the search tool is read-only, takes no input and moves nothing', async () => {
    expect(homeFindCamerasTool.risk).toBe('read')
    expect(Object.keys((homeFindCamerasTool.schema as unknown as { shape: object }).shape)).toEqual([])
    const { ctx, file } = ctxWith()
    const text = String(await findRun(ctx))
    expect(text).toContain('Habitación: moved from 192.168.100.52 to 192.168.100.61.')
    expect(text).toContain('Afuera: still at 192.168.100.53.')
    expect(file()).toBe(stored('192.168.100.52', '192.168.100.53'))
  })

  it('AC-1.12 BR-12 the move tool is a write tool that always asks, also in «Permitir todo», with a preview of what moves', async () => {
    expect(homeMoveCamerasTool.risk).toBe('write')
    expect(homeMoveCamerasTool.auditAction).toBe('home.address')
    const { ctx } = ctxWith()
    expect(homeMoveCamerasTool.alwaysAsk?.({}, ctx)).toBe(true)
    expect(await homeMoveCamerasTool.preview?.({}, ctx)).toEqual({ note: 'Habitación: 192.168.100.52 → 192.168.100.61' })
  })

  it('AC-1.4 moves only what its own search shows, in one go', async () => {
    const { ctx, file } = ctxWith()
    expect(String(await moveRun(ctx))).toContain('Done: Habitación went from 192.168.100.52 to 192.168.100.61.')
    expect(file()).toBe(JSON.stringify(JSON.parse(stored('192.168.100.61', '192.168.100.53')), null, 2))
  })

  it('AC-1.3 with nothing moved, the move tool says so and writes nothing', async () => {
    const { ctx, file } = ctxWith({ arp: '  192.168.100.52   cc-ba-bd-74-49-56   dinámico\n' })
    await expect(moveRun(ctx)).rejects.toMatchObject({ text: { key: 'tool.home.find.noneMoved' } })
    expect(file()).toBe(stored('192.168.100.52', '192.168.100.53'))
  })

  it('AC-1.1 both refuse with an external Home Assistant', async () => {
    const { ctx, pokes } = ctxWith({ mode: 'external' })
    await expect(findRun(ctx)).rejects.toMatchObject({ text: { key: 'tool.home.address.managedOnly' } })
    await expect(moveRun(ctx)).rejects.toMatchObject({ text: { key: 'tool.home.address.managedOnly' } })
    expect(pokes).toEqual([])
  })

  it('BR-5 the audit holds counts and ids, never an address or a MAC', async () => {
    const { ctx, audit } = ctxWith()
    await findRun(ctx)
    await moveRun(ctx)
    expect(JSON.stringify(audit)).not.toMatch(/192\.168|cc:ba/)
    expect(audit).toEqual([{ cameras: 2, moved: 1 }, { cameras: 2, moved: 1 }, { done: 1, back: 0 }])
  })

  it('is one of the house tools, which companies never get (013 BR-19)', () => {
    expect(homeTools).toContain(homeFindCamerasTool)
    expect(homeTools).toContain(homeMoveCamerasTool)
  })
})
