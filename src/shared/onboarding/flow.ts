// Which screen comes next, what a skip or a reopening does, the summary and the first-chat notice (spec 042).
import { ALL_SCREEN_IDS, type LinkTarget, SCREENS, type ScreenId, type ScreenSpec, STEPS, type StepId } from './screens'
import type { OnboardingSettings } from './settings'

const FIRST = ALL_SCREEN_IDS[0]

/** The screen to show for a stored id: one that is not listed moves on to the next that is. */
export function resumeScreen(s: OnboardingSettings, screens: readonly ScreenSpec[] = SCREENS): ScreenId {
  const at = ALL_SCREEN_IDS.indexOf(s.screen)
  if (at < 0) return FIRST
  const listed = new Set(screens.map((x) => x.id))
  return ALL_SCREEN_IDS.slice(at).find((id) => listed.has(id)) ?? FIRST
}

export function nextScreen(from: ScreenId, screens: readonly ScreenSpec[] = SCREENS): ScreenId | 'end' {
  const listed = new Set(screens.map((x) => x.id))
  return ALL_SCREEN_IDS.slice(ALL_SCREEN_IDS.indexOf(from) + 1).find((id) => listed.has(id)) ?? 'end'
}

export function previousScreen(from: ScreenId, screens: readonly ScreenSpec[] = SCREENS): ScreenId | null {
  const listed = new Set(screens.map((x) => x.id))
  return ALL_SCREEN_IDS.slice(0, ALL_SCREEN_IDS.indexOf(from)).reverse().find((id) => listed.has(id)) ?? null
}

export const finish = (s: OnboardingSettings): OnboardingSettings => ({ ...s, status: 'done', screen: FIRST })
/** Ends it and writes nothing else (AC-1.4). */
export const skipAll = (s: OnboardingSettings): OnboardingSettings => ({ ...s, status: 'done' })
/** The first screen again with the current answers kept (AC-1.5). */
export const reopen = (s: OnboardingSettings): OnboardingSettings => ({ ...s, status: 'pending', screen: FIRST, skipped: [] })

/** Records the step as skipped and moves to the first screen of the next one; skipping the last step finishes. */
export function skipStep(s: OnboardingSettings, step: StepId, screens: readonly ScreenSpec[] = SCREENS): OnboardingSettings {
  const last = [...screens].reverse().find((x) => x.step === step)
  const next = last ? nextScreen(last.id, screens) : 'end'
  if (step === 'summary' || next === 'end') return finish(s)
  return { ...s, skipped: s.skipped.includes(step) ? s.skipped : [...s.skipped, step], screen: next }
}

/** The switches only ever set their own `enabled` (AC-3.1, AC-3.6, BR-9). */
export const initiativesSwitchPatch = (enabled: boolean): { initiatives: { enabled: boolean } } => ({ initiatives: { enabled } })
export const dreamSwitchPatch = (enabled: boolean): { dream: { enabled: boolean } } => ({ dream: { enabled } })

export interface SummaryFacts {
  hasKey: boolean
  vaultActive: boolean
  mailAccounts: number
  telegramOn: boolean
  voiceOn: boolean
  dreamOn: boolean
  initiativesOn: boolean
  memoryNotSaved: boolean
}
export interface SummaryItem {
  step: StepId
  state: 'set' | 'skipped' | 'not-saved'
  tab?: LinkTarget
}

/** What was set and what was left, each left item with where to finish it. */
export function summaryOf(s: OnboardingSettings, facts: SummaryFacts, screens: readonly ScreenSpec[] = SCREENS): SummaryItem[] {
  const given = (has: boolean): SummaryItem['state'] => (!has ? 'skipped' : facts.memoryNotSaved ? 'not-saved' : 'set')
  const states: Partial<Record<StepId, SummaryItem['state']>> = {
    name: given(!!s.profile.name),
    purpose: given(s.profile.purposes.length > 0 || !!s.profile.purposeText),
    provider: facts.hasKey ? 'set' : 'skipped',
    vault: facts.vaultActive ? 'set' : 'skipped',
    mail: facts.mailAccounts > 0 ? 'set' : 'skipped',
    telegram: facts.telegramOn ? 'set' : 'skipped',
    voice: facts.voiceOn ? 'set' : 'skipped',
    dream: facts.dreamOn ? 'set' : 'skipped',
    initiatives: facts.initiativesOn ? 'set' : 'skipped'
  }
  return STEPS.filter((step) => states[step] && screens.some((x) => x.step === step)).map((step) => {
    const state = states[step]!
    const tab = screens.find((x) => x.step === step)?.tab
    return state !== 'set' && tab ? { step, state, tab } : { step, state }
  })
}

export type FirstChatNotice = 'greeting' | 'no-key' | 'none'
export function firstChatNotice(input: { name: string; defaultAgentProviderHasKey: boolean }): FirstChatNotice {
  if (!input.defaultAgentProviderHasKey) return 'no-key'
  return input.name ? 'greeting' : 'none'
}
