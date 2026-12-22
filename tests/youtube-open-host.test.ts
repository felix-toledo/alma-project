import { describe, expect, it, vi } from 'vitest'
import { openYoutube } from '../src/main/youtube-open'
import { youtubeSearchUrl } from '../src/shared/youtube'

const deps = (openExternal = vi.fn(async (_url: string) => {})) => ({ openExternal, audit: vi.fn() })

describe('openYoutube (main)', () => {
  it('AC-4.2 (046) main refuses any URL that is not the fixed YouTube search', async () => {
    const d = deps()
    const refused = [
      'https://evil.com',
      'http://www.youtube.com/results?search_query=x',
      'https://www.youtube.com.evil.com/results?search_query=x',
      'https://www.youtube.com:8080/results?search_query=x',
      'https://user@www.youtube.com/results?search_query=x',
      'https://www.youtube.com/results?search_query=x&other=1',
      'https://www.youtube.com/watch?v=abc',
      'file:///c:/windows/system32/calc.exe',
      'javascript:alert(1)',
      42 as never,
      undefined as never
    ]
    for (const url of refused) expect((await openYoutube(url, d)).ok, String(url)).toBe(false)
    expect(d.openExternal).not.toHaveBeenCalled()
    expect(d.audit).toHaveBeenCalledTimes(refused.length)
    expect(d.audit.mock.calls.every(([e]) => e.action === 'youtube.open' && e.outcome === 'denied')).toBe(true)
    // the audit never carries the address or the words
    expect(JSON.stringify(d.audit.mock.calls)).not.toContain('evil')
  })

  it('AC-4.2 (046) the fixed search is opened as given', async () => {
    const d = deps()
    const url = youtubeSearchUrl('lofi & chill')
    expect((await openYoutube(url, d)).ok).toBe(true)
    expect(d.openExternal).toHaveBeenCalledExactlyOnceWith(url)
    expect(d.audit).toHaveBeenCalledWith(expect.objectContaining({ action: 'youtube.open', outcome: 'ok' }))
    expect(JSON.stringify(d.audit.mock.calls)).not.toContain('lofi')
  })

  it('AC-4.4 (046) a failing openExternal answers ok:false', async () => {
    const d = deps(vi.fn(async () => { throw new Error('no browser') }))
    expect((await openYoutube(youtubeSearchUrl('x'), d)).ok).toBe(false)
    expect(d.audit).toHaveBeenCalledWith(expect.objectContaining({ action: 'youtube.open', outcome: 'error' }))
  })
})
