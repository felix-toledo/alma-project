/** Why an address is refused before Home Assistant is touched (072 BR-10). */
export type AddressRefusal = 'empty' | 'format' | 'range' | 'same'

const OCTET = /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)$/

/** A literal private IPv4 address only: 10/8, 172.16/12 or 192.168/16, and not the current one (072 BR-10). */
export function checkDeviceAddress(input: string, current: string | null): { ok: true; address: string } | { ok: false; reason: AddressRefusal } {
  const address = input.trim()
  if (!address) return { ok: false, reason: 'empty' }
  const parts = address.split('.')
  if (parts.length !== 4 || !parts.every((p) => OCTET.test(p))) return { ok: false, reason: 'format' }
  const [a, b] = parts.map(Number)
  const isPrivate = a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)
  if (!isPrivate) return { ok: false, reason: 'range' }
  if (current && address === current) return { ok: false, reason: 'same' }
  return { ok: true, address }
}

interface StoredEntry {
  entry_id: string
  domain: string
  data?: Record<string, unknown>
}

function onvifEntry(json: string, entryId: string): { root: { data: { entries: StoredEntry[] } }; entry: StoredEntry } | null {
  try {
    const root = JSON.parse(json) as { data: { entries: StoredEntry[] } }
    const entry = root.data?.entries?.find((e) => e.entry_id === entryId)
    return entry && entry.domain === 'onvif' ? { root, entry } : null
  } catch {
    return null
  }
}

/** The address stored in an ONVIF entry of Home Assistant's `core.config_entries`, or null (072 BR-9). */
export function entryHost(json: string, entryId: string): string | null {
  const host = onvifEntry(json, entryId)?.entry.data?.host
  return typeof host === 'string' ? host : null
}

/** The same file with only `data.host` of that ONVIF entry changed (072 BR-7). Throws when the entry is missing or not ONVIF. */
export function withEntryHost(json: string, entryId: string, host: string): string {
  const found = onvifEntry(json, entryId)
  if (!found) throw new Error(`no ONVIF entry ${entryId}`)
  found.entry.data = { ...found.entry.data, host }
  return JSON.stringify(found.root, null, 2)
}
