// Finding ONVIF cameras that moved to another address after the router handed out new ones (spec 080). Pure rules only:
// the sweep and the ARP read live in coordinator/home/find.ts.
import { checkDeviceAddress } from './home-address'

/** What the search says of one camera (080 AC-1.2). */
export type CameraState =
  | { kind: 'same'; address: string }
  | { kind: 'moved'; from: string | null; address: string }
  | { kind: 'notFound' }
  | { kind: 'noMac' }
  | { kind: 'refused'; address: string }

export interface FoundCamera {
  deviceId: string
  name: string
  entryId: string
  state: CameraState
}

/** A MAC in any usual spelling, as lower-case pairs joined by `:`; null for anything else (a serial number, 080 BR-3). */
export function parseMac(text: string): string | null {
  const hex = text.trim().toLowerCase().replace(/[:.-]/g, '')
  if (!/^[0-9a-f]{12}$/.test(hex)) return null
  return [0, 2, 4, 6, 8, 10].map((i) => hex.slice(i, i + 2)).join(':')
}

/** ONVIF entry id → the MAC Home Assistant keeps as the entry's unique id (080 BR-3). */
export function entryMacs(json: string): Record<string, string> {
  try {
    const entries = (JSON.parse(json) as { data?: { entries?: { entry_id: string; domain: string; unique_id?: unknown }[] } }).data?.entries ?? []
    const out: Record<string, string> = {}
    for (const e of entries) {
      const mac = e.domain === 'onvif' && typeof e.unique_id === 'string' ? parseMac(e.unique_id) : null
      if (mac) out[e.entry_id] = mac
    }
    return out
  } catch {
    return {}
  }
}

const ROW = /^\s*(\d{1,3}(?:\.\d{1,3}){3})\s+([0-9a-f]{2}(?:[-:][0-9a-f]{2}){5})\b/i

/** The rows of `arp -a`, read by pattern only: its words change with the Windows language (080 plan §2). */
export function parseArp(text: string): { ip: string; mac: string }[] {
  const rows: { ip: string; mac: string }[] = []
  for (const line of text.split(/\r?\n/)) {
    const m = ROW.exec(line)
    if (!m) continue
    const mac = parseMac(m[2])
    // Broadcast and multicast rows are never a camera.
    if (!mac || mac === 'ff:ff:ff:ff:ff:ff' || mac.startsWith('01:00:5e')) continue
    rows.push({ ip: m[1], mac })
  }
  return rows
}

export interface NetIface {
  address: string
  netmask: string
  family: string | number
  internal: boolean
}

const VIRTUAL = /vethernet|wsl|tailscale|virtualbox|vmware|hyper-v|loopback/i

/** The /24 of the PC's real network adapter (080 BR-9): IPv4, private, not internal and not a virtual adapter. */
export function subnet24(ifaces: Record<string, NetIface[] | undefined>): { prefix: string; self: string } | null {
  for (const [name, list] of Object.entries(ifaces)) {
    if (VIRTUAL.test(name)) continue
    for (const i of list ?? []) {
      if (i.internal || !(i.family === 'IPv4' || i.family === 4)) continue
      if (!checkDeviceAddress(i.address, null).ok) continue
      return { prefix: i.address.split('.').slice(0, 3).join('.'), self: i.address }
    }
  }
  return null
}

/** Where each camera is now, matched by its MAC only (080 BR-2) inside the searched network (BR-9). */
export function matchCameras(
  cameras: { deviceId: string; name: string; entryId: string; host: string | null; mac: string | null }[],
  arp: { ip: string; mac: string }[],
  prefix: string
): FoundCamera[] {
  const inNet = arp.filter((r) => r.ip.startsWith(`${prefix}.`))
  return cameras.map(({ deviceId, name, entryId, host, mac }) => {
    const base = { deviceId, name, entryId }
    if (!mac) return { ...base, state: { kind: 'noMac' } }
    const ips = inNet.filter((r) => r.mac === mac).map((r) => r.ip)
    if (!ips.length) return { ...base, state: { kind: 'notFound' } }
    if (host && ips.includes(host)) return { ...base, state: { kind: 'same', address: host } }
    const address = ips[0]
    return { ...base, state: checkDeviceAddress(address, host).ok ? { kind: 'moved', from: host, address } : { kind: 'refused', address } }
  })
}

/** The «Buscar cámaras» action is offered only for the house Alma manages and only when it has an ONVIF device (080 AC-1.1). */
export function canFindCameras(mode: string | undefined, things: { integration?: string }[]): boolean {
  return mode === 'managed' && things.some((t) => t.integration === 'onvif')
}

/** The camera monitor offers the search only while a camera has no picture (080 AC-1.11). */
export function needsFindShortcut(tiles: { available: boolean }[]): boolean {
  return tiles.some((t) => !t.available)
}
