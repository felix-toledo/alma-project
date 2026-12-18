import { describe, expect, it } from 'vitest'
import { type AddressDeps, addressInfo, changeAddress } from '../src/coordinator/home/address'

const stored = (host: string): string => JSON.stringify({ data: { entries: [{ entry_id: 'e-cam', domain: 'onvif', data: { host, username: 'u', password: 'p' } }, { entry_id: 'e-lamp', domain: 'tplink', data: { host: '192.168.100.9' } }] } })

function fakes(opts: { states?: string[]; idAfter?: boolean } = {}) {
  let file = stored('192.168.100.52')
  const writes: string[] = []
  const states = [...(opts.states ?? ['loaded'])]
  let deviceThere = true
  const deps: AddressDeps = {
    deviceOf: (id) => (id === 'cam' || id === 'camera.patio' ? { deviceId: 'dev-cam', name: 'Patio', entryIds: ['e-cam'] } : id === 'lamp' ? { deviceId: 'dev-lamp', name: 'Lámpara', entryIds: ['e-lamp'] } : null),
    entries: async () => [
      { entryId: 'e-cam', domain: 'onvif', title: 'Patio', state: states.length > 1 ? (states.shift() as string) : states[0] },
      { entryId: 'e-lamp', domain: 'tplink', title: 'Lámpara', state: 'loaded' }
    ],
    readEntries: async () => file,
    rewriteEntries: async (edit) => {
      file = edit(file)
      writes.push(JSON.parse(file).data.entries[0].data.host)
      if (opts.idAfter === false) deviceThere = false
    },
    hasDevice: () => deviceThere,
    ready: () => true,
    wait: async () => undefined,
    now: (() => {
      let t = 0
      return () => (t += 10_000)
    })()
  }
  return { deps, writes, file: () => file }
}

describe('change a camera address (072)', () => {
  it('AC-1.3 reads the current address of an ONVIF device, or says it is not available', async () => {
    const { deps } = fakes()
    expect(await addressInfo(deps, 'camera.patio')).toEqual({ available: true, current: '192.168.100.52' })
    expect(await addressInfo(deps, 'lamp')).toEqual({ available: false, current: null })
  })

  it('AC-1.4 AC-3.1 writes only the new address and keeps the same device', async () => {
    const { deps, writes, file } = fakes()
    expect(await changeAddress(deps, 'cam', '192.168.100.70')).toEqual({ name: 'Patio', old: '192.168.100.52', address: '192.168.100.70' })
    expect(writes).toEqual(['192.168.100.70'])
    const entry = JSON.parse(file()).data.entries[0]
    expect(entry.data).toEqual({ host: '192.168.100.70', username: 'u', password: 'p' })
  })

  it('AC-1.5 AC-1.10 AC-2.7 refuses a bad or the same address without touching Home Assistant', async () => {
    const { deps, writes } = fakes()
    await expect(changeAddress(deps, 'cam', '8.8.8.8')).rejects.toMatchObject({ text: { key: 'tool.home.address.refused.range' } })
    await expect(changeAddress(deps, 'cam', 'cam.local')).rejects.toMatchObject({ text: { key: 'tool.home.address.refused.format' } })
    await expect(changeAddress(deps, 'cam', '192.168.100.52')).rejects.toMatchObject({ text: { key: 'tool.home.address.refused.same' } })
    expect(writes).toEqual([])
  })

  it('AC-2.3 refuses a device that is not ONVIF or that does not exist', async () => {
    const { deps, writes } = fakes()
    await expect(changeAddress(deps, 'lamp', '192.168.100.70')).rejects.toMatchObject({ text: { key: 'tool.home.address.onlyOnvif' } })
    await expect(changeAddress(deps, 'nope', '192.168.100.70')).rejects.toMatchObject({ text: { key: 'tool.ha.noDevice' } })
    expect(writes).toEqual([])
  })

  it('AC-1.6 AC-3.2 writes the old address back when the camera does not come up in time', async () => {
    const { deps, writes, file } = fakes({ states: ['setup_retry'] })
    await expect(changeAddress(deps, 'cam', '192.168.100.70')).rejects.toMatchObject({ text: { key: 'tool.home.address.unreachable' } })
    expect(writes).toEqual(['192.168.100.70', '192.168.100.52'])
    expect(JSON.parse(file()).data.entries[0].data.host).toBe('192.168.100.52')
  })

  it('AC-1.4 waits while the entry is still starting', async () => {
    const { deps, writes } = fakes({ states: ['not_loaded', 'setup_in_progress', 'loaded'] })
    await expect(changeAddress(deps, 'cam', '192.168.100.70')).resolves.toMatchObject({ address: '192.168.100.70' })
    expect(writes).toEqual(['192.168.100.70'])
  })

  it('AC-3.5 reports a failure when the device id did not survive', async () => {
    const { deps } = fakes({ idAfter: false })
    await expect(changeAddress(deps, 'cam', '192.168.100.70')).rejects.toMatchObject({ text: { key: 'tool.home.address.idChanged' } })
  })
})
