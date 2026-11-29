import type { Language } from '../../../shared/i18n/language'
import { searchLocale } from '../../../shared/search/rules'
import { runKeyed } from './keyed'
import { mapFields, resultsArray } from './text'
import type { SearchResult, Step } from './types'

// api-dashboard.search.brave.com, checked 2026-11-28: `count` is at most 20, `country` a 2-letter code, `search_lang` ISO 639-1.
export function request(query: string, options: { max: number; language: Language }, key: string): { url: string; init: RequestInit } {
  const { lang, country } = searchLocale(options.language)
  const params = new URLSearchParams({ q: query, count: String(options.max), search_lang: lang, country })
  return { url: `https://api.search.brave.com/res/v1/web/search?${params}`, init: { headers: { 'X-Subscription-Token': key, Accept: 'application/json' } } }
}

export const parse = (json: unknown, max: number): SearchResult[] => mapFields(resultsArray(json, 'web.results'), { title: 'title', url: 'url', snippet: 'description' }, max)

export const step = (key: string): Step => ({
  id: 'brave',
  key,
  brand: 'Brave',
  paid: false,
  emptyEndsChain: true,
  run: (query, options) => runKeyed(request(query, options, key), options, parse)
})
