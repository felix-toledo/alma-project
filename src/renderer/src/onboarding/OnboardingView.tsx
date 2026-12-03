import { useEffect, useRef, useState } from 'react'
import { finish, nextScreen, previousScreen, resumeScreen, skipAll, skipStep } from '../../../shared/onboarding/flow'
import { ONBOARDING_PROVIDERS, type OnboardingProvider } from '../../../shared/onboarding/providers'
import { type LinkTarget, SCREENS, type ScreenId, STEPS, type StepId } from '../../../shared/onboarding/screens'
import type { OnboardingSettings } from '../../../shared/onboarding/settings'
import type { PublicSettings, VoiceStatus } from '../../../shared/types'
import { useT } from '../i18n/useT'
import { request } from '../lib/coordinator'
import { FocusScope, useBack } from '../umbra/FocusManager'
import { playUISound } from '../umbra/useUISound'
import { LanguageScreen, NameScreen, PurposeScreen, WelcomeScreen } from './core'
import { DreamScreen, InitiativesScreen, MailAddressScreen, MailPasswordScreen, RemoteScreen, TelegramBotScreen, TelegramUserScreen, VaultScreen, VoiceScreen } from './extras'
import './onboarding.css'
import { StepDots } from './parts'
import { ProviderChooseScreen, ProviderIntroScreen, ProviderKeyScreen } from './provider'
import { SummaryScreen } from './summary'
import type { Commit, Draft, ScreenProps } from './types'

interface Props {
  settings: PublicSettings
  voice: VoiceStatus
  onUpdate(patch: Partial<PublicSettings>): Promise<void>
  onSettings(settings: PublicSettings): void
  /** The onboarding ended (finished or skipped), optionally on the way to another view. */
  onExit(to?: LinkTarget): void
  /** A Settings tab opened over the onboarding. */
  onOpenTab(tab: Exclude<LinkTarget, 'vault'>): void
}

const SCREEN_VIEWS: Record<ScreenId, (props: ScreenProps) => React.JSX.Element> = {
  welcome: WelcomeScreen,
  name: NameScreen,
  purpose: PurposeScreen,
  language: LanguageScreen,
  'provider-intro': ProviderIntroScreen,
  'provider-choose': ProviderChooseScreen,
  'provider-key': ProviderKeyScreen,
  vault: VaultScreen,
  'mail-address': MailAddressScreen,
  'mail-password': MailPasswordScreen,
  'telegram-bot': TelegramBotScreen,
  'telegram-user': TelegramUserScreen,
  voice: VoiceScreen,
  dream: DreamScreen,
  initiatives: InitiativesScreen,
  remote: RemoteScreen,
  summary: SummaryScreen
}

const initialDraft = (settings: PublicSettings): Draft => {
  const defaultProvider = settings.agents.find((a) => a.id === settings.defaultAgentId)?.provider
  return {
    ...settings.onboarding.profile,
    provider: ONBOARDING_PROVIDERS.includes(defaultProvider as OnboardingProvider) ? (defaultProvider as OnboardingProvider) : 'meta',
    mailAddress: ''
  }
}

/** The fixed screens of the first run. Every rule (order, skipping, resuming) comes from `shared/onboarding`; this only applies it. */
export function OnboardingView({ settings, voice, onUpdate, onSettings, onExit, onOpenTab }: Props): React.JSX.Element {
  const t = useT()
  const [screen, setScreen] = useState<ScreenId>(() => resumeScreen(settings.onboarding))
  const [draft, setDraftState] = useState<Draft>(() => initialDraft(settings))
  const [busy, setBusy] = useState(false)
  const commit = useRef<Commit | null>(null)
  const latest = useRef<OnboardingSettings>(settings.onboarding)
  latest.current = settings.onboarding
  const card = useRef<HTMLDivElement>(null)

  const spec = SCREENS.find((s) => s.id === screen) ?? SCREENS[0]
  const previous = previousScreen(screen)
  const steps = STEPS.filter((step) => SCREENS.some((s) => s.step === step))

  const save = (next: OnboardingSettings): Promise<void> => onUpdate({ onboarding: next })

  const move = async (target: ScreenId, extra: Partial<OnboardingSettings> = {}): Promise<void> => {
    commit.current = null
    setScreen(target)
    playUISound('page-transition')
    await save({ ...latest.current, ...extra, screen: target })
  }

  // The first thing on each screen is its title, so a keyboard or a screen reader starts there.
  useEffect(() => {
    card.current?.querySelector<HTMLElement>('[data-autofocus]')?.focus({ preventScroll: true })
  }, [screen])

  const end = async (next: OnboardingSettings, to?: LinkTarget): Promise<void> => {
    await save(next)
    void request({ method: 'onboarding.writeProfile' }).catch(() => undefined)
    playUISound('success')
    onExit(to)
  }

  const next = async (): Promise<void> => {
    setBusy(true)
    try {
      const result = await commit.current?.()
      if (result === false) return
      const target = nextScreen(screen)
      if (target === 'end') await end(finish({ ...latest.current, ...result }))
      else await move(target, result)
    } finally {
      setBusy(false)
    }
  }

  const skip = (step: StepId): void => {
    const after = skipStep(latest.current, step)
    if (after.status === 'done') void end(after)
    else void move(after.screen, { skipped: after.skipped })
  }

  const back = (): void => {
    if (previous) void move(previous)
  }
  useBack(back, !!previous)

  const view = SCREEN_VIEWS[spec.id]
  const props: ScreenProps = {
    settings,
    voice,
    draft,
    setDraft: (patch) => setDraftState((d) => ({ ...d, ...patch })),
    register: (fn) => {
      commit.current = fn
    },
    update: onUpdate,
    onSettings,
    advance: () => {
      const target = nextScreen(screen)
      if (target === 'end') void end(finish(latest.current))
      else void move(target)
    },
    skipStep: skip,
    openLink: (link) => (link === 'vault' ? void end(finish(latest.current), 'vault') : onOpenTab(link))
  }
  const View = view
  const last = screen === 'summary'

  return (
    <div className="ob-root">
      <FocusScope id="onboarding">
        <div className="ob-card" ref={card} role="dialog" aria-label={t('onboarding.welcome.title')}>
          <StepDots steps={steps} current={spec.step} />
          <div className="ob-screen" key={screen}>
            <View {...props} />
          </div>
          <div className="ob-footer">
            {previous && (
              <button type="button" className="ghost" onClick={back}>
                {t('onboarding.back')}
              </button>
            )}
            <span className="ob-grow" />
            {!last && (
              <button type="button" className="ghost" onClick={() => void end(skipAll(latest.current))}>
                {t('onboarding.skipAll')}
              </button>
            )}
            {spec.step !== 'welcome' && !last && (
              <button type="button" className="ghost" onClick={() => skip(spec.step)}>
                {t('onboarding.skip')}
              </button>
            )}
            <button type="button" className="primary" disabled={busy} aria-busy={busy} onClick={() => void next()}>
              {last ? t('onboarding.finish') : t('onboarding.next')}
            </button>
          </div>
        </div>
      </FocusScope>
    </div>
  )
}
