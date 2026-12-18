// Opening a note in a vault that is not the active one yet (spec 067 AC-4.7): switching vaults resets the open tabs, so
// the note may only open once the asked vault is the active one. Windows paths: case and slashes ignored.
export interface PendingNote {
  vault: string
  note: string
}

const normal = (path: string): string => path.replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase()

/** The note to open now, or null while the asked vault is not the active one yet. */
export function pendingNoteFor(pending: PendingNote | null, activeVault: string): string | null {
  return pending && normal(pending.vault) === normal(activeVault) ? pending.note : null
}
