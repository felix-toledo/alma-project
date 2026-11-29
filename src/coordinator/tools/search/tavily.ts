import type { Language } from '../../../shared/i18n/language'
import { runKeyed } from './keyed'
import { mapFields, resultsArray } from './text'
import type { SearchResult, Step } from './types'

// docs.tavily.com, checked 2026-11-28: `country` takes lowercase English names and only works with the default `general` topic.
const COUNTRY = { es: 'argentina', en: 'united states' } as const

export function request(query: string, options: { max: number; language: Language }, key: string): { url: string; init: RequestInit } {
  return {
    url: 'https://api.tavily.com/search',
    init: {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      // No include_answer: Alma wants the sources, not a second model's summary.
      body: JSON.stringify({ query, max_results: options.max, search_depth: 'basic', country: COUNTRY[options.language] })
    }
  }
}

export const parse = (json: unknown, max: number): SearchResult[] => mapFields(resultsArray(json, 'results'), { title: 'title', url: 'url', snippet: 'content' }, max)

export const step = (key: string): Step => ({
  id: 'tavily',
  key,
  brand: 'Tavily',
  paid: false,
  emptyEndsChain: true,
  run: (query, options) => runKeyed(request(query, options, key), options, parse)
})
