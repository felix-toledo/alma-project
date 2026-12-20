import { describe, expect, it } from 'vitest'
import { pendingNoteFor } from '../src/shared/vault-open'

describe('076 AC-4.7 a note asked for in another vault opens once that vault is active', () => {
  it('AC-4.7 waits while the old vault is still the active one', () => {
    expect(pendingNoteFor({ vault: 'C:\\E\\Taller', note: 'Simulaciones/x.md' }, 'C:\\V')).toBeNull()
  })

  it('AC-4.7 opens the note when the asked vault becomes active, with any case or slash', () => {
    expect(pendingNoteFor({ vault: 'C:\\E\\Taller', note: 'Simulaciones/x.md' }, 'c:/e/taller/')).toBe('Simulaciones/x.md')
  })

  it('AC-4.7 nothing pending opens nothing', () => {
    expect(pendingNoteFor(null, 'C:\\V')).toBeNull()
  })
})
