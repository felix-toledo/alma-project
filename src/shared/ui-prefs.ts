import { clampFraction } from './browser/dock'
import type { UiPrefsPatch } from './settings-registry'

/** The preferences as the window keeps them (`umbra.prefs`): the tab shows «Sonidos» as the opposite of `muted` and the volume from 0 to 1. */
export interface WindowPrefs {
  muted: boolean
  volume: number
  music: boolean
  motion: boolean
  theme: 'dark' | 'light'
  /** The browser panel's width as a fraction of the window (spec 055 AC-2.2). A layout number: the chat cannot set it. */
  browserPanel: number
}

/** Anything stored that is not `light` reads as the app's default (spec 041 AC-5.9). */
export const readTheme = (value: unknown): WindowPrefs['theme'] => (value === 'light' ? 'light' : 'dark')

/** A missing, non-numeric or out-of-range stored value reads as the default (spec 055 AC-2.2). */
export const readBrowserPanel = (stored: unknown): number => clampFraction(typeof stored === 'object' && stored !== null ? (stored as { browserPanel?: unknown }).browserPanel : undefined)

/** What a change from the chat sets in the window's own shape. */
export function prefsFromPatch(patch: UiPrefsPatch): Partial<WindowPrefs> {
  return {
    ...(patch.sounds === undefined ? {} : { muted: !patch.sounds }),
    ...(patch.music === undefined ? {} : { music: patch.music }),
    ...(patch.volume === undefined ? {} : { volume: patch.volume / 100 }),
    ...(patch.motion === undefined ? {} : { motion: patch.motion }),
    ...(patch.theme === undefined ? {} : { theme: patch.theme })
  }
}

/** The values the change replaces, so the result can show old to new and an undo can put them back; the volume is rounded to the tab's steps of 5. */
export function patchFromPrefs(prefs: WindowPrefs, keys: UiPrefsPatch): UiPrefsPatch {
  return {
    ...(keys.sounds === undefined ? {} : { sounds: !prefs.muted }),
    ...(keys.music === undefined ? {} : { music: prefs.music }),
    ...(keys.volume === undefined ? {} : { volume: Math.min(100, Math.max(0, Math.round(prefs.volume * 20) * 5)) }),
    ...(keys.motion === undefined ? {} : { motion: prefs.motion }),
    ...(keys.theme === undefined ? {} : { theme: readTheme(prefs.theme) })
  }
}
