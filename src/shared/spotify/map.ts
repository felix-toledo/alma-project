import { fold } from '../music/fold'
import type { SpotifyDevice, SpotifyHit, SpotifyType } from './types'

const MAX_HITS = 5
const MAX_FIELD = 200
const cut = (text: string): string => text.slice(0, MAX_FIELD)
const obj = (value: unknown): Record<string, unknown> => (typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {})
const text = (value: unknown): string | undefined => (typeof value === 'string' && value ? cut(value) : undefined)

/** AC-3.1: at most 5 hits of the asked type. Every text is Spotify's, so it is cut and treated as data (BR-5). */
export function mapSearch(type: SpotifyType, json: unknown): SpotifyHit[] {
  const items = obj(obj(json)[`${type}s`]).items
  const hits: SpotifyHit[] = []
  for (const raw of Array.isArray(items) ? items : []) {
    const item = obj(raw)
    const name = text(item.name)
    const uri = text(item.uri)
    if (!name || !uri) continue
    const artists = (Array.isArray(item.artists) ? item.artists : []).flatMap((a) => text(obj(a).name) ?? [])
    hits.push({ name, artists, uri })
    if (hits.length === MAX_HITS) break
  }
  return hits
}

/** A device with no id cannot be a target, so it is left out. */
export function mapDevices(json: unknown): SpotifyDevice[] {
  const list = obj(json).devices
  const devices: SpotifyDevice[] = []
  for (const raw of Array.isArray(list) ? list : []) {
    const d = obj(raw)
    const id = text(d.id)
    const name = text(d.name)
    if (!id || !name) continue
    devices.push({ id, name, type: text(d.type) ?? 'Unknown', active: d.is_active === true, ...(typeof d.volume_percent === 'number' ? { volume: d.volume_percent } : {}) })
  }
  return devices
}

/** AC-3.4: the device the person named. A whole-name match wins; otherwise a part of the name; several or none are told apart. */
export function resolveDevice(devices: SpotifyDevice[], name: string): { kind: 'one'; device: SpotifyDevice } | { kind: 'several'; devices: SpotifyDevice[] } | { kind: 'none' } {
  const wanted = fold(name)
  if (!wanted) return { kind: 'none' }
  const exact = devices.filter((d) => fold(d.name) === wanted)
  const found = exact.length ? exact : devices.filter((d) => fold(d.name).includes(wanted))
  if (found.length === 0) return { kind: 'none' }
  return found.length === 1 ? { kind: 'one', device: found[0] } : { kind: 'several', devices: found }
}

/** The name and artists of one track, album, artist or playlist (the single-item answers); nothing else is read. */
export function mapItem(json: unknown): { name?: string; artists: string[] } {
  const item = obj(json)
  return { name: text(item.name), artists: (Array.isArray(item.artists) ? item.artists : []).flatMap((a) => text(obj(a).name) ?? []) }
}
