import type { Language } from '../../../shared/i18n/language'
import { runKeyed } from './keyed'
import { mapFields, resultsArray } from './text'
import type { SearchResult, Step } from './types'

export function request(query: string, options: { max: number; language: Language }, key: string): { url: string; init: RequestInit } {
  return {
    url: 'https://api.exa.ai/search',
    init: {
      method: 'POST',
      headers: { 'x-api-key': key, 'Content-Type': 'application/json' },
      // docs.exa.ai, checked 2026-11-28: short highlights only; asking for `text` would return whole pages and cost more.
      body: JSON.stringify({ query, numResults: options.max, contents: { highlights: { maxCharacters: 500 } } })
    }
  }
}

export const parse = (json: unknown, max: number): SearchResult[] =>
  mapFields(
    resultsArray(json, 'results').map((r) => {
      const highlights = (r as { highlights?: unknown } | null)?.highlights
      return { ...(r as object), snippet: Array.isArray(highlights) ? highlights.filter((h) => typeof h === 'string').join(' ') : '' }
    }),
    { title: 'title', url: 'url', snippet: 'snippet' },
    max
  )

export const step = (key: string): Step => ({
  id: 'exa',
  key,
  brand: 'Exa',
  paid: false,
  emptyEndsChain: true,
  run: (query, options) => runKeyed(request(query, options, key), options, parse)
})
