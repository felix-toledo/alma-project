// Writes the person's name and purpose as memory lines (spec 042 AC-2.8, AC-2.9). A thin shell: the decision is `planProfileWrite`.
import type { AuditEvent } from '../shared/audit'
import type { Language } from '../shared/i18n/language'
import { planProfileWrite, profileLines } from '../shared/onboarding/profile'
import type { OnboardingSettings } from '../shared/onboarding/settings'

export interface ProfileMemory {
  remember(text: string): Promise<string>
  forget(text: string): Promise<string>
}

export interface ProfileDeps {
  onboarding: () => OnboardingSettings
  language: () => Language
  /** The active vault's memory; null while there is no vault. */
  knowledge: () => ProfileMemory | null
  /** Saves only the lines written: the rest of the progress may have moved on in the window meanwhile. */
  patch: (written: OnboardingSettings['written']) => void
  audit: (event: AuditEvent) => void
}

export interface ProfileResult {
  written: { name: string; purpose: string }
  failed: Array<'name' | 'purpose'>
}

/** Brings Recuerdos.md in line with the saved answers. With no vault it does nothing and the answers wait in the settings. */
export async function applyProfile(deps: ProfileDeps): Promise<ProfileResult> {
  const state = deps.onboarding()
  const memory = deps.knowledge()
  if (!memory) return { written: state.written, failed: [] }
  const desired = profileLines(state.profile, deps.language())
  const written = { ...state.written }
  const failed: ProfileResult['failed'] = []
  let added = 0
  let forgotten = 0
  for (const key of ['name', 'purpose'] as const) {
    const plan = planProfileWrite({ name: '', purpose: '', [key]: desired[key] }, { name: '', purpose: '', [key]: written[key] })
    for (const line of plan.forget) {
      // A line the person edited or deleted, or the dream replaced, is no longer there: nothing else is touched (009 AC-6.6).
      await memory.forget(line).then(() => forgotten++, () => undefined)
      written[key] = ''
    }
    for (const line of plan.add) {
      try {
        await memory.remember(line)
        written[key] = line
        added++
      } catch {
        // A full file does not stop the onboarding; the summary lists it as not saved.
        failed.push(key)
      }
    }
  }
  if (written.name !== state.written.name || written.purpose !== state.written.purpose) deps.patch(written)
  if (added || forgotten || failed.length) deps.audit({ action: 'onboarding.profile', actor: 'system', outcome: 'ok', detail: { added, forgotten, failed: failed.length } })
  return { written, failed }
}
