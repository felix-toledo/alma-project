import type { LinkTarget, StepId } from '../../../shared/onboarding/screens'
import type { OnboardingSettings } from '../../../shared/onboarding/settings'
import type { OnboardingProvider } from '../../../shared/onboarding/providers'
import type { PurposeTile } from '../../../shared/onboarding/profile'
import type { PublicSettings, VoiceStatus } from '../../../shared/types'

/** What the person typed that is not saved yet; never a secret (those live in their own field until saved). */
export interface Draft {
  name: string
  purposes: PurposeTile[]
  purposeText: string
  provider: OnboardingProvider
  mailAddress: string
}

/** Run when the person presses Next: false keeps them here, a patch is saved with the move. */
export type Commit = () => Promise<Partial<OnboardingSettings> | false>

export interface ScreenProps {
  settings: PublicSettings
  voice: VoiceStatus
  draft: Draft
  setDraft(patch: Partial<Draft>): void
  register(commit: Commit | null): void
  update(patch: Partial<PublicSettings>): Promise<void>
  /** A new settings object came back from a channel other than `update` (a key, a mail account). */
  onSettings(settings: PublicSettings): void
  advance(): void
  skipStep(step: StepId): void
  openLink(link: LinkTarget): void
}
