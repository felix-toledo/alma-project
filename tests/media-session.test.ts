import { describe, expect, it, vi } from 'vitest'
import { createMediaSessionPort, WINRT_SCRIPT, type PowerShellRun } from '../src/coordinator/media/powershell'
import { chooseSession, parseSessions } from '../src/coordinator/media/session'
import type { ToolError } from '../src/coordinator/tools/types'

const can = { play: true, pause: true, toggle: true, next: true, previous: true }
const raw = (over: Record<string, unknown> = {}) => ({ appId: 'Spotify.exe', app: 'Spotify', title: 'Song', artist: 'Artist', album: 'Album', status: 'playing', current: true, can, ...over })

describe('the media session output (spec 046)', () => {
  it('(046) parseSessions validates the script\'s JSON and cuts every text at 200 characters; malformed or oversized output throws', () => {
    const [one] = parseSessions(JSON.stringify({ sessions: [raw({ title: 'x'.repeat(5000), album: undefined })] }))
    expect(one.title).toHaveLength(200)
    expect(one.album).toBeUndefined()
    expect(one.status).toBe('playing')
    expect(parseSessions(JSON.stringify({ sessions: [] }))).toEqual([])
    for (const bad of ['', 'not json', '{}', JSON.stringify({ sessions: [raw({ status: 'exploding' })] }), JSON.stringify({ sessions: [raw({ can: { play: true } })] }), JSON.stringify({ sessions: [{ app: 'x' }] }), JSON.stringify({ sessions: 'x' })]) {
      expect(() => parseSessions(bad), bad).toThrow()
    }
    expect(() => parseSessions(`${JSON.stringify({ sessions: [] })}${' '.repeat(200_000)}`)).toThrow()
    expect(() => parseSessions(JSON.stringify({ sessions: Array.from({ length: 51 }, () => raw()) }))).toThrow()
  })
})

describe('choosing a session (spec 046)', () => {
  const sess = (app: string, current = false) => ({ ...(raw({ app, appId: `${app}.exe`, current }) as object), can }) as never
  const list = [sess('Spotify'), sess('M\u00fasica Chrome', true), sess('VLC')]

  it('AC-1.5 (046) chooseSession picks the current one, the named app, or lists the apps', () => {
    expect(chooseSession(list)).toMatchObject({ kind: 'one', session: { app: 'M\u00fasica Chrome' } })
    // no current flag: the first one
    expect(chooseSession([sess('Spotify'), sess('VLC')])).toMatchObject({ kind: 'one', session: { app: 'Spotify' } })
    // several current flags: the first current one
    expect(chooseSession([sess('A'), sess('B', true), sess('C', true)])).toMatchObject({ session: { app: 'B' } })
    // the name: case, accents and extra spaces folded, a part of the name is enough
    expect(chooseSession(list, '  vlc ')).toMatchObject({ kind: 'one', session: { app: 'VLC' } })
    expect(chooseSession(list, 'musica')).toMatchObject({ kind: 'one', session: { app: 'M\u00fasica Chrome' } })
    // unknown or too long: the list of apps
    expect(chooseSession(list, 'Winamp')).toEqual({ kind: 'noSuchApp', apps: ['Spotify', 'M\u00fasica Chrome', 'VLC'] })
    expect(chooseSession(list, 'x'.repeat(81))).toMatchObject({ kind: 'noSuchApp' })
    // empty list
    expect(chooseSession([])).toEqual({ kind: 'none' })
    expect(chooseSession([], 'VLC')).toEqual({ kind: 'none' })
  })
})

describe('the PowerShell port (spec 046)', () => {
  const ok = (sessions: unknown[] = [], result?: string) => ({ code: 0, stdout: JSON.stringify({ ...(result ? { result } : {}), sessions }) })
  const port = (exec: PowerShellRun['exec'], platform = 'win32') => createMediaSessionPort({ run: { exec }, platform })
  const failedKey = async (p: Promise<unknown>) => ((await p.catch((e) => e)) as ToolError).text?.key

  it('AC-1.6 (046) a failing or hanging PowerShell fails within 5 s and nothing else runs', async () => {
    const signal = new AbortController().signal
    for (const reply of [{ code: 1, stdout: '' }, { code: 0, stdout: '' }, { code: 0, stdout: 'garbage' }]) {
      const exec = vi.fn(async () => reply)
      expect(await failedKey(port(exec).sessions(signal)), JSON.stringify(reply)).toBe('tool.media.failed')
      expect(exec).toHaveBeenCalledTimes(1)
    }
    // a run that throws
    expect(await failedKey(port(async () => { throw new Error('boom') }).send('a', 'pause', signal))).toBe('tool.media.failed')
    // a run that never answers: the port gives up at 5 s by itself
    vi.useFakeTimers()
    try {
      const exec = vi.fn((..._a: Parameters<PowerShellRun['exec']>) => new Promise<never>(() => undefined))
      const pending = failedKey(port(exec).sessions(signal))
      await vi.advanceTimersByTimeAsync(4999)
      expect(exec).toHaveBeenCalledTimes(1)
      await vi.advanceTimersByTimeAsync(2)
      expect(await pending).toBe('tool.media.failed')
      expect(exec.mock.calls[0][2].timeoutMs).toBe(5000)
    } finally {
      vi.useRealTimers()
    }
    // an aborted run
    const stopped = new AbortController()
    stopped.abort()
    const exec = vi.fn(async () => ok())
    await expect(port(exec).sessions(stopped.signal)).rejects.toThrow()
    expect(exec).not.toHaveBeenCalled()
    // off Windows nothing runs
    const other = vi.fn(async () => ok())
    expect(await failedKey(port(other, 'linux').sessions(signal))).toBe('tool.media.failed')
    expect(other).not.toHaveBeenCalled()
  })

  it('BR-4 (046) the script text never depends on the input and the inputs travel as environment variables', async () => {
    const signal = new AbortController().signal
    const seen: Array<{ file: string; args: string[]; env: Record<string, string> }> = []
    const exec: PowerShellRun['exec'] = async (file, args, opts) => {
      seen.push({ file, args, env: opts.env })
      return ok([], 'ok')
    }
    const hostile = ['Spotify"; calc; "', '$(Remove-Item -Recurse C:\\)', '`n`r`0 ; whoami', "it's\nnew line", '\u00e1\u00e9 \u{1f3b5}']
    for (const appId of hostile) await port(exec).send(appId, 'pause', signal)
    await port(exec).sessions(signal)
    expect(seen).toHaveLength(hostile.length + 1)
    for (const call of seen) {
      expect(call.file).toBe('powershell.exe')
      expect(call.args.slice(0, 3)).toEqual(['-NoProfile', '-NonInteractive', '-EncodedCommand'])
      expect(call.args).toHaveLength(4)
      expect(Buffer.from(call.args[3], 'base64').toString('utf16le')).toBe(WINRT_SCRIPT)
    }
    expect(new Set(seen.map((c) => c.args[3])).size).toBe(1)
    hostile.forEach((appId, i) => expect(seen[i].env).toEqual({ ALMA_MEDIA_MODE: 'send', ALMA_MEDIA_APP: appId, ALMA_MEDIA_COMMAND: 'pause' }))
    expect(seen.at(-1)?.env).toEqual({ ALMA_MEDIA_MODE: 'list' })
    expect(WINRT_SCRIPT).not.toMatch(/Invoke-Expression|iex |\bhttps?:/i)
  })
})
