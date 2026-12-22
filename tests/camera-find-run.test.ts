import { describe, expect, it } from 'vitest'
import { type AddressDeps, changeAddresses } from '../src/coordinator/home/address'
import { FIND_LIMIT_MS, type FindDeps, findCameras } from '../src/coordinator/home/find'

const file = (hosts: Record<string, string>, ids: Record<string, string | undefined> = {}) =>
  JSON.stringify({
    data: {
      entries: Object.entries(hosts).map(([entry_id, host]) => ({ entry_id, domain: 'onvif', ...(ids[entry_id] ? { unique_id: ids[entry_id] } : {}), data: { host, username: 'u', password: 'p' } }))
    }
  })

const arp = (rows: [string, string][]) => `Interfaz: 192.168.100.25 --- 0x7\n${rows.map(([ip, mac]) => `  ${ip}   ${mac}   dinámico`).join('\n')}\n`

function findFakes(opts: { arp: [string, string][]; ids?: Record<string, string | undefined>; states?: Record<string, string>; learned?: Record<string, string>; interfaces?: FindDeps['interfaces']; slowArp?: boolean }) {
  const pokes: string[] = []
  const learned = new Map(Object.entries(opts.learned ?? {}))
  const hosts = { 'e-hab': '192.168.100.52', 'e-afu': '192.168.100.53' }
  const deps: FindDeps = {
    interfaces: opts.interfaces ?? (() => ({ Ethernet: [{ address: '192.168.100.25', netmask: '255.255.255.0', family: 'IPv4', internal: false }] })),
    poke: (ip) => void pokes.push(ip),
    readArp: () => (opts.slowArp ? new Promise(() => undefined) : Promise.resolve(arp(opts.arp))),
    readEntries: async () => file(hosts, opts.ids ?? { 'e-hab': 'cc:ba:bd:74:49:56', 'e-afu': 'cc:ba:bd:74:5f:28' }),
    cameras: async () => [
      { deviceId: 'd-hab', name: 'Habitación', entryId: 'e-hab' },
      { deviceId: 'd-afu', name: 'Afuera', entryId: 'e-afu' }
    ],
    entries: async () => [
      { entryId: 'e-hab', domain: 'onvif', title: 'Habitación', state: opts.states?.['e-hab'] ?? 'loaded' },
      { entryId: 'e-afu', domain: 'onvif', title: 'Afuera', state: opts.states?.['e-afu'] ?? 'loaded' }
    ],
    learned: { get: (id) => learned.get(id), set: (id, mac) => void learned.set(id, mac) },
    wait: async () => undefined,
    limit: (ms) => new Promise((_, reject) => setTimeout(() => reject(new Error(`limit ${ms}`)), 5))
  }
  return { deps, pokes, learned }
}

describe('find moved cameras, the search (080)', () => {
  it('AC-1.2 AC-1.10 BR-8 BR-9 pokes every other address of the /24 once, reads the table and changes nothing', async () => {
    const { deps, pokes } = findFakes({ arp: [['192.168.100.61', 'cc-ba-bd-74-49-56'], ['192.168.100.53', 'cc-ba-bd-74-5f-28']] })
    const found = await findCameras(deps)
    expect(pokes).toHaveLength(253)
    expect(new Set(pokes).size).toBe(253)
    expect(pokes).not.toContain('192.168.100.25')
    expect(pokes[0]).toBe('192.168.100.1')
    expect(found.map((f) => f.state)).toEqual([{ kind: 'moved', from: '192.168.100.52', address: '192.168.100.61' }, { kind: 'same', address: '192.168.100.53' }])
  })

  it('AC-1.2 ends with a plain refusal when the search takes longer than its limit', async () => {
    expect(FIND_LIMIT_MS).toBe(20_000)
    const { deps } = findFakes({ arp: [], slowArp: true })
    await expect(findCameras(deps)).rejects.toMatchObject({ text: { key: 'tool.home.find.timeout' } })
  })

  it('BR-9 refuses when the PC has no usable network', async () => {
    const { deps, pokes } = findFakes({ arp: [], interfaces: () => ({ 'vEthernet (WSL)': [{ address: '172.25.80.1', netmask: '255.255.240.0', family: 'IPv4', internal: false }] }) })
    await expect(findCameras(deps)).rejects.toMatchObject({ text: { key: 'tool.home.find.noNetwork' } })
    expect(pokes).toEqual([])
  })

  it('BR-10 learns a missing MAC from the working address of a loaded camera and keeps it', async () => {
    const { deps, learned } = findFakes({ ids: { 'e-hab': 'SN-1', 'e-afu': 'cc:ba:bd:74:5f:28' }, arp: [['192.168.100.52', 'cc-ba-bd-74-49-56'], ['192.168.100.53', 'cc-ba-bd-74-5f-28']] })
    const found = await findCameras(deps)
    expect(learned.get('d-hab')).toBe('cc:ba:bd:74:49:56')
    expect(found[0].state).toEqual({ kind: 'same', address: '192.168.100.52' })
  })

  it('BR-10 never learns from a camera that is not loaded (its old address may be someone else now)', async () => {
    const { deps, learned } = findFakes({ ids: { 'e-hab': 'SN-1', 'e-afu': 'cc:ba:bd:74:5f:28' }, states: { 'e-hab': 'setup_retry' }, arp: [['192.168.100.52', '11-22-33-44-55-66']] })
    const found = await findCameras(deps)
    expect(learned.has('d-hab')).toBe(false)
    expect(found[0].state).toEqual({ kind: 'noMac' })
  })

  it('BR-10 uses a MAC learned before', async () => {
    const { deps } = findFakes({ ids: { 'e-hab': 'SN-1', 'e-afu': 'cc:ba:bd:74:5f:28' }, states: { 'e-hab': 'setup_retry' }, learned: { 'd-hab': 'cc:ba:bd:74:49:56' }, arp: [['192.168.100.61', 'cc-ba-bd-74-49-56']] })
    expect((await findCameras(deps))[0].state).toEqual({ kind: 'moved', from: '192.168.100.52', address: '192.168.100.61' })
  })
})

