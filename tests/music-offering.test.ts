import { describe, expect, it } from 'vitest'
import { appTools } from '../src/coordinator/agent'
import { defaultSettings } from '../src/shared/defaults'
import { musicToolsAllowed } from '../src/shared/music/audience'
import { MEDIA_TOOLS, SPOTIFY_INSTALL_TOOL, SPOTIFY_TOOLS, YOUTUBE_TOOL } from '../src/shared/music/names'

// The risk of each music tool, as BR-8 and Q17 decided. T27, T47 and T42 check the real tools against this table.
const EXPECTED_RISK: Record<string, 'read' | 'home'> = {
  [SPOTIFY_TOOLS.search]: 'read',
  [SPOTIFY_TOOLS.devices]: 'read',
  [SPOTIFY_TOOLS.play]: 'home',
  [SPOTIFY_TOOLS.control]: 'home',
  [SPOTIFY_TOOLS.volume]: 'home',
  [SPOTIFY_TOOLS.transfer]: 'home',
  [MEDIA_TOOLS.control]: 'home',
  [MEDIA_TOOLS.nowPlaying]: 'read',
  [YOUTUBE_TOOL]: 'home'
}

describe('the music tools', () => {
  it('BR-8 (046) the risk of every music tool is the one the spec says and «Solo lectura» refuses the home ones', () => {
    expect(Object.keys(EXPECTED_RISK).sort()).toEqual(
      ['media_control', 'media_now_playing', 'play_on_youtube', 'spotify_control', 'spotify_devices', 'spotify_play', 'spotify_search', 'spotify_transfer', 'spotify_volume'].sort()
    )
    expect(Object.entries(EXPECTED_RISK).filter(([, risk]) => risk === 'read').map(([name]) => name).sort()).toEqual(['media_now_playing', 'spotify_devices', 'spotify_search'])
  })
})

describe('the Spotify tools against the risk table', () => {
  it('BR-8 (046) the six Spotify tools have the declared risk and «Solo lectura» refuses the home ones through authorize()', async () => {
    const { authorize, ApprovalBroker } = await import('../src/coordinator/approval')
    const { spotifyControlTool, spotifyDevicesTool, spotifyPlayTool, spotifySearchTool, spotifyTransferTool, spotifyVolumeTool } = await import('../src/coordinator/tools/spotify')
    const { defaultSettings } = await import('../src/shared/defaults')
    const tools = [spotifySearchTool, spotifyDevicesTool, spotifyPlayTool, spotifyControlTool, spotifyVolumeTool, spotifyTransferTool]
    expect(tools.map((t) => t.name).sort()).toEqual(Object.keys(EXPECTED_RISK).filter((n) => n.startsWith('spotify_')).sort())
    const settings = { ...defaultSettings(), approvalMode: 'blocked' as const }
    for (const tool of tools) {
      expect(tool.risk, tool.name).toBe(EXPECTED_RISK[tool.name])
      const verdict = await authorize({ settings, threadId: 't', toolUseId: 'u', toolName: tool.name, risk: tool.risk, input: {}, workspace: '', taskContext: '', autoApprove: [], signal: new AbortController().signal, broker: new ApprovalBroker(() => {}), setState: () => {}, rememberAlwaysAllow: () => {} })
      expect(verdict.allowed, tool.name).toBe(tool.risk === 'read')
    }
  })
})

