// What a saved login is and what is cleaned after a run (spec 037 AC-4.x, BR-5, BR-6). Pure.
import { hostMatches } from './url'

export interface SavedEntry {
  host: string
  /** Set for a sign-in provider's whole-account login (BR-5). */
  provider?: string
  /** «Also for recommended tasks» (spec 057 AC-6.22): a Do run may use this saved login. Off unless the person set it; removed with the entry. */
  forRecommended?: boolean
}

// BR-5: the sign-in hosts of the big providers; a host and its subdomains.
export const SSO_PROVIDERS: readonly { provider: string; hosts: string[] }[] = [
  { provider: 'google', hosts: ['accounts.google.com', 'accounts.youtube.com'] },
  { provider: 'microsoft', hosts: ['login.microsoftonline.com', 'login.live.com', 'login.microsoft.com'] },
  { provider: 'apple', hosts: ['appleid.apple.com', 'idmsa.apple.com'] },
  { provider: 'facebook', hosts: ['facebook.com'] }
]

export const providerOf = (host: string): string | undefined => SSO_PROVIDERS.find((p) => p.hosts.some((entry) => hostMatches(entry, host)))?.provider

export const siteKey = (host: string): string => host.toLowerCase().replace(/\.$/, '').replace(/^www\./, '')

/** AC-4.10: saved logins need the build to encrypt the browser's cookies. */
export const canKeepLogins = (build: { cookieEncryption: boolean }): boolean => build.cookieEncryption

export type KeepQuestion = { kind: 'site'; host: string } | { kind: 'provider'; provider: string }

export function keepQuestions(run: { loggedInDuringHandoff: string[]; enteredBlocked?: string[] }, saved: readonly SavedEntry[]): KeepQuestion[] {
  const questions: KeepQuestion[] = []
  const seen = new Set<string>()
  for (const raw of run.loggedInDuringHandoff) {
    if (run.enteredBlocked?.some((entry) => hostMatches(entry, raw))) continue
    const provider = providerOf(raw)
    const id = provider ? `p:${provider}` : `s:${siteKey(raw)}`
    if (seen.has(id)) continue
    seen.add(id)
    if (provider) {
      if (!saved.some((entry) => entry.provider === provider)) questions.push({ kind: 'provider', provider })
    } else if (!saved.some((entry) => !entry.provider && siteKey(entry.host) === siteKey(raw))) questions.push({ kind: 'site', host: siteKey(raw) })
  }
  return questions
}

/** AC-4.2: everything not saved goes; a provider's cookies go unless that provider is saved or was just saved; a site entered under 036's exception is never kept. */
export function cleaningPlan(storage: { hosts: string[] }, saved: readonly SavedEntry[], run: { keepProviders: string[]; enteredBlocked?: string[] }): { keep: string[]; delete: string[] } {
  const keep: string[] = []
  const gone: string[] = []
  for (const host of storage.hosts) {
    const provider = providerOf(host)
    const kept = run.enteredBlocked?.some((entry) => hostMatches(entry, host))
      ? false
      : provider
        ? run.keepProviders.includes(provider) || saved.some((entry) => entry.provider === provider)
        : saved.some((entry) => !entry.provider && hostMatches(siteKey(entry.host), host))
    ;(kept ? keep : gone).push(host)
  }
  return { keep, delete: gone }
}
