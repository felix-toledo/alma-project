// Spec 046 Step 3. The model gives search words only; the address is built here and checked again in main (BR-12).
import * as z from 'zod/v4'

export const YOUTUBE_ORIGIN = 'https://www.youtube.com' as const

const PREFIX = `${YOUTUBE_ORIGIN}/results?search_query=`
// What encodeURIComponent can produce: nothing that could start another parameter, a fragment or a host.
const ENCODED = /^[A-Za-z0-9\-_.!~*'()%]+$/
// main refuses an address over this length (BR-12).
const MAX_URL_LENGTH = 2000

// A lone surrogate cannot be URL-encoded.
const encodable = (q: string): boolean => {
  try {
    encodeURIComponent(q)
    return true
  } catch {
    return false
  }
}

// 1 to 200 characters, no control characters (checked before trimming, so a stray newline is refused) and short enough once
// encoded for main's length check (200 emoji would not be). Ordinary text always fits (AC-4.3).
export const YoutubeQuerySchema = z
  .string()
  // biome-ignore lint/suspicious/noControlCharactersInRegex: rejecting control characters is the point
  .refine((q) => !/[\u0000-\u001f\u007f-\u009f]/.test(q) && encodable(q))
  .trim()
  .min(1)
  .max(200)
  .refine((q) => encodable(q) && PREFIX.length + encodeURIComponent(q).length <= MAX_URL_LENGTH)

export function youtubeSearchUrl(query: string): string {
  return PREFIX + encodeURIComponent(query)
}

/** True only for the exact address `youtubeSearchUrl` builds: https, host, no port or credentials, `/results`, one parameter. */
export function isYoutubeSearchUrl(url: string): boolean {
  if (typeof url !== 'string' || url.length > MAX_URL_LENGTH || !url.startsWith(PREFIX)) return false
  const value = url.slice(PREFIX.length)
  if (!ENCODED.test(value)) return false
  try {
    const parsed = new URL(url)
    return [...parsed.searchParams.keys()].join() === 'search_query' && parsed.hash === '' && parsed.host === 'www.youtube.com'
  } catch {
    return false
  }
}