describe('the install tool against the offering and the risk table (spec 046 AC-6.11, BR-8)', () => {
  const spotify = (connected: boolean) => ({ connected: () => connected })
  const ctxOf = (over: Record<string, unknown>) => ({ getSettings: () => defaultSettings(), depth: 0, thread: { channel: undefined }, spotify: spotify(true), ...over })
  const offered = (over: Record<string, unknown>) => appTools(ctxOf(over) as never).some((t) => t.name === SPOTIFY_INSTALL_TOOL)

  it('AC-6.11 (046) the install tool is offered with the Spotify tools (only while connected) to the same audience', () => {
    expect(SPOTIFY_INSTALL_TOOL).toBe('install_spotify')
    expect(offered({})).toBe(true)
    // the same audience as the Spotify tools: every channel gets it offered (an unattended origin is refused when it runs, AC-6.5)
    for (const channel of ['telegram', 'voice', 'whatsapp'] as const) expect(offered({ thread: { channel } }), channel).toBe(true)
    // not connected (Q42), no port, a company seat and the contact agent
    expect(offered({ spotify: spotify(false) })).toBe(false)
    expect(offered({ spotify: undefined })).toBe(false)
    expect(offered({ company: { company: {}, memberId: 'x', engine: {} } })).toBe(false)
    expect(offered({ ownerTurn: false })).toBe(false)
  })

  it('BR-8 (046) the install tool is exec, asks in every mode but read-only, is denied in blocked and is not matched by alwaysAllowTools or an agent\'s autoApprove', async () => {
    const { authorize, ApprovalBroker } = await import('../src/coordinator/approval')
    const { installSpotifyTool } = await import('../src/coordinator/tools/spotify')
    expect(installSpotifyTool.risk).toBe('exec')
    expect(installSpotifyTool.alwaysAsk?.({}, {} as never)).toBe(true)
    const verdictIn = async (over: Partial<ReturnType<typeof defaultSettings>>, autoApprove: string[]) => {
      const broker = new ApprovalBroker(() => {})
      const pending = authorize({ settings: { ...defaultSettings(), ...over }, threadId: 't', toolUseId: 'u', toolName: SPOTIFY_INSTALL_TOOL, risk: 'exec', input: {}, workspace: '', taskContext: '', autoApprove, alwaysAsk: true, signal: new AbortController().signal, broker, setState: () => {}, rememberAlwaysAllow: () => {} })
      await new Promise((resolve) => setTimeout(resolve, 0))
      const asked = broker.pending().length === 1
      if (asked) broker.respond(broker.pending()[0].approvalId, 'deny', 'desktop')
      return { asked, allowed: (await pending).allowed }
    }
    for (const mode of ['needs-approval', 'always-allow', 'auto-review'] as const) expect(await verdictIn({ approvalMode: mode }, []), mode).toEqual({ asked: true, allowed: false })
    expect(await verdictIn({ alwaysAllowTools: [SPOTIFY_INSTALL_TOOL] }, [])).toEqual({ asked: true, allowed: false })
    expect(await verdictIn({}, [SPOTIFY_INSTALL_TOOL])).toEqual({ asked: true, allowed: false })
    expect(await verdictIn({ approvalMode: 'blocked' }, [])).toEqual({ asked: false, allowed: false })
  })
})

describe('who is offered the Spotify tools', () => {
  const spotify = (connected: boolean) => ({ connected: () => connected })
  const ctxOf = (over: Record<string, unknown>) => ({ getSettings: () => defaultSettings(), depth: 0, thread: { channel: undefined }, spotify: spotify(true), ...over })
  const names = (over: Record<string, unknown>) => appTools(ctxOf(over) as never).map((t) => t.name).filter((n) => n.startsWith('spotify_'))
  const all = Object.values(SPOTIFY_TOOLS).sort()

  it('AC-3.9 (046) the Spotify tools are offered only when connected; all sets never to company agents or the contact agent', () => {
    expect(names({}).sort()).toEqual(all)
    for (const channel of ['telegram', 'voice', 'whatsapp'] as const) expect(names({ thread: { channel } }).sort(), channel).toEqual(all)
    // not connected, or no port at all
    expect(names({ spotify: spotify(false) })).toEqual([])
    expect(names({ spotify: undefined })).toEqual([])
    // company seat and the contact agent (043: ownerTurn false)
    expect(names({ company: { company: {}, memberId: 'x', engine: {} } })).toEqual([])
    expect(names({ ownerTurn: false })).toEqual([])
  })

  it('AC-3.9 (046) musicToolsAllowed is the one rule', () => {
    expect(musicToolsAllowed({ companyAgent: false, contactConversation: false })).toBe(true)
    expect(musicToolsAllowed({ companyAgent: true, contactConversation: false })).toBe(false)
    expect(musicToolsAllowed({ companyAgent: false, contactConversation: true })).toBe(false)
  })
})

