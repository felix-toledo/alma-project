import { describe, expect, it } from 'vitest'
import { isYoutubeSearchUrl, YOUTUBE_ORIGIN, youtubeSearchUrl, YoutubeQuerySchema } from '../src/shared/youtube'

const ADVERSARIAL = [
  'https://evil.com',
  '\\\\evil.com\\share',
  '@evil.com',
  'javascript:alert(1)',
  '&search_query=x',
  'a#frag',
  '%0d%0aLocation: https://evil.com',
  '../../watch?v=1',
  'rock?x=1&y=2',
  'canción 🎵 & más #1'
]

describe('youtubeSearchUrl', () => {
  it('AC-4.2 (046) a query shaped like an address, a script or a parameter is searched as words', () => {
    for (const query of ADVERSARIAL) {
      const url = new URL(youtubeSearchUrl(query))
      expect(url.origin, query).toBe(YOUTUBE_ORIGIN)
      expect(url.pathname, query).toBe('/results')
      expect([...url.searchParams.keys()], query).toEqual(['search_query'])
      expect(url.searchParams.get('search_query'), query).toBe(query)
      expect(url.hash, query).toBe('')
      expect(url.username + url.password, query).toBe('')
    }
  })
})

describe('isYoutubeSearchUrl', () => {
  it('AC-4.2 (046) isYoutubeSearchUrl accepts only the fixed search', () => {
    for (const query of ADVERSARIAL) expect(isYoutubeSearchUrl(youtubeSearchUrl(query)), query).toBe(true)
    const refused = [
      'https://evil.com',
      'https://evil.com/results?search_query=x',
      'http://www.youtube.com/results?search_query=x',
      'https://youtube.com/results?search_query=x',
      'https://www.youtube.com.evil.com/results?search_query=x',
      'https://www.youtube.com:8080/results?search_query=x',
      'https://www.youtube.com:443/results?search_query=x',
      'https://user@www.youtube.com/results?search_query=x',
      'https://user:pw@www.youtube.com/results?search_query=x',
      'https://www.youtube.com/results?search_query=x&other=1',
      'https://www.youtube.com/results?search_query=x&search_query=y',
      'https://www.youtube.com/results?other=x',
      'https://www.youtube.com/results',
      'https://www.youtube.com/watch?v=abc',
      'https://www.youtube.com/results/../watch?search_query=x',
      'https://www.youtube.com/results?search_query=x#frag',
      'https://www.youtube.com/results?search_query=',
      'javascript:alert(1)',
      'file:///c:/windows/system32/calc.exe',
      '\\\\evil.com\\share',
      '',
      `https://www.youtube.com/results?search_query=${'a'.repeat(2000)}`
    ]
    for (const url of refused) expect(isYoutubeSearchUrl(url), url).toBe(false)
    expect(isYoutubeSearchUrl(undefined as never)).toBe(false)
  })
})

describe('YoutubeQuerySchema', () => {
  it('AC-4.3 (046) empty, blank, non-text, over 200 characters or with control characters are rejected before anything opens', () => {
    expect(YoutubeQuerySchema.parse('  lofi  beats ')).toBe('lofi  beats')
    expect(YoutubeQuerySchema.parse('a'.repeat(200))).toHaveLength(200)
    for (const bad of ['', '   ', 'a'.repeat(201), 'a\u0000b', 'a\nb', 'a\u007fb', 'a\tb', 'a\ud800b', 7, null, undefined, {}]) {
      expect(YoutubeQuerySchema.safeParse(bad).success, String(bad)).toBe(false)
    }
  })
})
