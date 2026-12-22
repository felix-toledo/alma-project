import { describe, expect, it } from 'vitest'
import { checkDeviceAddress, entryHost, withEntryHost } from '../src/shared/home-address'

const entries = JSON.stringify({
  version: 1,
  data: {
    entries: [
      { entry_id: 'cam', domain: 'onvif', title: 'Patio', data: { host: '192.168.100.52', port: 2020, username: 'u', password: 'p' }, options: { x: 1 } },
      { entry_id: 'lamp', domain: 'tplink', data: { host: '192.168.100.60' } }
    ]
  }
})

describe('device address check (072 BR-10)', () => {
  it('AC-1.5 accepts a private IPv4 address and refuses everything else', () => {
    for (const ok of ['192.168.100.53', '10.0.0.7', '172.16.4.2', '172.31.255.254', ' 192.168.1.9 ']) expect(checkDeviceAddress(ok, null)).toEqual({ ok: true, address: ok.trim() })
    const reason = (input: string) => (checkDeviceAddress(input, null) as { reason: string }).reason
    expect(reason('')).toBe('empty')
    for (const bad of ['camara.local', 'http://192.168.1.2', '192.168.1.2:2020', '192.168.1.2/x', '192.168.1 .2', '192.168.1', '192.168.1.256', '::1', 'fe80::1', '192.168.01.2']) expect(reason(bad)).toBe('format')
    for (const outside of ['8.8.8.8', '127.0.0.1', '169.254.1.1', '100.64.0.1', '172.32.0.1', '0.0.0.0']) expect(reason(outside)).toBe('range')
  })

  it('AC-1.10 refuses the current address', () => {
    expect(checkDeviceAddress('192.168.100.52', '192.168.100.52')).toEqual({ ok: false, reason: 'same' })
  })
})

describe('stored entry address (072 BR-7, BR-9)', () => {
  it('AC-1.3 reads the address stored in the ONVIF entry, or null', () => {
    expect(entryHost(entries, 'cam')).toBe('192.168.100.52')
    expect(entryHost(entries, 'lamp')).toBeNull()
    expect(entryHost(entries, 'nope')).toBeNull()
    expect(entryHost('not json', 'cam')).toBeNull()
  })

  it('BR-7 changes only data.host of that ONVIF entry', () => {
    const next = JSON.parse(withEntryHost(entries, 'cam', '192.168.100.70'))
    const before = JSON.parse(entries)
    expect(next.data.entries[0].data).toEqual({ ...before.data.entries[0].data, host: '192.168.100.70' })
    expect({ ...next.data.entries[0], data: null }).toEqual({ ...before.data.entries[0], data: null })
    expect(next.data.entries[1]).toEqual(before.data.entries[1])
    expect(next.version).toBe(1)
    expect(() => withEntryHost(entries, 'lamp', '192.168.100.70')).toThrow()
    expect(() => withEntryHost(entries, 'nope', '192.168.100.70')).toThrow()
  })
})
