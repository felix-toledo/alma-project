// The providers the onboarding offers and what choosing one changes (spec 042 AC-2.4, AC-2.6, AC-6.3).
import { CLAUDE_MODELS } from '../defaults'
import type { CloudProviderId, Settings } from '../types'

/** Only the providers that can answer a chat (BR-10); Meta first, as the default agents use it. */
export const ONBOARDING_PROVIDERS = ['meta', 'anthropic', 'xai', 'deepseek', 'vercel'] as const satisfies readonly CloudProviderId[]
export type OnboardingProvider = (typeof ONBOARDING_PROVIDERS)[number]

/**
 * Where each company hands out keys. UNVERIFIED (plan §12 R-7, task T10): the owner confirms them before release.
 * Meta (Muse) is empty on purpose: its page is not known, and the screen shows no link for an empty address.
 */
export const PROVIDER_KEY_PAGE: Record<OnboardingProvider, string> = {
  meta: '',
  anthropic: 'https://console.anthropic.com/settings/keys',
  xai: 'https://console.x.ai',
  deepseek: 'https://platform.deepseek.com/api_keys',
  vercel: 'https://vercel.com/dashboard'
}

/** Providers whose address is not https. Meta may stay empty until the owner supplies it (T10). */
export function keyPageProblems(pages: Record<OnboardingProvider, string>): OnboardingProvider[] {
  return ONBOARDING_PROVIDERS.filter((p) => !(p === 'meta' && !pages[p]) && !/^https:\/\/\S+$/.test(pages[p]))
}

export const providerStepsKey = (provider: OnboardingProvider): string => `onboarding.provider.steps.${provider}`

/**
 * A working key of a provider other than Meta moves the default agent and the auto-review there (Q6), with the model reset
 * the Settings editors apply on a provider change. null = touch nothing.
 */
export function agentsAfterProviderChoice(settings: Pick<Settings, 'agents' | 'defaultAgentId' | 'autoReview'>, provider: OnboardingProvider, keyPassedTest: boolean): Pick<Settings, 'agents' | 'autoReview'> | null {
  if (provider === 'meta' || !keyPassedTest) return null
  if (!settings.agents.some((a) => a.id === settings.defaultAgentId)) return null
  const model = provider === 'anthropic' ? CLAUDE_MODELS[0] : ''
  return {
    agents: settings.agents.map((a) => (a.id === settings.defaultAgentId ? { ...a, provider, model } : a)),
    autoReview: { ...settings.autoReview, provider, model }
  }
}
