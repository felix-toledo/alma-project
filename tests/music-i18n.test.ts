import { describe, expect, it } from 'vitest'
import { en } from '../src/shared/i18n/en'
import { music as musicEn } from '../src/shared/i18n/en/music'
import { es } from '../src/shared/i18n/es'
import { music as musicEs } from '../src/shared/i18n/es/music'
import { translate } from '../src/shared/i18n/messages'
import { SPOTIFY_INSTALL_TOOL, YOUTUBE_TOOL } from '../src/shared/music/names'

const placeholders = (text: string): string[] => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort()
const say = (language: 'es' | 'en', key: keyof typeof musicEn): string => (translate as (language: string, key: string, params: object) => string)(language, key, { youtube: YOUTUBE_TOOL, install: SPOTIFY_INSTALL_TOOL })

describe('the music texts (spec 046)', () => {
  it('(046) every music key exists in es and en, with the same placeholders, and both files are registered', () => {
    expect(Object.keys(musicEs).sort()).toEqual(Object.keys(musicEn).sort())
    for (const key of Object.keys(musicEn) as Array<keyof typeof musicEn>) {
      expect(es[key as keyof typeof es], key).toBe(musicEs[key])
      expect(en[key as keyof typeof en], key).toBe(musicEn[key])
      expect(placeholders(musicEs[key]), key).toEqual(placeholders(musicEn[key]))
    }
  })

  it('AC-2.7 (046) the premium text says each person needs Premium, that the media controls still work and names the YouTube tool', () => {
    expect(say('en', 'tool.spotify.premiumRequired')).toMatch(/each person needs their own Premium/)
    expect(say('es', 'tool.spotify.premiumRequired')).toMatch(/cada persona necesita su propia cuenta Premium/)
    for (const language of ['es', 'en'] as const) {
      const text = say(language, 'tool.spotify.premiumRequired')
      expect(text, language).toContain('media_control')
      expect(text, language).toContain(YOUTUBE_TOOL)
    }
  })

  it('AC-4.12 (046) the texts of noDevice, notAllowed, relogin, unreachable, busy, launchTimeout and launchFailed do not name the YouTube tool', () => {
    for (const key of ['tool.spotify.noDevice', 'tool.spotify.notAllowed', 'tool.spotify.relogin', 'tool.spotify.unreachable', 'tool.spotify.busy', 'tool.spotify.launchTimeout', 'tool.spotify.launchFailed'] as const) {
      for (const language of ['es', 'en'] as const) expect(say(language, key), `${key} ${language}`).not.toMatch(/youtube|\{youtube\}/i)
    }
  })

  it('(046) every key added on 2026-12-21 exists in es and en, the launch timeout text mentions signing in and the launch failed text does not name the install tool (Q43)', () => {
    for (const key of ['tool.spotify.opened', 'tool.spotify.launchTimeout', 'tool.spotify.launchFailed', 'tool.spotify.notInstalled'] as const) {
      expect(musicEn[key], key).toBeTruthy()
      expect(musicEs[key], key).toBeTruthy()
    }
    expect(say('en', 'tool.spotify.launchTimeout')).toMatch(/sign in/i)
    expect(say('es', 'tool.spotify.launchTimeout')).toMatch(/inici/i)
    for (const language of ['es', 'en'] as const) {
      expect(say(language, 'tool.spotify.launchFailed'), language).not.toContain(SPOTIFY_INSTALL_TOOL)
      expect(say(language, 'tool.spotify.notInstalled'), language).toContain(SPOTIFY_INSTALL_TOOL)
      expect(say(language, 'tool.spotify.notInstalled'), language).not.toMatch(/youtube/i)
    }
  })

  it('(046) the YouTube played and cannot-play texts exist in es and en, hold the title as data and the fallback ones never say it plays', () => {
    const reasons = ['blocked-site', 'no-result', 'unavailable', 'signin', 'check', 'consent', 'timeout', 'browser-off', 'other'] as const
    const keys = ['tool.youtube.playing', 'tool.youtube.startedUnconfirmed', ...reasons.map((r) => `tool.youtube.cannotPlay.${r}` as const)] as Array<keyof typeof musicEn>
    for (const key of keys) {
      expect(musicEn[key], key).toBeTruthy()
      expect(musicEs[key], key).toBeTruthy()
    }
    for (const language of ['es', 'en'] as const) {
      for (const key of ['tool.youtube.playing', 'tool.youtube.startedUnconfirmed'] as const) {
        const text = (translate as (language: string, key: string, params: object) => string)(language, key, { title: 'T' })
        expect(text, `${key} ${language}`).toMatch(/<data>\nT\n<\/data>/)
      }
      for (const reason of reasons) expect(say(language, `tool.youtube.cannotPlay.${reason}`), `${reason} ${language}`).not.toMatch(/\b(playing|reproduciendo)\b/i)
    }
    expect(say('en', 'tool.youtube.startedUnconfirmed')).toMatch(/could not confirm/)
  })

  it('(046) the install texts exist in es and en, never name the YouTube tool, and installed sends the agent back to spotify_play and the person to sign in', () => {
    const keys = ['tool.spotify.installed', 'tool.spotify.alreadyInstalled', 'tool.spotify.installNeedsPc', 'tool.spotify.noWinget', 'tool.spotify.installNote', ...(['offline', 'not-found', 'blocked', 'cancelled', 'timeout', 'other'] as const).map((r) => `tool.spotify.installFailed.${r}` as const)] as Array<keyof typeof musicEn>
    for (const key of keys) {
      expect(musicEn[key], key).toBeTruthy()
      expect(musicEs[key], key).toBeTruthy()
      for (const language of ['es', 'en'] as const) expect(say(language, key), `${key} ${language}`).not.toMatch(/youtube|\{youtube\}/i)
    }
    for (const language of ['es', 'en'] as const) expect(say(language, 'tool.spotify.installed')).toContain('spotify_play')
    expect(say('en', 'tool.spotify.installed')).toMatch(/sign in/)
    expect(say('es', 'tool.spotify.installed')).toMatch(/inicie sesión/)
    expect(say('en', 'tool.spotify.installNeedsPc')).toMatch(/desktop chat/)
  })

  it('AC-2.6 (046) the notConnected text mentions the Spotify account page', () => {
    expect(say('en', 'tool.spotify.notConnected')).toMatch(/Spotify account page/)
    expect(say('es', 'tool.spotify.notConnected')).toMatch(/página de su cuenta de Spotify/)
  })

  it('AC-3.5 (046) the noVolume text says an unknown level cannot be worked out and an exact level may still work', () => {
    expect(say('en', 'tool.spotify.noVolume')).toMatch(/current level is unknown/)
    expect(say('es', 'tool.spotify.noVolume')).toMatch(/no se conoce su nivel actual/)
  })

  it('AC-1.3 (046) tool.media.noSession reads as the spec says and every tool.media key exists in es and en', () => {
    expect(say('en', 'tool.media.noSession')).toBe('Nothing is playing on this PC.')
    const keys = Object.keys(musicEn).filter((k) => k.startsWith('tool.media.')).sort()
    expect(keys).toEqual(['tool.media.done', 'tool.media.failed', 'tool.media.noSession', 'tool.media.noSuchApp', 'tool.media.nowPlaying', 'tool.media.unsupported'])
    for (const key of keys) expect(Object.keys(musicEs), key).toContain(key)
  })
})

describe('Spotify-supplied names are framed as external data (BR-5)', () => {
  it('AC-3.3 (046) started, transferred and the three device answers put the name inside a data frame, in both languages', () => {
    const params = { name: 'NAME', device: 'NAME', devices: 'NAME' }
    for (const key of ['tool.spotify.started', 'tool.spotify.transferred', 'tool.spotify.noDevice', 'tool.spotify.severalDevices', 'tool.spotify.noSuchDevice'] as const) {
      for (const language of ['es', 'en'] as const) {
        const text = (translate as (language: string, key: string, params: object) => string)(language, key, { ...params, youtube: YOUTUBE_TOOL })
        expect(text, `${key} ${language}`).toMatch(/<data>[\s\S]*NAME[\s\S]*<\/data>/)
      }
    }
  })
})
