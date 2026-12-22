import { describe, expect, it } from 'vitest'
import { canFindCameras, entryMacs, matchCameras, needsFindShortcut, parseArp, parseMac, subnet24 } from '../src/shared/camera-find'

const entries = JSON.stringify({
  data: {
    entries: [
      { entry_id: 'e-hab', domain: 'onvif', unique_id: 'cc:ba:bd:74:49:56', data: { host: '192.168.100.52' } },
      { entry_id: 'e-afu', domain: 'onvif', unique_id: 'CCBABD745F28', data: { host: '192.168.100.53' } },
      { entry_id: 'e-serial', domain: 'onvif', unique_id: 'SN-2231X0091', data: { host: '192.168.100.54' } },
      { entry_id: 'e-lamp', domain: 'tplink', unique_id: 'aa:bb:cc:dd:ee:ff', data: { host: '192.168.100.9' } }
    ]
  }
})

const arpEs = `
Interfaz: 192.168.100.25 --- 0x7
  Dirección de Internet          Dirección física      Tipo
  192.168.100.1         a0-b1-c2-d3-e4-f5     dinámico
  192.168.100.61        cc-ba-bd-74-49-56     dinámico
  192.168.100.53        cc-ba-bd-74-5f-28     dinámico
  192.168.100.255       ff-ff-ff-ff-ff-ff     estático
  224.0.0.22            01-00-5e-00-00-16     estático

Interfaz: 172.25.80.1 --- 0x2a
  Dirección de Internet          Dirección física      Tipo
  172.25.85.12          00-15-5d-01-02-03     dinámico
`

const arpEn = `
Interface: 192.168.1.10 --- 0x5
  Internet Address      Physical Address      Type
  192.168.1.40          cc-ba-bd-74-57-ce     dynamic
`