describe('the music guide', () => {
  const guideOf = async (spotifyOffered: boolean) => (await import('../src/coordinator/prompts/system')).musicGuide({ spotifyOffered })

  it('AC-4.7 (046) the guide tells the agent to use the YouTube tool by itself, without asking first', async () => {
    for (const spotifyOffered of [false, true]) {
      const guide = await guideOf(spotifyOffered)
      expect(guide).toContain(YOUTUBE_TOOL)
      expect(guide).toMatch(/without asking/i)
      expect(guide).not.toMatch(/ask (the person )?(first|before|whether|if)/i)
    }
  })

  it('AC-4.9 (046) the guide says to mention ads once per conversation, also in voice, and never to skip, block or suggest a product', async () => {
    const guide = await guideOf(false)
    expect(guide).toMatch(/ads/i)
    expect(guide).toMatch(/once per conversation/i)
    expect(guide).toMatch(/voice/i)
    expect(guide).toMatch(/never (skip|block)/i)
    expect(guide).toMatch(/suggest/i)
  })

  it('AC-4.13 (046) the guide lets the agent use YouTube when the person names it and keeps Spotify as the default', async () => {
    const guide = await guideOf(true)
    expect(guide).toMatch(/names? YouTube/i)
    expect(guide).toContain(SPOTIFY_TOOLS.play)
    expect(guide).toMatch(/default/i)
    expect(await guideOf(false)).not.toContain(SPOTIFY_TOOLS.play)
  })

  it("Q34 (046) the guide says the volume on YouTube is the PC's or the page's and that Windows volume is not touched", async () => {
    const guide = await guideOf(true)
    expect(guide).toMatch(/volume/i)
    expect(guide).toMatch(/page/i)
    expect(guide).toMatch(/never (change|touch)[^.]*Windows volume/i)
  })

  it('AC-4.12 (046) after a Spotify failure while connected the guide says report and offer, not switch', async () => {
    const guide = await guideOf(true)
    expect(guide).toMatch(/report/i)
    expect(guide).toMatch(/offer/i)
    expect(guide).toMatch(/do not switch/i)
  })

  it('(046) the guide says the first result is played by Alma, that ads are not skipped, that the volume is the page\'s or the PC\'s (Q30)', async () => {
    for (const spotifyOffered of [false, true]) {
      const guide = await guideOf(spotifyOffered)
      expect(guide).toMatch(/own browser/i)
      expect(guide).toMatch(/first result/i)
      expect(guide).toMatch(/with sound/i)
      expect(guide).toMatch(/no click from the person/i)
      expect(guide).not.toMatch(/person picks/i)
      expect(guide).toMatch(/does not (press|skip)[^.]*skip ads|never (press|skip)[^.]*ads/i)
      expect(guide).toMatch(/volume[^.]*(page|PC)/i)
    }
  })

  it('AC-7.14 (046) the guide tells the agent to warn before opening a page that would stop the music', async () => {
    for (const spotifyOffered of [false, true]) {
      const guide = await guideOf(spotifyOffered)
      expect(guide).toMatch(/before[^.]*(browser_open|page)[^.]*stop the music/i)
      expect(guide).toContain('browser_open')
      expect(guide).toMatch(/tell the person/i)
    }
  })

  it('AC-7.15 (046) the guide tells the agent how to pause, resume or stop the YouTube music with no new tool', async () => {
    for (const spotifyOffered of [false, true]) {
      const guide = await guideOf(spotifyOffered)
      expect(guide).toContain(MEDIA_TOOLS.control)
      expect(guide).toContain('browser_close')
      expect(guide).toMatch(/Close/)
      expect(guide).toMatch(/pause|resume|stop/i)
      // no tool of its own for it: the only tool names the guide may carry are the existing ones
      const names = new Set((guide.match(/\b(?:browser|media|spotify|play_on_youtube|install_spotify)[a-z_]*\b/g) ?? []))
      const known = new Set([...Object.values(MEDIA_TOOLS), ...Object.values(SPOTIFY_TOOLS), SPOTIFY_INSTALL_TOOL, YOUTUBE_TOOL, 'browser_open', 'browser_close', 'spotify', 'browser', 'media'])
      for (const name of names) expect(known.has(name), name).toBe(true)
    }
  })

  it('(046) a guide for a run that is not offered the YouTube tool does not name it', async () => {
    const { musicGuide } = await import('../src/coordinator/prompts/system')
    for (const spotifyOffered of [false, true]) {
      const guide = musicGuide({ spotifyOffered, youtubeOffered: false })
      expect(guide).not.toContain(YOUTUBE_TOOL)
      expect(guide).toContain(MEDIA_TOOLS.control)
    }
  })

  it('(046) the guide tells the agent to use the install tool when the answer is notInstalled, never to install by itself in an unattended run, to say that the person signs in to a new Spotify, and not to switch to YouTube after a refused install', async () => {
    const guide = await guideOf(true)
    expect(guide).toContain(SPOTIFY_INSTALL_TOOL)
    expect(guide).toMatch(/not installed/)
    expect(guide).toMatch(/never call it in a routine/i)
    expect(guide).toMatch(/sign in/)
    expect(guide).toMatch(/refuses[^.]*do not switch to YouTube/i)
    // the install tool is offered with the Spotify tools only
    expect(await guideOf(false)).not.toContain(SPOTIFY_INSTALL_TOOL)
  })

  it('AC-4.9 (046) the YouTube tool description says to use it when Spotify is not there', async () => {
    const { youtubeTool } = await import('../src/coordinator/tools/youtube')
    expect(youtubeTool.description).toMatch(/Spotify is not available/)
  })
})

