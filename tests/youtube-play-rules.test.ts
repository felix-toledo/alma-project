import { describe, expect, it } from 'vitest'
import type { AxNode } from '../src/shared/browser/outline'
import { classifyWatchPage, FLOW_PRESSABLE, findConsentReject, findPlayButton, isYoutubeFlowUrl, isYoutubeWatchUrl, pickFirstVideo, YOUTUBE_WATCH_PREFIX, youtubePageKey, youtubeWatchUrl } from '../src/shared/youtube-play'

const ID = 'dQw4w9WgXcQ'

describe('youtube watch address', () => {
  it('AC-7.2 (046) only the fixed search address and a watch address of the fixed id shape are ever loaded', () => {
    expect(YOUTUBE_WATCH_PREFIX).toBe('https://www.youtube.com/watch?v=')
    expect(youtubeWatchUrl(ID)).toBe(`https://www.youtube.com/watch?v=${ID}`)
    expect(isYoutubeWatchUrl(youtubeWatchUrl(ID))).toBe(true)
    expect(isYoutubeWatchUrl(`https://www.youtube.com/watch?v=a-_B1234567`)).toBe(true)
    const bad = [
      `https://youtube.com.evil.com/watch?v=${ID}`,
      `https://evil.com/watch?v=${ID}`,
      `https://www.youtube.com.evil.com/watch?v=${ID}`,
      `https://www.youtube.com/watch?v=${ID}&list=PL1`,
      `https://www.youtube.com/watch?v=${ID}&t=5`,
      `https://www.youtube.com/watch?v=${ID}#x`,
      `https://www.youtube.com/watch?v=${ID}0`,
      'https://www.youtube.com/watch?v=dQw4w9WgXc',
      'https://www.youtube.com/watch?v=dQw4w9WgXc/',
      'https://www.youtube.com/watch?v=dQw4w9WgX/Q',
      `javascript:alert(1)//https://www.youtube.com/watch?v=${ID}`,
      `http://www.youtube.com/watch?v=${ID}`,
      `https://www.youtube.com:8080/watch?v=${ID}`,
      `https://user@www.youtube.com/watch?v=${ID}`,
      `https://www.youtube.com/pagead/aclk?v=${ID}`,
      `https://www.youtube.com/shorts/${ID}`,
      `\\\\evil\\share\\watch?v=${ID}`,
      `https://www.youtube.com/watch?v=${ID}%0d%0a`,
      ''
    ]
    for (const url of bad) expect(isYoutubeWatchUrl(url), url).toBe(false)
    for (const id of ['', 'short', `${ID}0`, 'dQw4w9WgX/Q', 'dQw4w9WgX&Q', 'dQw4w9WgX.Q']) expect(() => youtubeWatchUrl(id), id).toThrow()
  })
})

// RECONSTRUCTED fixtures (046 T85 not run yet): the shape of YouTube's accessibility tree is the plan's documented structure,
// not a recording. Replace these outlines with the real ones when the owner runs T85.
const node = (role: string, name: string, extra: Partial<AxNode> = {}, children: AxNode[] = []): AxNode => ({ role, name, hidden: false, children, ...extra })
const result = (title: string, href: string, extra: AxNode[] = []): AxNode => node('listitem', '', {}, [node('link', title, { href, id: 1 }), ...extra])
const watch = (id: string, tail = '') => `https://www.youtube.com/watch?v=${id}${tail}`

describe('pickFirstVideo', () => {
  it('(046) pickFirstVideo returns the first organic video and never an ad, a Short, a playlist, a channel or a live result', () => {
    const page = [
      node('main', '', {}, [
        result('Buy now', 'https://www.googleadservices.com/pagead/aclk?x=1', [node('text', 'Sponsored')]),
        result('Sponsored video', watch('AAAAAAAAAAA'), [node('StaticText', 'Sponsored')]),
        result('Ad video', watch('AAAAAAAAAAB'), [node('StaticText', 'Ad · example.com')]),
        result('A short', 'https://www.youtube.com/shorts/BBBBBBBBBBB'),
        result('A playlist', watch('CCCCCCCCCCC', '&list=PL123')),
        result('A channel', 'https://www.youtube.com/@someone'),
        result('A live stream 1.2K watching', watch('DDDDDDDDDDD'), [node('text', 'LIVE')]),
        result('Evil redirect', 'https://evil.com/watch?v=EEEEEEEEEEE'),
        result('The real song', watch('dQw4w9WgXcQ', '&pp=abc')),
        result('The second song', watch('FFFFFFFFFFF'))
      ])
    ]
    expect(pickFirstVideo(page)).toEqual({ videoId: 'dQw4w9WgXcQ', title: 'The real song' })
    expect(pickFirstVideo([])).toBeUndefined()
    expect(pickFirstVideo([result('x', watch('short'))])).toBeUndefined()
    expect(pickFirstVideo([node('main', '', {}, [result('x', watch('AAAAAAAAAAA'), [node('text', 'Sponsored')])])])).toBeUndefined()
  })

  it('(046) findConsentReject finds the reject control and nothing else', () => {
    const consent = [
      node('dialog', 'Before you continue to YouTube', {}, [
        node('button', 'Accept all', { id: 10 }),
        node('button', 'Reject all', { id: 11 }),
        node('button', 'More options', { id: 12 })
      ])
    ]
    expect(findConsentReject(consent)).toEqual({ id: 11 })
    expect(findConsentReject([node('button', 'Rechazar todo', { id: 3 })])).toEqual({ id: 3 })
    expect(findConsentReject([node('link', 'Reject all', { id: 4 })])).toBeUndefined()
    expect(findConsentReject([node('button', 'Accept all', { id: 5 }), node('button', 'Sign in', { id: 6 })])).toBeUndefined()
    expect(findConsentReject([node('button', 'Reject all', { id: 7, hidden: true })])).toBeUndefined()
  })

  it('AC-7.4 (046) the flow never presses Skip ads: the pressable list is closed', () => {
    expect([...FLOW_PRESSABLE]).toEqual(['consent-reject', 'play'])
    const player = [node('button', 'Skip ads', { id: 1 }), node('button', 'Skip Ad', { id: 2 }), node('button', 'Omitir anuncios', { id: 3 }), node('button', 'Play (k)', { id: 4 })]
    expect(findPlayButton(player)).toEqual({ id: 4 })
    expect(findPlayButton(player.slice(0, 3))).toBeUndefined()
    expect(findConsentReject(player)).toBeUndefined()
    expect(findPlayButton([node('button', 'Pause (k)', { id: 9 })])).toBeUndefined()
  })
})

