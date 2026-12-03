// Onboarding progress in settings.json (spec 042 plan §3.1): only screen ids, step ids, non-secret answers and the lines last written.
import { isPurposeTile, NAME_MAX, type OnboardingProfile, PURPOSE_TEXT_MAX } from './profile'
import { isScreenId, isStepId, type ScreenId, type StepId } from './screens'

export type OnboardingStatus = 'pending' | 'done'

export interface OnboardingSettings {
  /** A new install is pending; an existing file with no section is done (AC-1.2). */
  status: OnboardingStatus
  /** Where to resume (AC-1.3). */
  screen: ScreenId
  skipped: StepId[]
  profile: OnboardingProfile
  /** The exact memory lines last written, '' when none (AC-2.9). */
  written: { name: string; purpose: string }
}

/** A memory line is a prefix plus a name or a purpose: well under this. */
const LINE_MAX = 1000

export function defaultOnboardingSettings(): OnboardingSettings {
  return { status: 'pending', screen: 'welcome', skipped: [], profile: { name: '', purposes: [], purposeText: '' }, written: { name: '', purpose: '' } }
}

const isObject = (value: unknown): boolean => typeof value === 'object' && value !== null && !Array.isArray(value)
const field = (value: unknown, key: string): unknown => (isObject(value) ? (value as Record<string, unknown>)[key] : undefined)
const text = (value: unknown, max: number): string | undefined => (typeof value === 'string' && Array.from(value).length <= max ? value : undefined)

function merge(fallback: OnboardingSettings, input: unknown): OnboardingSettings {
  const status = field(input, 'status')
  const screen = field(input, 'screen')
  const skipped = field(input, 'skipped')
  const profile = field(input, 'profile')
  const written = field(input, 'written')
  const purposes = field(profile, 'purposes')
  return {
    status: status === 'pending' || status === 'done' ? status : fallback.status,
    screen: isScreenId(screen) ? screen : fallback.screen,
    skipped: Array.isArray(skipped) ? [...new Set(skipped.filter(isStepId))] : fallback.skipped,
    profile: {
      name: (text(field(profile, 'name'), NAME_MAX) ?? fallback.profile.name).trim(),
      purposes: Array.isArray(purposes) ? [...new Set(purposes.filter(isPurposeTile))] : fallback.profile.purposes,
      purposeText: text(field(profile, 'purposeText'), PURPOSE_TEXT_MAX) ?? fallback.profile.purposeText
    },
    written: {
      name: text(field(written, 'name'), LINE_MAX) ?? fallback.written.name,
      purpose: text(field(written, 'purpose'), LINE_MAX) ?? fallback.written.purpose
    }
  }
}

/** From disk: absent means a fresh install (pending) or an update (done); a corrupt value restarts at the first screen, never throws (AC-5.1). */
export function sanitizeOnboardingSettings(stored: unknown, firstRun: boolean): OnboardingSettings {
  if (stored === undefined) return { ...defaultOnboardingSettings(), status: firstRun ? 'pending' : 'done' }
  return isObject(stored) ? merge(defaultOnboardingSettings(), stored) : defaultOnboardingSettings()
}

/** A change from the window: an invalid field keeps its previous value and nothing else gets in (AC-5.4). */
export function acceptOnboardingPatch(previous: OnboardingSettings, patch: unknown): OnboardingSettings {
  return merge(previous, patch)
}