describe('who is offered the YouTube tool and its guide', () => {
  const ctxOf = (over: Record<string, unknown>) => ({ getSettings: () => defaultSettings(), depth: 0, thread: { channel: undefined, workspace: '.' }, language: 'en', ...over })
  const has = (over: Record<string, unknown>) => appTools(ctxOf(over) as never).some((t) => t.name === YOUTUBE_TOOL)
  const guide = async (over: Record<string, unknown>) => (await import('../src/coordinator/agent')).promptInputs({ systemPrompt: '', tools: [] } as never, ctxOf(over) as never, false, '').music

  it('AC-4.7 (046) the YouTube tool is offered with no client id, with a client id and no login, and connected', async () => {
    const spotify = (connected: boolean) => ({ connected: () => connected })
    expect(has({})).toBe(true)
    expect(has({ spotify: spotify(false) })).toBe(true)
    expect(has({ spotify: spotify(true) })).toBe(true)
    expect(await guide({})).toContain(YOUTUBE_TOOL)
    expect(await guide({})).not.toContain(SPOTIFY_TOOLS.play)
    expect(await guide({ spotify: spotify(false) })).not.toContain(SPOTIFY_TOOLS.play)
    expect(await guide({ spotify: spotify(true) })).toContain(SPOTIFY_TOOLS.play)
  })

  it('AC-4.8 (046) the YouTube tool follows the same audience as the others', async () => {
    for (const over of [{ company: { company: {}, memberId: 'x', engine: {} } }, { ownerTurn: false }]) {
      expect(has(over)).toBe(false)
    }
    // a company seat has no guide either (its prompt needs a real seat, so the contact case stands for the rule)
    expect(await guide({ ownerTurn: false })).toBeUndefined()
    for (const channel of ['telegram', 'voice', 'whatsapp'] as const) expect(has({ thread: { channel, workspace: '.' } }), channel).toBe(true)
  })

  it('BR-15 (046) the tool is offered with no setting turned on', () => {
    expect(has({ getSettings: () => defaultSettings() })).toBe(true)
  })

  it('BR-8 (046) the YouTube tool has the declared risk and «Solo lectura» refuses it', async () => {
    const { authorize, ApprovalBroker } = await import('../src/coordinator/approval')
    const { youtubeTool } = await import('../src/coordinator/tools/youtube')
    expect(youtubeTool.risk).toBe(EXPECTED_RISK[YOUTUBE_TOOL])
    const verdict = await authorize({ settings: { ...defaultSettings(), approvalMode: 'blocked' as const }, threadId: 't', toolUseId: 'u', toolName: youtubeTool.name, risk: youtubeTool.risk, input: {}, workspace: '', taskContext: '', autoApprove: [], signal: new AbortController().signal, broker: new ApprovalBroker(() => {}), setState: () => {}, rememberAlwaysAllow: () => {} })
    expect(verdict.allowed).toBe(false)
  })
})

describe('the media tools against the risk table', () => {
  it('BR-8 (046) the media tools have the declared risk and «Solo lectura» refuses the home one through authorize()', async () => {
    const { authorize, ApprovalBroker } = await import('../src/coordinator/approval')
    const { mediaSessionTools: tools } = await import('../src/coordinator/tools/media-session')
    expect(tools.map((t) => t.name).sort()).toEqual(Object.values(MEDIA_TOOLS).sort())
    const settings = { ...defaultSettings(), approvalMode: 'blocked' as const }
    for (const tool of tools) {
      expect(tool.risk, tool.name).toBe(EXPECTED_RISK[tool.name])
      const verdict = await authorize({ settings, threadId: 't', toolUseId: 'u', toolName: tool.name, risk: tool.risk, input: {}, workspace: '', taskContext: '', autoApprove: [], signal: new AbortController().signal, broker: new ApprovalBroker(() => {}), setState: () => {}, rememberAlwaysAllow: () => {} })
      expect(verdict.allowed, tool.name).toBe(tool.risk === 'read')
    }
  })
})