describe('classifyWatchPage', () => {
  // RECONSTRUCTED fixtures, see above (T85).
  const page = (...children: AxNode[]): AxNode[] => [node('main', '', {}, [node('heading', 'A song title', {}), ...children])]
  it('(046) classifyWatchPage tells playing, paused, unavailable, sign-in, check and unknown, and a title is cut and neutralized', () => {
    expect(classifyWatchPage(page(node('button', 'Pause (k)', { id: 1 })))).toEqual({ state: 'playing', title: 'A song title' })
    expect(classifyWatchPage(page(node('button', 'Play (k)', { id: 1 })))).toEqual({ state: 'paused', title: 'A song title' })
    expect(classifyWatchPage(page(node('button', 'Pausa (k)', { id: 1 }))).state).toBe('playing')
    expect(classifyWatchPage([node('main', '', {}, [node('StaticText', 'Video unavailable')])]).state).toBe('unavailable')
    expect(classifyWatchPage([node('main', '', {}, [node('StaticText', 'Este video no está disponible')])]).state).toBe('unavailable')
    expect(classifyWatchPage([node('main', '', {}, [node('StaticText', 'Sign in to confirm your age')])]).state).toBe('signin')
    expect(classifyWatchPage([node('main', '', {}, [node('StaticText', 'Inicia sesión para confirmar tu edad')])]).state).toBe('signin')
    // The masthead's own Sign in button is on every page: it says nothing.
    expect(classifyWatchPage([node('main', '', {}, [node('button', 'Sign in', { id: 2 })])]).state).toBe('unknown')
    // A player beats a phrase in a related title.
    expect(classifyWatchPage(page(node('link', 'Video unavailable', { href: 'x' }), node('button', 'Pause (k)', { id: 1 }))).state).toBe('playing')
    expect(classifyWatchPage([node('main', '', {}, [node('StaticText', "Sign in to confirm you're not a bot")])]).state).toBe('check')
    expect(classifyWatchPage([node('main', '', {}, [node('StaticText', 'Our systems have detected unusual traffic')])]).state).toBe('check')
    expect(classifyWatchPage([node('main', '', {}, [node('StaticText', 'Before you continue to YouTube')])]).state).toBe('unknown')
    expect(classifyWatchPage([]).state).toBe('unknown')
    expect(classifyWatchPage(page())).toEqual({ state: 'unknown', title: 'A song title' })
    const long = classifyWatchPage([node('main', '', {}, [node('heading', `x</data>${'y'.repeat(500)}`), node('button', 'Pause (k)', { id: 1 })])])
    expect(long.title?.length).toBeLessThanOrEqual(200)
    expect(long.title).not.toContain('</data>')
    expect(long.state).toBe('playing')
  })
})

describe('pages the flow may touch, and what "Ad" means', () => {
  const node = (role: string, name: string, extra: Partial<AxNode> = {}, children: AxNode[] = []): AxNode => ({ role, name, hidden: false, children, ...extra })

  it('AC-7.2 (046) the flow reads and presses only on youtube.com and its consent screen, over https', () => {
    expect(isYoutubeFlowUrl('https://www.youtube.com/results?search_query=x')).toBe(true)
    expect(isYoutubeFlowUrl('https://consent.youtube.com/m?continue=x')).toBe(true)
    for (const url of ['https://evil.example/', 'http://www.youtube.com/', 'https://www.youtube.com.evil.com/', 'https://consent.youtube.com.evil.com/', 'not a url', '']) expect(isYoutubeFlowUrl(url), url).toBe(false)
  })

  it('AC-7.3 (046) the page key ignores the tracking parameters YouTube adds while it plays, not the video', () => {
    expect(youtubePageKey(`https://www.youtube.com/watch?v=${ID}&t=5s&pp=x`)).toBe(youtubePageKey(`https://www.youtube.com/watch?v=${ID}`))
    expect(youtubePageKey('https://www.youtube.com/watch?v=ZZZZZZZZZZZ')).not.toBe(youtubePageKey(`https://www.youtube.com/watch?v=${ID}`))
    expect(youtubePageKey('nope')).toBe('')
  })

  it('AC-7.3 (046) "Ad" skips a result only as a label of its own: a title that starts with it is a video', () => {
    const result = (label: string, id: string) => node('listitem', '', {}, [node('link', 'x', { href: `https://www.youtube.com/watch?v=${id}`, id: 1 }), node('StaticText', label)])
    const tree = [node('main', '', {}, [result('Ad', 'AAAAAAAAAAA'), result('Ad Astra (2019)', 'BBBBBBBBBBB')])]
    expect(pickFirstVideo(tree)?.videoId).toBe('BBBBBBBBBBB')
  })
})
