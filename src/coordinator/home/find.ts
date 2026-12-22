// Finding the ONVIF cameras that moved after the router handed out new addresses (spec 080). The search runs on the Windows
// side: the managed Home Assistant sits behind WSL2's NAT and cannot see the local network (080 BR-1).
import { createSocket } from 'node:dgram'
import { execFile } from 'node:child_process'
import { networkInterfaces } from 'node:os'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { entryMacs, type FoundCamera, matchCameras, type NetIface, parseArp, parseMac, subnet24 } from '../../shared/camera-find'
import type { HomeEntry } from '../../shared/home'
import { entryHost } from '../../shared/home-address'
import { HaError } from './ha'

export interface FindDeps {
  interfaces(): Record<string, NetIface[] | undefined>
  /** Makes Windows resolve one address by ARP; the reply does not matter. */
  poke(ip: string): void
  readArp(): Promise<string>
  readEntries(): Promise<string>
  /** Every ONVIF device of the house, with the entry it belongs to. */
  cameras(): Promise<{ deviceId: string; name: string; entryId: string }[]>
  entries(): Promise<HomeEntry[]>
  /** MACs learned for cameras whose entry keeps a serial number instead (080 BR-10). */
  learned: { get(deviceId: string): string | undefined; set(deviceId: string, mac: string): void }
  wait(ms: number): Promise<void>
  /** Rejects after `ms`; the search races it. */
  limit(ms: number): Promise<never>
}

/** The whole search ends within this time (080 AC-1.2). */
export const FIND_LIMIT_MS = 20_000
/** Time Windows gets to fill its ARP table after the pokes. */
const SETTLE_MS = 2500

async function search(deps: FindDeps): Promise<FoundCamera[]> {
  const net = subnet24(deps.interfaces())
  if (!net) throw new HaError('tool.home.find.noNetwork')
  const json = await deps.readEntries()
  const macs = entryMacs(json)
  const [cameras, entries] = await Promise.all([deps.cameras(), deps.entries()])
  for (let i = 1; i <= 254; i++) {
    const ip = `${net.prefix}.${i}`
    if (ip !== net.self) deps.poke(ip)
  }
  await deps.wait(SETTLE_MS)
  const arp = parseArp(await deps.readArp())
  const rows = cameras.map((c) => {
    const host = entryHost(json, c.entryId)
    let mac = macs[c.entryId] ?? deps.learned.get(c.deviceId) ?? null
    // Learned only while Home Assistant reaches the camera at its stored address: after a move that address may be another device.
    const loaded = entries.find((e) => e.entryId === c.entryId)?.state === 'loaded'
    if (!mac && host && loaded) {
      const seen = arp.find((r) => r.ip === host)?.mac
      if (seen) {
        deps.learned.set(c.deviceId, seen)
        mac = seen
      }
    }
    return { ...c, host, mac }
  })
  return matchCameras(rows, arp, net.prefix)
}

/** Where every ONVIF camera is now (080). It writes nothing to Home Assistant (AC-1.10). */
export async function findCameras(deps: FindDeps): Promise<FoundCamera[]> {
  const late = Symbol('late')
  const limit = deps.limit(FIND_LIMIT_MS).then(
    () => late,
    () => late
  )
  const result = await Promise.race([search(deps), limit])
  if (typeof result === 'symbol') throw new HaError('tool.home.find.timeout')
  return result
}

/** The learned MACs, kept as a small local JSON file of device id → MAC (080 BR-10). Never logged. */
export function learnedStore(file: string): FindDeps['learned'] {
  const read = (): Record<string, string> => {
    try {
      return existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as Record<string, string>) : {}
    } catch {
      return {}
    }
  }
  return {
    get: (id) => {
      const mac = read()[id]
      return typeof mac === 'string' ? (parseMac(mac) ?? undefined) : undefined
    },
    set: (id, mac) => {
      mkdirSync(dirname(file), { recursive: true })
      writeFileSync(file, JSON.stringify({ ...read(), [id]: mac }, null, 2))
    }
  }
}

/** The real network side of the search, on Windows. */
let socket: ReturnType<typeof createSocket> | null = null

function pokeSocket(): ReturnType<typeof createSocket> {
  if (!socket) {
    socket = createSocket('udp4')
    socket.on('error', () => undefined)
    socket.unref()
  }
  return socket
}

export function windowsNetwork(): Pick<FindDeps, 'interfaces' | 'poke' | 'readArp' | 'limit'> {
  return {
    interfaces: () => networkInterfaces() as Record<string, NetIface[] | undefined>,
    // Port 9 (discard): nothing needs to answer, sending is enough for Windows to ask who has that address.
    poke: (ip) => pokeSocket().send(Buffer.alloc(1), 9, ip, () => undefined),
    readArp: () =>
      new Promise((resolve, reject) => {
        execFile('arp', ['-a'], { windowsHide: true, timeout: 10_000 }, (error, stdout) => (error ? reject(new HaError('tool.home.find.cannotRead')) : resolve(String(stdout))))
      }),
    limit: (ms) =>
      new Promise((_, reject) => {
        setTimeout(() => reject(new HaError('tool.home.find.timeout')), ms).unref()
      })
  }
}