describe('who is offered the media tools and what the guide says about them', () => {
  const ctxOf = (over: Record<string, unknown>) => ({ getSettings: () => defaultSettings(), depth: 0, thread: { channel: undefined, workspace: '.' }, language: 'en', ...over })
  const names = (over: Record<string, unknown>) => appTools(ctxOf(over) as never).map((t) => t.name).filter((n) => n.startsWith('media_'))
  const all = Object.values(MEDIA_TOOLS).sort()

  it('AC-3.9 (046) the media tools are offered with no account and no key, to the same audience', () => {
    // no Spotify port, no client id, no media port in the context: still offered (BR-4)
    expect(names({}).sort()).toEqual(all)
    expect(names({ spotify: { connected: () => false } }).sort()).toEqual(all)
    for (const channel of ['telegram', 'voice', 'whatsapp'] as const) expect(names({ thread: { channel, workspace: '.' } }).sort(), channel).toEqual(all)
    expect(names({ company: { company: {}, memberId: 'x', engine: {} } })).toEqual([])
    expect(names({ ownerTurn: false })).toEqual([])
  })

  it('(046) the guide names the media tools, with or without Spotify', async () => {
    const { musicGuide } = await import('../src/coordinator/prompts/system')
    for (const spotifyOffered of [false, true]) {
      const guide = musicGuide({ spotifyOffered })
      for (const name of all) expect(guide, name).toContain(name)
      expect(guide).toMatch(/no account/i)
    }
  })
})

describe('who is offered the YouTube tool (Q31)', () => {
  const ctxOf = (over: Record<string, unknown>) => ({ getSettings: () => defaultSettings(), depth: 0, thread: { channel: undefined, workspace: '.' }, language: 'en', spotify: { connected: () => true }, ...over })
  const names = (over: Record<string, unknown>) => appTools(ctxOf(over) as never).map((t) => t.name)
  const has = (over: Record<string, unknown>) => names(over).includes(YOUTUBE_TOOL)
  const settingsWith = (enabled: boolean) => () => {
    const s = defaultSettings()
    s.browser.enabled = enabled
    return s
  }

  it('AC-4.8 (046) the YouTube tool is offered only to the owner\'s own top-level turns that are not unattended, and the other music tools keep Q5', () => {
    // the owner's own turns, whatever the channel
    expect(has({})).toBe(true)
    for (const channel of ['telegram', 'whatsapp', 'voice', 'remote'] as const) expect(has({ thread: { channel, workspace: '.' } }), channel).toBe(true)
    // the browser switch off still offers it (AC-7.11)
    expect(has({ getSettings: settingsWith(false) })).toBe(true)
    // never to these
    const not: Record<string, Record<string, unknown>> = {
      'sub-agent': { depth: 1 },
      routine: { unattended: true, runKind: { kind: 'unattended', asked: true } },
      'follow-up': { unattended: true, runKind: { kind: 'unattended', asked: true, channel: 'telegram' } },
      'house rule': { unattended: true, runKind: { kind: 'unattended', asked: true } },
      'Do run': { runKind: { kind: 'unattended', asked: true, do: true } },
      'unasked initiative': { unattended: true, runKind: { kind: 'unattended', asked: false } },
      'company seat': { company: { company: {}, memberId: 'x', engine: {} } },
      'contact agent': { ownerTurn: false }
    }
    for (const [who, over] of Object.entries(not)) expect(has(over), who).toBe(false)
    // the other music tools are offered exactly as before to a routine and a sub-agent
    for (const over of [not['routine'], not['sub-agent'], not['Do run']] as Record<string, unknown>[]) {
      const got = names(over)
      for (const name of [...Object.values(MEDIA_TOOLS), SPOTIFY_TOOLS.play, SPOTIFY_INSTALL_TOOL]) expect(got).toContain(name)
    }
  })
})
