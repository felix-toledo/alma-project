import { DEEPSEEK_BASE_URL, META_BASE_URL, VERCEL_BASE_URL } from '../../shared/defaults'
import type { ProviderId, Settings } from '../../shared/types'
import { AnthropicProvider } from './anthropic'
import { translate } from '../../shared/i18n/messages'
import { ProviderConfigError, type Provider } from './types'
import { OllamaProvider, type LocalServerPort } from './ollama'
import { DEEPSEEK, META, VERCEL, XaiProvider } from './xai'

const cache = new Map<string, Provider>()

/** The only module-level state here: `getProvider` has many callers, so the server Alma hosts is set once at start-up. */
let localServer: LocalServerPort | undefined

export function useLocalServer(server: LocalServerPort): void {
  localServer = server
  for (const existing of cache.keys()) if (existing.startsWith('ollama|')) cache.delete(existing)
}

/** Returns a provider client for the current credentials, reusing it while they don't change. */
export function getProvider(id: ProviderId, settings: Settings): Provider {
  const { anthropic, xai, deepseek, vercel, meta } = settings.providers
  if (id === 'ollama') return localProvider(settings.language)
  // The language is part of the key: a provider words its configuration errors when it is built.
  const { language } = settings
  const key =
    id === 'anthropic'
      ? `anthropic|${anthropic.apiKey}|${language}`
      : id === 'xai'
        ? `xai|${xai.apiKey}|${xai.baseUrl}|${language}`
        : id === 'deepseek'
          ? `deepseek|${deepseek.apiKey}|${language}`
          : id === 'vercel'
            ? `vercel|${vercel.apiKey}|${language}`
            : `meta|${meta.apiKey}|${language}`
  let provider = cache.get(key)
  if (!provider) {
    provider =
      id === 'anthropic'
        ? new AnthropicProvider(anthropic.apiKey, language)
        : id === 'xai'
          ? new XaiProvider(xai.apiKey, xai.baseUrl, undefined, language)
          : id === 'deepseek'
            ? new XaiProvider(deepseek.apiKey, DEEPSEEK_BASE_URL, DEEPSEEK, language)
            : id === 'vercel'
              ? new XaiProvider(vercel.apiKey, VERCEL_BASE_URL, VERCEL, language)
              : new XaiProvider(meta.apiKey, META_BASE_URL, META, language)
    for (const existing of cache.keys()) if (existing.startsWith(`${id}|`)) cache.delete(existing)
    cache.set(key, provider)
  }
  return provider
}

function localProvider(language: Settings['language']): Provider {
  const key = `ollama|${language}`
  let provider = cache.get(key)
  if (!provider) {
    if (!localServer) throw new ProviderConfigError(translate(language, 'settings.ollama.error.notInstalled'))
    provider = new OllamaProvider(localServer, language)
    cache.set(key, provider)
  }
  return provider
}