describe('find moved cameras, pure rules (080)', () => {
  it('BR-3 reads a MAC in any spelling and nothing from a serial number', () => {
    expect(parseMac('cc:ba:bd:74:49:56')).toBe('cc:ba:bd:74:49:56')
    expect(parseMac('CC-BA-BD-74-49-56')).toBe('cc:ba:bd:74:49:56')
    expect(parseMac('ccba.bd74.4956')).toBe('cc:ba:bd:74:49:56')
    expect(parseMac('CCBABD745F28')).toBe('cc:ba:bd:74:5f:28')
    expect(parseMac('SN-2231X0091')).toBeNull()
    expect(parseMac('')).toBeNull()
  })

  it('BR-3 takes the MAC of each ONVIF entry from its unique id, and only ONVIF', () => {
    expect(entryMacs(entries)).toEqual({ 'e-hab': 'cc:ba:bd:74:49:56', 'e-afu': 'cc:ba:bd:74:5f:28' })
    expect(entryMacs('not json')).toEqual({})
  })

  it('BR-8 reads the ARP table by pattern, in Spanish and English, without broadcast or multicast rows', () => {
    expect(parseArp(arpEs)).toEqual([
      { ip: '192.168.100.1', mac: 'a0:b1:c2:d3:e4:f5' },
      { ip: '192.168.100.61', mac: 'cc:ba:bd:74:49:56' },
      { ip: '192.168.100.53', mac: 'cc:ba:bd:74:5f:28' },
      { ip: '172.25.85.12', mac: '00:15:5d:01:02:03' }
    ])
    expect(parseArp(arpEn)).toEqual([{ ip: '192.168.1.40', mac: 'cc:ba:bd:74:57:ce' }])
    expect(parseArp('garbage\n\n1.2.3 zz-zz')).toEqual([])
  })

  it('BR-9 searches the /24 of the real adapter, never a virtual or a Tailscale one', () => {
    const v4 = (address: string) => [{ address, netmask: '255.255.255.0', family: 'IPv4', internal: false }]
    expect(
      subnet24({
        'vEthernet (WSL)': v4('172.25.80.1'),
        Tailscale: v4('100.101.2.3'),
        lo: [{ address: '127.0.0.1', netmask: '255.0.0.0', family: 'IPv4', internal: true }],
        Ethernet: [{ address: 'fe80::1', netmask: 'ffff::', family: 'IPv6', internal: false }, ...v4('192.168.100.25')]
      })
    ).toEqual({ prefix: '192.168.100', self: '192.168.100.25' })
    expect(subnet24({ 'vEthernet (WSL)': v4('172.25.80.1'), Tailscale: v4('100.101.2.3') })).toBeNull()
    expect(subnet24({ Wifi: v4('8.8.8.8') })).toBeNull()
  })

  const cameras = [
    { deviceId: 'd-hab', name: 'Camara Habitacion Facu', entryId: 'e-hab', host: '192.168.100.52', mac: 'cc:ba:bd:74:49:56' },
    { deviceId: 'd-afu', name: 'camara afu', entryId: 'e-afu', host: '192.168.100.53', mac: 'cc:ba:bd:74:5f:28' },
    { deviceId: 'd-patio', name: 'Tapo C113 Patio', entryId: 'e-patio', host: '192.168.100.54', mac: 'cc:ba:bd:74:57:ce' },
    { deviceId: 'd-new', name: 'Sin huella', entryId: 'e-new', host: '192.168.100.55', mac: null }
  ]

  it('AC-1.2 AC-1.3 BR-2 tells same, moved, not found and no MAC, matching by MAC only', () => {
    expect(matchCameras(cameras, parseArp(arpEs), '192.168.100')).toEqual([
      { deviceId: 'd-hab', name: 'Camara Habitacion Facu', entryId: 'e-hab', state: { kind: 'moved', from: '192.168.100.52', address: '192.168.100.61' } },
      { deviceId: 'd-afu', name: 'camara afu', entryId: 'e-afu', state: { kind: 'same', address: '192.168.100.53' } },
      { deviceId: 'd-patio', name: 'Tapo C113 Patio', entryId: 'e-patio', state: { kind: 'notFound' } },
      { deviceId: 'd-new', name: 'Sin huella', entryId: 'e-new', state: { kind: 'noMac' } }
    ])
  })

  it('AC-1.5 BR-9 ignores rows outside the searched network and refuses an address outside the private ranges', () => {
    const arp = [
      { ip: '172.25.85.12', mac: 'cc:ba:bd:74:49:56' },
      { ip: '192.168.100.70', mac: 'cc:ba:bd:74:5f:28' }
    ]
    const found = matchCameras(cameras.slice(0, 2), arp, '192.168.100')
    expect(found[0].state).toEqual({ kind: 'notFound' })
    expect(found[1].state).toEqual({ kind: 'moved', from: '192.168.100.53', address: '192.168.100.70' })
    const odd = matchCameras([cameras[0]], [{ ip: '11.0.0.5', mac: 'cc:ba:bd:74:49:56' }], '11.0.0')
    expect(odd[0].state).toEqual({ kind: 'refused', address: '11.0.0.5' })
  })
})

describe('find moved cameras, where the action shows (080)', () => {
  const cam = (integration: string, available = true) => ({ integration, available })
  it('AC-1.1 the button shows only with the managed house and at least one ONVIF device', () => {
    expect(canFindCameras('managed', [cam('tplink'), cam('onvif')])).toBe(true)
    expect(canFindCameras('external', [cam('onvif')])).toBe(false)
    expect(canFindCameras('managed', [cam('tplink')])).toBe(false)
    expect(canFindCameras(undefined, [cam('onvif')])).toBe(false)
  })

  it('AC-1.11 the monitor shortcut shows only while a camera has no picture', () => {
    expect(needsFindShortcut([cam('onvif'), cam('onvif', false)])).toBe(true)
    expect(needsFindShortcut([cam('onvif'), cam('onvif')])).toBe(false)
    expect(needsFindShortcut([])).toBe(false)
  })
})
