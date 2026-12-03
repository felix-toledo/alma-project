import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

// Sealed login credentials, one slot per `kind:name@origin` (ADR 0024). Knows nothing about what a slot holds (AC-9.6).

export interface CredentialStore {
  get(slot: string): string | undefined
  /** Throws nothing; with no secure storage the value lives in memory only. */
  set(slot: string, value: string): void
  delete(slot: string): void
  deleteWhere(prefix: string): void
  /** False when nothing can be sealed (AC-3.11). */
  readonly persistent: boolean
}

export interface CredentialStoreDeps {
  file: string
  /** `undefined` when encryption is unavailable. */
  seal(text: string): string | undefined
  /** `undefined` when the text cannot be opened. */
  open(cipher: string): string | undefined
}

export function createCredentialStore(deps: CredentialStoreDeps): CredentialStore {
  // What is on disk, still sealed. A slot that cannot be opened stays here untouched so a later write never destroys it.
  const disk = new Map<string, string>()
  // Values set in this session, in clear, in memory only.
  const session = new Map<string, string>()

  try {
    const parsed = JSON.parse(readFileSync(deps.file, 'utf8')) as { slots?: Record<string, unknown> }
    for (const [slot, cipher] of Object.entries(parsed.slots ?? {})) if (typeof cipher === 'string') disk.set(slot, cipher)
  } catch {
    // Missing or corrupt: start empty.
  }

  const flush = (): void => {
    const temp = `${deps.file}.tmp`
    try {
      mkdirSync(dirname(deps.file), { recursive: true })
      writeFileSync(temp, JSON.stringify({ version: 1, slots: Object.fromEntries(disk) }, null, 2), { mode: 0o600 })
      renameSync(temp, deps.file)
    } catch {
      // The old file stays as it was; the value is still good for this session.
    }
  }

  return {
    persistent: deps.seal('probe') !== undefined,
    get(slot) {
      const live = session.get(slot)
      if (live !== undefined) return live
      const cipher = disk.get(slot)
      return cipher === undefined ? undefined : deps.open(cipher)
    },
    set(slot, value) {
      session.set(slot, value)
      const cipher = deps.seal(value)
      if (cipher === undefined) return
      disk.set(slot, cipher)
      flush()
    },
    delete(slot) {
      session.delete(slot)
      if (disk.delete(slot)) flush()
    },
    deleteWhere(prefix) {
      let changed = false
      for (const slot of [...session.keys()]) if (slot.startsWith(prefix)) session.delete(slot)
      for (const slot of [...disk.keys()]) if (slot.startsWith(prefix)) changed = disk.delete(slot) || changed
      if (changed) flush()
    }
  }
}
