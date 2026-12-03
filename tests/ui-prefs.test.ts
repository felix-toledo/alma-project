import { describe, expect, it } from 'vitest'
import { patchFromPrefs, prefsFromPatch, readTheme } from '../src/shared/ui-prefs'

describe('interface preferences in the window (spec 041 AC-5.4)', () => {
  it('AC-5.4 a patch maps to what the tab keeps in umbra.prefs', () => {
    expect(prefsFromPatch({ sounds: false, music: true, volume: 35, motion: false })).toEqual({ muted: true, music: true, volume: 0.35, motion: false })
    expect(prefsFromPatch({ sounds: true })).toEqual({ muted: false })
    expect(prefsFromPatch({})).toEqual({})
  })

  it('AC-5.4 the previous values answer in the same shape, volume in steps of 5, only for the keys that were asked', () => {
    const prefs = { muted: false, volume: 0.73, music: true, motion: false, theme: 'dark' as const, browserPanel: 0.45 }
    expect(patchFromPrefs(prefs, { sounds: true, volume: 5, motion: true })).toEqual({ sounds: true, volume: 75, motion: false })
    expect(patchFromPrefs(prefs, { music: false })).toEqual({ music: true })
  })

  it('AC-5.9 the theme is a field of the preferences with dark as the default', () => {
    expect(readTheme(undefined)).toBe('dark')
    expect(readTheme('blue')).toBe('dark')
    expect(readTheme(null)).toBe('dark')
    expect(readTheme('light')).toBe('light')
    expect(readTheme('dark')).toBe('dark')
    expect(prefsFromPatch({ theme: 'light' })).toEqual({ theme: 'light' })
    const prefs = { muted: false, volume: 0.5, music: true, motion: false, theme: 'light' as const, browserPanel: 0.45 }
    expect(patchFromPrefs(prefs, { theme: 'dark' })).toEqual({ theme: 'light' })
    expect(patchFromPrefs({ ...prefs, theme: 'blue' as never }, { theme: 'dark' })).toEqual({ theme: 'dark' })
    expect(patchFromPrefs(prefs, { music: true })).toEqual({ music: true })
    expect(patchFromPrefs(prefs, { volume: 5 })).toEqual({ volume: 50 })
  })
})