function moveFakes(loaded: Record<string, boolean>) {
  let json = file({ 'e-hab': '192.168.100.52', 'e-afu': '192.168.100.53' })
  const writes: Record<string, string>[] = []
  const hostsNow = () => Object.fromEntries(JSON.parse(json).data.entries.map((e: { entry_id: string; data: { host: string } }) => [e.entry_id, e.data.host]))
  const deps: AddressDeps = {
    deviceOf: (id) => (id === 'd-hab' ? { deviceId: 'd-hab', name: 'Habitación', entryIds: ['e-hab'] } : id === 'd-afu' ? { deviceId: 'd-afu', name: 'Afuera', entryIds: ['e-afu'] } : null),
    entries: async () => [
      { entryId: 'e-hab', domain: 'onvif', title: 'Habitación', state: writes.length === 1 && !loaded['e-hab'] ? 'setup_retry' : 'loaded' },
      { entryId: 'e-afu', domain: 'onvif', title: 'Afuera', state: writes.length === 1 && !loaded['e-afu'] ? 'setup_retry' : 'loaded' }
    ],
    readEntries: async () => json,
    rewriteEntries: async (edit) => {
      json = edit(json)
      writes.push(hostsNow())
    },
    hasDevice: () => true,
    ready: () => true,
    wait: async () => undefined,
    now: (() => {
      let t = 0
      return () => (t += 10_000)
    })()
  }
  return { deps, writes }
}

describe('find moved cameras, moving them (080)', () => {
  it('AC-1.4 BR-7 moves every camera in one rewrite, keeping the rest of each entry', async () => {
    const { deps, writes } = moveFakes({ 'e-hab': true, 'e-afu': true })
    const done = await changeAddresses(deps, [
      { deviceId: 'd-hab', address: '192.168.100.61' },
      { deviceId: 'd-afu', address: '192.168.100.70' }
    ])
    expect(writes).toEqual([{ 'e-hab': '192.168.100.61', 'e-afu': '192.168.100.70' }])
    expect(done).toEqual({
      moved: [
        { name: 'Habitación', old: '192.168.100.52', address: '192.168.100.61' },
        { name: 'Afuera', old: '192.168.100.53', address: '192.168.100.70' }
      ],
      back: []
    })
  })

  it('AC-1.6 writes the old address back only for the camera that did not answer, in one more rewrite', async () => {
    const { deps, writes } = moveFakes({ 'e-hab': false, 'e-afu': true })
    const done = await changeAddresses(deps, [
      { deviceId: 'd-hab', address: '192.168.100.61' },
      { deviceId: 'd-afu', address: '192.168.100.70' }
    ])
    expect(writes).toEqual([
      { 'e-hab': '192.168.100.61', 'e-afu': '192.168.100.70' },
      { 'e-hab': '192.168.100.52', 'e-afu': '192.168.100.70' }
    ])
    expect(done.back).toEqual([{ name: 'Habitación', address: '192.168.100.61' }])
    expect(done.moved).toEqual([{ name: 'Afuera', old: '192.168.100.53', address: '192.168.100.70' }])
  })

  it('AC-1.5 refuses the whole list before touching Home Assistant when one address is not private, or the list is empty', async () => {
    const { deps, writes } = moveFakes({})
    await expect(changeAddresses(deps, [{ deviceId: 'd-hab', address: '8.8.8.8' }])).rejects.toMatchObject({ text: { key: 'tool.home.address.refused.range' } })
    await expect(changeAddresses(deps, [])).rejects.toMatchObject({ text: { key: 'tool.home.find.nothing' } })
    await expect(changeAddresses(deps, [{ deviceId: 'nope', address: '192.168.100.61' }])).rejects.toMatchObject({ text: { key: 'tool.ha.noDevice' } })
    expect(writes).toEqual([])
  })
})
