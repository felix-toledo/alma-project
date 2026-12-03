// The onboarding's screens as data (spec 042 plan §3.2): the guards of group 6 read this list.

export const STEPS = ['welcome', 'name', 'purpose', 'language', 'provider', 'vault', 'mail', 'telegram', 'voice', 'dream', 'initiatives', 'remote', 'summary'] as const
export type StepId = (typeof STEPS)[number]
export const SCREEN_IDS = [
  'welcome',
  'name',
  'purpose',
  'language',
  'provider-intro',
  'provider-choose',
  'provider-key',
  'vault',
  'mail-address',
  'mail-password',
  'telegram-bot',
  'telegram-user',
  'voice',
  'dream',
  'initiatives',
  'remote',
  'summary'
] as const
export type ScreenId = (typeof SCREEN_IDS)[number]
export type AskKind = 'none' | 'text' | 'choice' | 'multi' | 'secret' | 'switch' | 'folder'
/** Where a skipped step is finished later: a Settings tab, or the Vault view. */
export type LinkTarget = 'providers' | 'email' | 'telegram' | 'voice' | 'remote' | 'general' | 'vault'

export interface ScreenSpec {
  id: ScreenId
  step: StepId
  titleKey: string
  bodyKey: string
  ask: AskKind
  /** The setting fields it writes; never a host or a port (AC-6.6). */
  inputs: readonly string[]
  secret?: { privacyKey: string }
  tab?: LinkTarget
}

/** The mail screens use the accounts of spec 049, which is built. */
export const MAIL_STEP_AVAILABLE = true

const screen = (id: ScreenId, step: StepId, ask: AskKind, inputs: readonly string[] = [], extra: Partial<ScreenSpec> = {}): ScreenSpec => ({
  id,
  step,
  titleKey: `onboarding.${id}.title`,
  bodyKey: `onboarding.${id}.body`,
  ask,
  inputs,
  ...extra
})

const ALL: readonly ScreenSpec[] = [
  screen('welcome', 'welcome', 'none'),
  screen('name', 'name', 'text', ['onboarding.profile.name']),
  screen('purpose', 'purpose', 'multi', ['onboarding.profile.purposes']),
  screen('language', 'language', 'choice', ['language']),
  screen('provider-intro', 'provider', 'none', [], { titleKey: 'onboarding.key.whatIs.title', bodyKey: 'onboarding.key.whatIs.body', tab: 'providers' }),
  screen('provider-choose', 'provider', 'choice', ['onboarding.provider'], { titleKey: 'onboarding.provider.title', tab: 'providers' }),
  screen('provider-key', 'provider', 'secret', ['providers.apiKey'], { secret: { privacyKey: 'onboarding.provider.key.privacy' }, tab: 'providers' }),
  screen('vault', 'vault', 'folder', ['activeVault'], { tab: 'vault' }),
  screen('mail-address', 'mail', 'text', ['mailAccounts.address'], { tab: 'email' }),
  screen('mail-password', 'mail', 'secret', ['mailSecrets.password'], { secret: { privacyKey: 'onboarding.mail-password.privacy' }, tab: 'email' }),
  screen('telegram-bot', 'telegram', 'secret', ['providers.telegram.apiKey'], { secret: { privacyKey: 'onboarding.telegram-bot.privacy' }, tab: 'telegram' }),
  screen('telegram-user', 'telegram', 'text', ['telegram.allowedUsers'], { tab: 'telegram' }),
  screen('voice', 'voice', 'switch', ['voice.enabled'], { tab: 'voice' }),
  screen('dream', 'dream', 'switch', ['dream.enabled'], { tab: 'general' }),
  screen('initiatives', 'initiatives', 'switch', ['initiatives.enabled'], { tab: 'general' }),
  screen('remote', 'remote', 'none', [], { tab: 'remote' }),
  screen('summary', 'summary', 'none')
]

/** Every screen in order, with or without the mail step. */
export const screensList = (mail: boolean): readonly ScreenSpec[] => ALL.filter((s) => mail || s.step !== 'mail')
export const SCREENS: readonly ScreenSpec[] = screensList(MAIL_STEP_AVAILABLE)
/** The full order, listed or not: lets a screen that is not listed find its neighbour. */
export const ALL_SCREEN_IDS: readonly ScreenId[] = ALL.map((s) => s.id)

export function screensOf(step: StepId, screens: readonly ScreenSpec[] = SCREENS): readonly ScreenSpec[] {
  return screens.filter((s) => s.step === step)
}

export function isScreenId(value: unknown): value is ScreenId {
  return typeof value === 'string' && (SCREEN_IDS as readonly string[]).includes(value)
}

export function isStepId(value: unknown): value is StepId {
  return typeof value === 'string' && (STEPS as readonly string[]).includes(value)
}

const KINDS: readonly string[] = ['none', 'text', 'choice', 'multi', 'secret', 'switch', 'folder']

/** What is wrong with a screen (empty = fine): the plain-language rules that can be checked on the data. */
export function screenProblems(s: ScreenSpec): string[] {
  const problems: string[] = []
  if (!s.titleKey) problems.push('title')
  if (!s.bodyKey) problems.push('body')
  // One kind of thing per screen: a single known kind, and no inputs when it asks for nothing.
  if (typeof s.ask !== 'string' || !KINDS.includes(s.ask) || (s.ask === 'none' && s.inputs.length > 0)) problems.push('one-kind')
  if (s.ask === 'secret' && !s.secret?.privacyKey) problems.push('privacy')
  if (s.inputs.some((input) => /host|port|server|url/i.test(input))) problems.push('network')
  return problems
}
