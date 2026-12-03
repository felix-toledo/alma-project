import { looksLikeApiKey } from './defaults'
import { maskMcp } from './mcp-secrets'
import { maskAddress, SECRET_SLOTS, SECTION_STATUS } from './settings-registry'
import type { Settings } from './types'

/** What stands where a value looked like a key. */
export const HIDDEN = '[hidden]'

const ENV_VARS: Record<(typeof SECRET_SLOTS)[number], string> = {
  anthropic: 'ANTHROPIC_API_KEY',
  xai: 'XAI_API_KEY',
  deepseek: 'DEEPSEEK_API_KEY',
  vercel: 'AI_GATEWAY_API_KEY',
  meta: 'META_API_KEY',
  openai: 'OPENAI_API_KEY',
  telegram: 'TELEGRAM_BOT_TOKEN',
  elevenlabs: 'ELEVENLABS_API_KEY',
  // No environment variable is read for the search keys.
  tavily: '',
  exa: '',
  brave: ''
}

function scrub(value: unknown): unknown {
  if (typeof value === 'string') return looksLikeApiKey(value) ? HIDDEN : value
  if (Array.isArray(value)) return value.map(scrub)
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, scrub(inner)]))
  return value
}

/** The settings as a model may read them (spec 041 AC-1.1): no excluded section, whether each key exists and never its value, MCP values masked, anything shaped like a key hidden. */
export function settingsView(settings: Settings, env: Record<string, string | undefined>, section?: string): Record<string, unknown> {
  const view: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(settings)) {
    if (SECTION_STATUS[key as keyof Settings] !== 'registry') continue
    // The mail accounts are read through their public list, below.
    if (key === 'mailAccounts' || key === 'mailDefaultId') continue
    if (key === 'mcpServers') view[key] = maskMcp(settings.mcpServers)
    // An agent that belongs to a company is read through the company, which is out of reach (Q2).
    else if (key === 'agents') view[key] = settings.agents.filter((agent) => !agent.companyId)
    // The address the Home Assistant token goes to may carry a user name and password (spec 041 AC-1.3).
    else if (key === 'home') view[key] = { ...settings.home, externalUrl: maskAddress(settings.home.externalUrl) }
    else view[key] = value
  }
  view.providers = Object.fromEntries(
    SECRET_SLOTS.map((slot) => [
      slot,
      { hasKey: !!settings.providers[slot].apiKey, fromEnv: !!ENV_VARS[slot] && !!env[ENV_VARS[slot]], ...(slot === 'xai' ? { baseUrl: maskAddress(settings.providers.xai.baseUrl) } : {}) }
    ])
  )
  // The public list of spec 049 AC-7.2: the default and whether a password exists, never the password.
  view.mailAccounts = settings.mailAccounts.map((account) => ({ ...account, isDefault: account.id === settings.mailDefaultId, hasPassword: !!settings.mailSecrets[account.id] }))
  const scrubbed = scrub(view) as Record<string, unknown>
  return section ? { [section]: scrubbed[section] } : scrubbed
}

/** Sections a `section` filter may name. */
export const readableSections = (): string[] => Object.keys(SECTION_STATUS).filter((key) => SECTION_STATUS[key as keyof Settings] !== 'excluded' && key !== 'mailDefaultId')
