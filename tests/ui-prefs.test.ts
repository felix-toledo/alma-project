import { describe, expect, it } from 'vitest'
import { patchFromPrefs, prefsFromPatch } from '../src/shared/ui-prefs'

describe('interface preferences in the window (spec 041 AC-5.4)', () => {
  it('AC-5.4 a patch maps to what the tab keeps in umbra.prefs', () => {
    expect(prefsFromPatch({ sounds: false, music: true, volume: 35, motion: false })).toEqual({ muted: true, music: true, volume: 0.35, motion: false })
    expect(prefsFromPatch({ sounds: true })).toEqual({ muted: false })
    expect(prefsFromPatch({})).toEqual({})
  })

  it('AC-5.4 the previous values answer in the same shape, volume in steps of 5, only for the keys that were asked', () => {
    const prefs = { muted: false, volume: 0.73, music: true, motion: false }
    expect(patchFromPrefs(prefs, { sounds: true, volume: 5, motion: true })).toEqual({ sounds: true, volume: 75, motion: false })
    expect(patchFromPrefs(prefs, { music: false })).toEqual({ music: true })
  })
})
