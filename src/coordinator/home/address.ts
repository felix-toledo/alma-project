// Changing a camera's network address (spec 072). ONVIF has no reconfigure step in Home Assistant 2026.10.1, so the owner
// chose to edit the address stored in the entry, with Home Assistant stopped (072 BR-7, plan §10).
import type { HomeEntry } from '../../shared/home'
import { checkDeviceAddress, entryHost, withEntryHost } from '../../shared/home-address'
import { HaError } from './ha'

export interface AddressDeps {
  deviceOf(id: string): { deviceId: string; name: string; entryIds: string[] } | null
  entries(): Promise<HomeEntry[]>
  readEntries(): Promise<string>
  rewriteEntries(edit: (json: string) => string): Promise<void>
  hasDevice(deviceId: string): boolean
  /** The hub has read states and registries again after the restart. */
  ready(): boolean
  wait(ms: number): Promise<void>
  now(): number
}

/** How long Home Assistant gets to bring the camera up at its new address before the old one is written back (072 AC-1.6). */
export const ADDRESS_TIMEOUT_MS = 90_000
const POLL_MS = 3000

async function target(deps: AddressDeps, id: string): Promise<{ deviceId: string; name: string; entryId: string }> {
  const device = deps.deviceOf(id)
  if (!device) throw new HaError('tool.ha.noDevice')
  const onvif = (await deps.entries()).find((e) => e.domain === 'onvif' && device.entryIds.includes(e.entryId))
  if (!onvif) throw new HaError('tool.home.address.onlyOnvif')
  return { deviceId: device.deviceId, name: device.name, entryId: onvif.entryId }
}

/** Whether the device's address can be changed, and the address stored now (072 AC-1.1, AC-1.3). */
export async function addressInfo(deps: AddressDeps, id: string): Promise<{ available: boolean; current: string | null }> {
  try {
    const { entryId } = await target(deps, id)
    const current = await deps
      .readEntries()
      .then((json) => entryHost(json, entryId))
      .catch(() => null)
    return { available: true, current }
  } catch {
    return { available: false, current: null }
  }
}

async function entryLoaded(deps: AddressDeps, entryId: string): Promise<boolean> {
  const started = deps.now()
  while (deps.now() - started < ADDRESS_TIMEOUT_MS) {
    // While Home Assistant starts again the hub is still reconnecting: a failed read only means "not yet".
    const state = await deps
      .entries()
      .then((list) => list.find((e) => e.entryId === entryId)?.state)
      .catch(() => undefined)
    if (state === 'loaded' && deps.ready()) return true
    await deps.wait(POLL_MS)
  }
  return false
}

/** Changes only the address of an ONVIF device; the old one comes back when the camera does not answer (072 BR-6, BR-7). */
export async function changeAddress(deps: AddressDeps, id: string, input: string): Promise<{ name: string; old: string | null; address: string }> {
  const { deviceId, name, entryId } = await target(deps, id)
  const old = entryHost(await deps.readEntries(), entryId)
  const checked = checkDeviceAddress(input, old)
  if (!checked.ok) throw new HaError(`tool.home.address.refused.${checked.reason}`)
  const { address } = checked
  await deps.rewriteEntries((json) => withEntryHost(json, entryId, address))
  if (!(await entryLoaded(deps, entryId))) {
    if (old) await deps.rewriteEntries((json) => withEntryHost(json, entryId, old))
    throw new HaError('tool.home.address.unreachable', { address })
  }
  if (!deps.hasDevice(deviceId)) throw new HaError('tool.home.address.idChanged', { name })
  return { name, old, address }
}

/** Moves several ONVIF cameras with one stop and start of the house; the ones that do not answer get their old address back (080 BR-7, AC-1.6). */
export async function changeAddresses(
  deps: AddressDeps,
  list: { deviceId: string; address: string }[]
): Promise<{ moved: { name: string; old: string | null; address: string }[]; back: { name: string; address: string }[] }> {
  if (!list.length) throw new HaError('tool.home.find.nothing')
  const json = await deps.readEntries()
  const plan: { deviceId: string; name: string; entryId: string; old: string | null; address: string }[] = []
  for (const item of list) {
    const { deviceId, name, entryId } = await target(deps, item.deviceId)
    const old = entryHost(json, entryId)
    const checked = checkDeviceAddress(item.address, old)
    if (!checked.ok) throw new HaError(`tool.home.address.refused.${checked.reason}`)
    plan.push({ deviceId, name, entryId, old, address: checked.address })
  }
  await deps.rewriteEntries((text) => plan.reduce((acc, p) => withEntryHost(acc, p.entryId, p.address), text))
  const loaded = await entriesLoaded(
    deps,
    plan.map((p) => p.entryId)
  )
  const failed = plan.filter((p) => !loaded.has(p.entryId))
  const restore = failed.filter((p) => p.old)
  if (restore.length) await deps.rewriteEntries((text) => restore.reduce((acc, p) => withEntryHost(acc, p.entryId, p.old as string), text))
  const moved = plan.filter((p) => loaded.has(p.entryId))
  const lost = moved.find((p) => !deps.hasDevice(p.deviceId))
  if (lost) throw new HaError('tool.home.address.idChanged', { name: lost.name })
  return {
    moved: moved.map(({ name, old, address }) => ({ name, old, address })),
    back: failed.map(({ name, address }) => ({ name, address }))
  }
}

async function entriesLoaded(deps: AddressDeps, entryIds: string[]): Promise<Set<string>> {
  const started = deps.now()
  let loaded = new Set<string>()
  while (deps.now() - started < ADDRESS_TIMEOUT_MS) {
    const list = await deps.entries().catch(() => [])
    loaded = new Set(list.filter((e) => entryIds.includes(e.entryId) && e.state === 'loaded').map((e) => e.entryId))
    if (loaded.size === entryIds.length && deps.ready()) return loaded
    await deps.wait(POLL_MS)
  }
  return deps.ready() ? loaded : new Set()
}
