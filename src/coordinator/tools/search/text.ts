import type { SearchResult } from './types'
import { ENTITIES } from '../htmlEntities'

export function decodeEntities(text: string): string {
  return text.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (whole, code: string) => {
    if (code[0] === '#') {
      const point = code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10)
      return point <= 0x10ffff ? String.fromCodePoint(point) : whole
    }
    return ENTITIES[code] ?? whole
  })
}

export const stripTags = (html: string): string => decodeEntities(html.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim()

/** A provider answered, but not in the shape its documentation promises (AC-1.6). */
export class Malformed extends Error {}

/** The results array at a dotted path; anything else is malformed, never "no results". */
export function resultsArray(json: unknown, path: string): unknown[] {
  let at: unknown = json
  for (const key of path.split('.')) at = typeof at === 'object' && at !== null ? (at as Record<string, unknown>)[key] : undefined
  if (!Array.isArray(at)) throw new Malformed(`missing ${path}`)
  return at
}

const text = (value: unknown): string => (typeof value === 'string' ? value : '')

/** Cleans, drops what has no http(s) URL, keeps the first `max` (AC-1.4, AC-1.5). */
export function mapResults(items: { title?: unknown; url?: unknown; snippet?: unknown }[], max: number): SearchResult[] {
  const out: SearchResult[] = []
  for (const item of items) {
    const url = text(item?.url).trim()
    if (!/^https?:\/\//i.test(url)) continue
    out.push({ title: stripTags(text(item.title)), url, snippet: stripTags(text(item.snippet)) })
    if (out.length >= max) break
  }
  return out
}

const read = (item: unknown, key: string): unknown => (typeof item === 'object' && item !== null ? (item as Record<string, unknown>)[key] : undefined)

/** `mapResults` over a provider's own item shape: the names of its title, url and snippet fields. */
export const mapFields = (items: unknown[], fields: { title: string; url: string; snippet: string }, max: number): SearchResult[] =>
  mapResults(items.map((item) => ({ title: read(item, fields.title), url: read(item, fields.url), snippet: read(item, fields.snippet) })), max)
