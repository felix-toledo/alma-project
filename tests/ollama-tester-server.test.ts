// Independent requirement checks for spec 061 against the managed server (fakes from tests/support/ollama-fakes.ts).
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { OllamaServer } from '../src/coordinator/ollama/server'
import { ProviderConfigError } from '../src/coordinator/providers/types'
import { PINNED } from '../src/shared/ollama/artifact'
import { GIB, OLLAMA_IDLE_STOP_MINUTES, OLLAMA_START_TIMEOUT_SECONDS } from '../src/shared/ollama/constants'
import { OLLAMA_PROGRAM_DISK_NEED } from '../src/shared/ollama/requirements'
import type { PullEvent } from '../src/shared/ollama/progress'
import { EXE, harness, OLLAMA_DIR, PROGRAM } from './support/ollama-fakes'

const MIN = 60_000
const fresh = (over: Parameters<typeof harness>[0] = {}) => {
  const h = harness(over)
  const server = new OllamaServer(h.deps)
  server.reconcile()
  return { h, server }
}
const installed = (over: Parameters<typeof harness>[0] = {}, version?: string) => {
  const h = harness(over)
  h.installProgram(version)
  const server = new OllamaServer(h.deps)
  server.reconcile()
  return { h, server }
}
const pulls = (h: ReturnType<typeof harness>): Array<PullEvent | null> => h.messages.flatMap((m) => (m.type === 'ollama.pull' ? [m.pull] : []))
const ndjson = (lines: unknown[], end = true): Response => {
  const enc = new TextEncoder()
  return new Response(new ReadableStream({ start(c) { for (const l of lines) c.enqueue(enc.encode(`${JSON.stringify(l)}\n`)); if (end) c.close() } }), { status: 200 })
}

describe('US-1 install path', () => {
  it('AC-1.2 declined: nothing downloaded, nothing written, card unchanged (AC-1.3)', async () => {
    const { h, server } = fresh({ confirm: false })
    await server.install()
    expect(h.confirms).toHaveLength(1)
    expect(h.downloads).toEqual([])
    expect(h.files.tree.size).toBe(0)
    expect(h.files.folders.size).toBe(0)
    expect(h.spawns).toEqual([])
    expect(server.status().state).toBe('not-installed')
    expect(h.patches).toEqual([])
  })

  it('AC-1.2 the dialog gets the size read from the release, and install ends running', async () => {
    const { h, server } = fresh({ assetSize: 1_234_567_890 })
    await server.install()
    expect(h.confirms[0]).toMatchObject({ action: 'ollama.confirm', kind: 'install', arch: 'x64', bytes: 1_234_567_890 })
    expect(h.downloads).toEqual([`https://github.com/ollama/ollama/releases/download/v${PINNED.x64.version}/ollama-windows-amd64.zip`])
    expect(server.status().state).toBe('running')
  })

  it('AC-1.2 size unreadable (offline, asset missing, release 5xx): no dialog, no download, state error', async () => {
    for (const over of [{ releaseFails: true }, { assetSize: null }, { assetSize: 0 }] as const) {
      const { h, server } = fresh(over)
      await server.install()
      expect(h.confirms, JSON.stringify(over)).toEqual([])
      expect(h.downloads).toEqual([])
      expect(h.spawns).toEqual([])
      expect(server.status()).toMatchObject({ state: 'error' })
      expect(server.status().error).toBeTruthy()
      expect(server.buttons().retry).toBe(true)
    }
  })

  it('AC-1.4 a download that fails midway ends in error, deletes the partial files, runs nothing', async () => {
    const { h, server } = fresh({ downloadError: new TypeError('fetch failed') })
    await server.install()
    expect(server.status().state).toBe('error')
    expect(server.status().error).toBeTruthy()
    expect(h.spawns).toEqual([])
    expect(h.files.exists(join(OLLAMA_DIR, 'downloads'))).toBe(false)
    expect(h.files.exists(EXE)).toBe(false)
    expect(h.settings.ollama.installed).toBe(false)
  })

  it('AC-1.4 retry after an error works', async () => {
    const { h, server } = fresh({ downloadError: new TypeError('fetch failed') })
    await server.install()
    h.config.downloadError = null
    await server.install()
    expect(server.status().state).toBe('running')
  })

  it('AC-1.5 a zip with the wrong SHA-256 is never unpacked or run and is deleted', async () => {
    const { h, server } = fresh({ zipSha: 'f'.repeat(64) })
    let unzipped = false
    const original = h.deps.unzip
    h.deps.unzip = async (...args) => { unzipped = true; return original(...args) }
    await server.install()
    expect(unzipped).toBe(false)
    expect(h.spawns).toEqual([])
    expect(h.files.exists(join(OLLAMA_DIR, 'downloads'))).toBe(false)
    expect(h.files.exists(EXE)).toBe(false)
    expect(server.status()).toMatchObject({ state: 'error', failure: 'untrusted' })
    expect(server.status().error).toMatch(/could not be trusted/)
  })

  it('AC-1.5 an executable with the wrong hash or the wrong signer is never run', async () => {
    for (const over of [{ exeSha: 'a'.repeat(64) }, { signature: { valid: true, subject: 'CN=Mallory' } }, { signature: { valid: false, subject: 'CN=Ollama Inc.' } }] as const) {
      const { h, server } = fresh(over)
      await server.install()
      expect(h.spawns, JSON.stringify(over)).toEqual([])
      expect(h.files.exists(EXE)).toBe(false)
      expect(server.status().failure).toBe('untrusted')
    }
  })

  it('AC-1.5 / BR-3 an UNSIGNED executable whose hash matches is not a failure ("an unsigned executable is not a failure")', async () => {
    const { h, server } = fresh({ signature: { valid: false, subject: '' } })
    await server.install()
    expect(server.status().state, 'spec: the hash alone is enough when the executable is unsigned').toBe('running')
    expect(h.spawns).toHaveLength(1)
  })

  it('AC-1.6 cancel during the download: aborted, back to not-installed, partial files removed', async () => {
    let seen: AbortSignal | undefined
    const { h, server } = fresh({
      downloadHook: (signal) => new Promise((_, reject) => { seen = signal; signal.addEventListener('abort', () => reject(new Error('aborted'))) })
    })
    const running = server.install()
    for (let i = 0; i < 50; i++) await Promise.resolve()
    expect(server.status().state).toBe('installing')
    server.cancel()
    await running
    expect(seen?.aborted).toBe(true)
    expect(server.status().state).toBe('not-installed')
    expect(h.files.exists(join(OLLAMA_DIR, 'downloads'))).toBe(false)
    expect(h.spawns).toEqual([])
  })

  it('AC-1.6 / AC-2.4 quitting during an install aborts it', async () => {
    const { h, server } = fresh({ downloadHook: (signal) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('aborted')))) })
    const running = server.install()
    for (let i = 0; i < 50; i++) await Promise.resolve()
    await server.shutdown()
    await running
    expect(server.status().state).toBe('not-installed')
    expect(h.spawns).toEqual([])
  })

  it('AC-1.2 two clicks make one download', async () => {
    const { h, server } = fresh({ downloadHook: () => new Promise((r) => setTimeout(r, 5)) })
    await Promise.all([server.install(), server.install()])
    expect(h.downloads).toHaveLength(1)
    expect(h.confirms).toHaveLength(1)
  })

  it('AC-1.7 unsupported architecture: no install is offered and an install call downloads nothing', async () => {
    const { h, server } = fresh({ arch: 'ia32' })
    expect(server.buttons().install).toBe(false)
    expect(server.status().machine.blockers).toEqual([{ kind: 'arch' }])
    await server.install()
    expect(h.downloads).toEqual([])
    expect(h.confirms).toEqual([])
  })

  it('AC-1.7 ARM64 is not blocked and gets the ARM64 ZIP and hashes', async () => {
    const { h, server } = fresh({ arch: 'arm64', assetSize: PINNED.arm64.zipBytes, zipSha: PINNED.arm64.zipSha256, exeSha: PINNED.arm64.exeSha256 })
    expect(server.buttons().install).toBe(true)
    await server.install()
    expect(h.downloads[0]).toContain('ollama-windows-arm64.zip')
    expect(h.confirms[0]).toMatchObject({ arch: 'arm64' })
    expect(server.status().state).toBe('running')
  })

  it('AC-1.7 low memory warns but still installs', async () => {
    const { h, server } = fresh({ ram: 4 * GIB })
    expect(server.status().machine.warnings).toHaveLength(1)
    expect(server.buttons().install).toBe(true)
    await server.install()
    expect(h.downloads).toHaveLength(1)
  })

  it('AC-1.8 not enough disk: fails before the dialog and the download, naming both numbers', async () => {
    const need = OLLAMA_PROGRAM_DISK_NEED(PINNED.x64.zipBytes, PINNED.x64)
    const { h, server } = fresh({ free: need - 1 })
    await server.install()
    expect(h.confirms).toEqual([])
    expect(h.downloads).toEqual([])
    expect(server.status().state).toBe('error')
    expect(server.status().error).toMatch(/\d+\.\d GB are needed and \d+\.\d GB are free/)
    // the boundary: exactly the need goes through
    const ok = fresh({ free: need })
    await ok.server.install()
    expect(ok.h.downloads).toHaveLength(1)
  })

  it('AC-1.8 the disk need uses the size read at the click, not the pinned one', async () => {
    const free = OLLAMA_PROGRAM_DISK_NEED(PINNED.x64.zipBytes, PINNED.x64)
    const { h, server } = fresh({ free, assetSize: PINNED.x64.zipBytes + 500_000_000 })
    await server.install()
    expect(h.downloads).toEqual([])
    expect(server.status().state).toBe('error')
  })

  it('BR-1 / AC-5.3 start-up (reconcile) touches no network and no process', () => {
    const { h } = installed()
    expect(h.fetches).toEqual([])
    expect(h.spawns).toEqual([])
    expect(h.downloads).toEqual([])
  })
})

describe('AC-1.9 update', () => {
  it('AC-1.9 an older program offers the update, asks again, and replaces it; nothing updates by itself', async () => {
    const { h, server } = installed({}, '0.1.0')
    expect(server.status()).toMatchObject({ state: 'stopped', updateAvailable: true })
    expect(h.downloads).toEqual([])
    await server.update()
    expect(h.confirms).toMatchObject([{ kind: 'update' }])
    expect(server.status()).toMatchObject({ state: 'running', updateAvailable: false })
  })
  it('AC-1.9 an older program does not start (no silent run of an unpinned binary)', async () => {
    const { h, server } = installed({}, '0.1.0')
    await server.start()
    expect(h.spawns).toEqual([])
    expect(server.status()).toMatchObject({ state: 'error', failure: 'notPinned' })
  })
  it('AC-1.9 a declined update keeps the old program', async () => {
    const { h, server } = installed({ confirm: false }, '0.1.0')
    await server.update()
    expect(h.files.exists(EXE)).toBe(true)
    expect(h.downloads).toEqual([])
    expect(server.status().state).toBe('stopped')
  })
  it('AC-1.9 an update that fails the hash keeps the old program and never runs the new one', async () => {
    const { h, server } = installed({ zipSha: '0'.repeat(64) }, '0.1.0')
    await server.update()
    expect(h.files.exists(EXE)).toBe(true)
    expect(h.files.readJson(join(OLLAMA_DIR, 'install.json'))).toMatchObject({ version: '0.1.0' })
    expect(h.spawns).toEqual([])
  })
})

describe('US-5 / US-6 lifecycle', () => {
  it('AC-2.5 port answered by another Ollama or by anything else: no spawn, no fallback port, no kill, error naming the port', async () => {
    for (const port of ['ollama', 'other'] as const) {
      const { h, server } = installed({ port })
      await server.start()
      expect(h.spawns).toEqual([])
      expect(h.kills).toEqual([])
      expect(server.status().state).toBe('error')
      expect(server.status().error).toContain('21434')
      expect(h.fetches.filter((u) => /:\d+\//.test(u) && !u.includes(':21434'))).toEqual([])
    }
  })

  it('AC-2.5 the two port messages tell the cases apart', async () => {
    const a = installed({ port: 'ollama' })
    const b = installed({ port: 'other' })
    await a.server.start()
    await b.server.start()
    expect(a.server.status().error).not.toBe(b.server.status().error)
  })

  it('AC-2.6 a server that never answers: still starting just before the timeout, then error and the process is killed', async () => {
    const { h, server } = installed({ healthy: false })
    const starting = server.start()
    await h.clock.advance((OLLAMA_START_TIMEOUT_SECONDS - 5) * 1000)
    expect(server.status().state).toBe('starting')
    expect(h.kills).toEqual([])
    await h.clock.advance(10_000)
    await starting
    expect(server.status()).toMatchObject({ state: 'error', failure: 'startTimeout' })
    expect(h.kills).toEqual([4242])
    expect(h.files.exists(join(OLLAMA_DIR, 'server.json'))).toBe(false)
  })

  it('AC-2.2 stop ends the whole tree, becomes stopped and clears the record', async () => {
    const { h, server } = installed()
    await server.start()
    await server.stop()
    expect(h.kills).toEqual([4242])
    expect(server.status().state).toBe('stopped')
    expect(h.files.exists(join(OLLAMA_DIR, 'server.json'))).toBe(false)
    // and the server's own exit after that is not a crash
    h.processes[0].exit(0)
    expect(server.status().state).toBe('stopped')
  })

  it('AC-2.4 quitting terminates the server', async () => {
    const { h, server } = installed()
    await server.start()
    await server.shutdown()
    expect(h.kills).toEqual([4242])
  })

  it('AC-2.4 quitting in the middle of a start leaves nothing running', async () => {
    const { h, server } = installed({ healthy: false })
    const starting = server.start()
    await h.clock.advance(2000)
    await server.shutdown()
    await starting
    expect(h.kills).toEqual([4242])
    expect(server.status().state).toBe('stopped')
  })

  it('AC-2.3 a crash is an error, a pull under way fails, and Alma never restarts it', async () => {
    const { h, server } = installed({ pullResponse: (_m, signal) => new Response(new ReadableStream({ start(c) { signal?.addEventListener('abort', () => c.error(new TypeError('terminated'))) } })) })
    await server.start()
    expect(await server.pull('qwen3:4b')).toEqual({ ok: true })
    for (let i = 0; i < 30; i++) await Promise.resolve()
    h.processes[0].exit(1)
    for (let i = 0; i < 30; i++) await Promise.resolve()
    expect(server.status()).toMatchObject({ state: 'error', failure: 'crashed' })
    const last = pulls(h).at(-1)
    expect(last).toMatchObject({ failure: 'serverStopped' })
    await h.clock.advance(30 * MIN)
    expect(h.spawns).toHaveLength(1)
    expect(server.status().state).toBe('error')
  })

  it('AC-2.7 stops after exactly the idle time and not before; a status read of the card is not activity', async () => {
    const { h, server } = installed()
    await server.start()
    await h.clock.advance((OLLAMA_IDLE_STOP_MINUTES - 1) * MIN)
    server.status()
    server.buttons()
    expect(server.status().state).toBe('running')
    await h.clock.advance(2 * MIN)
    expect(server.status().state).toBe('stopped')
    expect(h.kills).toEqual([4242])
  })

  it('AC-2.7 a run going keeps it up, and the idle time counts from its end', async () => {
    const { h, server } = installed()
    await server.start()
    const end = server.beginRun()
    await h.clock.advance(3 * OLLAMA_IDLE_STOP_MINUTES * MIN)
    expect(server.status().state).toBe('running')
    end()
    end() // a double end must not drive the counter negative
    await h.clock.advance((OLLAMA_IDLE_STOP_MINUTES - 1) * MIN)
    expect(server.status().state).toBe('running')
    await h.clock.advance(2 * MIN)
    expect(server.status().state).toBe('stopped')
    // a negative counter would keep it up forever on the next run
    await server.start()
    await h.clock.advance((OLLAMA_IDLE_STOP_MINUTES + 2) * MIN)
    expect(server.status().state).toBe('stopped')
  })

  it('AC-2.7 a pull going keeps it up', async () => {
    const { h, server } = installed({ pullResponse: (_m, signal) => new Response(new ReadableStream({ start(c) { signal?.addEventListener('abort', () => c.error(new TypeError('x'))) } })) })
    await server.start()
    await server.pull('qwen3:4b')
    await h.clock.advance(3 * OLLAMA_IDLE_STOP_MINUTES * MIN)
    expect(server.status().state).toBe('running')
    server.pullCancel()
  })

  it('AC-2.8 a tampered executable on disk never starts, via the button or a run; no dialog', async () => {
    const { h, server } = installed({ exeSha: 'c'.repeat(64) })
    await server.start()
    await expect(server.ensureRunning({ model: 'x', signal: new AbortController().signal })).rejects.toBeInstanceOf(ProviderConfigError)
    expect(h.spawns).toEqual([])
    expect(h.confirms).toEqual([])
    expect(server.status().error).toMatch(/could not be trusted/)
  })

  it('AC-5.2 the spawn gets the loopback address, the fixed port, our folders and none of the person\'s environment', async () => {
    const { h, server } = installed()
    await server.start()
    const { env, args, exe } = h.spawns[0]
    expect(exe).toBe(EXE)
    expect(args).toEqual(['serve'])
    expect(env.OLLAMA_HOST).toBe('127.0.0.1:21434')
    expect(env.OLLAMA_MODELS).toBe(join(OLLAMA_DIR, 'models'))
    expect(JSON.stringify(env)).not.toMatch(/SECRET|0\.0\.0\.0/)
  })

  it('AC-3.8 uninstall stops first, removes the program, asks about models separately and leaves profiles/defaults per the answer', async () => {
    const { h, server } = installed({}, undefined)
    h.files.tree.set(join(OLLAMA_DIR, 'models', 'blob'), 'x')
    await server.start()
    await server.uninstall({ deleteModels: false })
    expect(h.kills).toEqual([4242])
    expect(h.files.exists(PROGRAM)).toBe(false)
    expect(h.files.exists(join(OLLAMA_DIR, 'models', 'blob'))).toBe(true)
    expect(server.status().state).toBe('not-installed')
    expect(h.settings.ollama.installed).toBe(false)

    const b = installed()
    b.h.files.tree.set(join(OLLAMA_DIR, 'models', 'blob'), 'x')
    await b.server.uninstall({ deleteModels: true })
    expect(b.h.files.exists(join(OLLAMA_DIR, 'models', 'blob'))).toBe(false)
  })

  it('AC-4.3 a run starts a stopped server on demand with no dialog, waits for it, and downloads nothing', async () => {
    const { h, server } = installed()
    await server.ensureRunning({ model: 'qwen3:8b', signal: new AbortController().signal })
    expect(server.status().state).toBe('running')
    expect(h.confirms).toEqual([])
    expect(h.downloads).toEqual([])
  })

  it('AC-4.3 a run with the program not installed fails at once with a pointer to Settings and downloads nothing', async () => {
    const { h, server } = fresh()
    const error = await server.ensureRunning({ model: 'x', signal: new AbortController().signal }).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(ProviderConfigError)
    expect(String((error as Error).message)).toMatch(/Settings/)
    expect(h.downloads).toEqual([])
    expect(h.confirms).toEqual([])
    expect(h.spawns).toEqual([])
  })

  it('AC-4.3 a run whose server cannot start in time fails with a plain message pointing to Settings', async () => {
    const { h, server } = installed({ healthy: false })
    const run = server.ensureRunning({ model: 'x', signal: new AbortController().signal }).catch((e: unknown) => e)
    await h.clock.advance((OLLAMA_START_TIMEOUT_SECONDS + 5) * 1000)
    const error = await run
    expect(error).toBeInstanceOf(ProviderConfigError)
    expect(h.kills).toEqual([4242])
  })

  it('AC-4.3 two runs at once start one server', async () => {
    const { h, server } = installed()
    await Promise.all([server.ensureRunning({ model: 'x', signal: new AbortController().signal }), server.ensureRunning({ model: 'x', signal: new AbortController().signal })])
    expect(h.spawns).toHaveLength(1)
  })
})

describe('US-2 / US-3 models', () => {
  const running = async (over: Parameters<typeof harness>[0] = {}) => {
    const t = installed(over)
    await t.server.start()
    return t
  }

  it('AC-3.4 refused names reach neither the network nor the server; the reason is returned', async () => {
    const { h, server } = await running()
    for (const name of ['hf.co/a/b', 'x:cloud', 'gpt-oss:120b-cloud', 'C:\\m.gguf', '../x', '', 'http://evil/x']) {
      const r = await server.pull(name)
      expect(r.ok, name).toBe(false)
    }
    expect(h.pulls).toEqual([])
  })

  it('AC-3.4 a pull while the server is stopped is refused, not queued', async () => {
    const { h, server } = installed()
    expect(await server.pull('qwen3:4b')).toEqual({ ok: false, reason: 'notRunning' })
    expect(h.pulls).toEqual([])
  })

  it('AC-3.2 progress arrives, success ends with null, and a second pull is refused while one runs', async () => {
    let release: () => void = () => {}
    const gate = new Promise<void>((r) => (release = r))
    const { h, server } = await running({
      pullResponse: () => {
        const enc = new TextEncoder()
        return new Response(new ReadableStream({ async start(c) {
          c.enqueue(enc.encode(`${JSON.stringify({ status: 'pulling a', digest: 'a', total: 100, completed: 25 })}\n`))
          await gate
          c.enqueue(enc.encode(`${JSON.stringify({ status: 'pulling a', digest: 'a', total: 100, completed: 100 })}\n${JSON.stringify({ status: 'success' })}\n`))
          c.close()
        } }))
      }
    })
    expect(await server.pull('qwen3:4b')).toEqual({ ok: true })
    expect(await server.pull('qwen3:8b')).toEqual({ ok: false, reason: 'busy' })
    for (let i = 0; i < 50; i++) await Promise.resolve()
    expect(pulls(h).some((p) => p?.fraction === 0.25)).toBe(true)
    release()
    for (let i = 0; i < 50; i++) await Promise.resolve()
    expect(pulls(h).at(-1)).toBeNull()
    // a new one is allowed again
    expect(await server.pull('qwen3:8b')).toEqual({ ok: true })
  })

  it('AC-3.3 cancel: failure "cancelled" with a plain message, installed models unchanged', async () => {
    const { h, server } = await running({ models: [{ name: 'keep:1b', size: 1, capabilities: ['tools'] }], pullResponse: (_m, signal) => new Response(new ReadableStream({ start(c) { signal?.addEventListener('abort', () => c.error(new DOMException('aborted', 'AbortError'))) } })) })
    await server.pull('qwen3:4b')
    for (let i = 0; i < 20; i++) await Promise.resolve()
    server.pullCancel()
    for (let i = 0; i < 20; i++) await Promise.resolve()
    expect(pulls(h).at(-1)).toMatchObject({ failure: 'cancelled' })
    expect(pulls(h).at(-1)?.message).toBeTruthy()
    expect((await server.models(AbortSignal.timeout(1000))).map((m) => m.name)).toEqual(['keep:1b'])
  })

  it('AC-3.3 offline / not found / error line in the stream each name their cause, none counts as success', async () => {
    const cases: Array<[unknown[], string]> = [
      [[{ status: 'pulling manifest' }, { error: 'pull model manifest: file does not exist' }], 'notFound'],
      [[{ error: 'dial tcp: lookup registry.ollama.ai: no such host' }], 'offline'],
      [[{ error: 'write /x: no space left on device' }], 'noDisk'],
      [[{ status: 'pulling manifest' }], 'other']
    ]
    for (const [lines, failure] of cases) {
      const { h, server } = await running({ pullResponse: () => ndjson(lines) })
      await server.pull('qwen3:4b')
      for (let i = 0; i < 40; i++) await Promise.resolve()
      expect(pulls(h).at(-1), failure).toMatchObject({ failure })
    }
  })

  it('AC-3.3 a stream that says "success" in text but ends with an error line is a failure', async () => {
    const { h, server } = await running({ pullResponse: () => ndjson([{ status: 'success' }, { error: 'boom' }]) })
    await server.pull('qwen3:4b')
    for (let i = 0; i < 40; i++) await Promise.resolve()
    expect(pulls(h).at(-1)).not.toBeNull()
  })

  it('AC-3.3 HTTP 500 and a dropped connection are failures, not hangs', async () => {
    const a = await running({ pullResponse: () => new Response('boom', { status: 500 }) })
    await a.server.pull('qwen3:4b')
    for (let i = 0; i < 40; i++) await Promise.resolve()
    expect(pulls(a.h).at(-1)).toMatchObject({ failure: 'other' })
    const b = await running({ pullResponse: () => { throw new TypeError('fetch failed') } })
    await b.server.pull('qwen3:4b')
    for (let i = 0; i < 40; i++) await Promise.resolve()
    expect(pulls(b.h).at(-1)).toMatchObject({ failure: 'serverStopped' })
  })

  it('AC-1.8 a curated model that does not fit the free space fails before any request, with both numbers', async () => {
    const { h, server } = await running({ free: 2 * GIB + 1000 })
    await server.pull('qwen3:14b')
    for (let i = 0; i < 20; i++) await Promise.resolve()
    expect(h.pulls).toEqual([])
    expect(pulls(h).at(-1)).toMatchObject({ failure: 'noDisk' })
    expect(pulls(h).at(-1)?.message).toMatch(/GB are needed and .* GB are free/)
  })

  it('AC-1.8 a typed model is checked on the first layer totals and the pull is aborted', async () => {
    const { h, server } = await running({ free: 5 * GIB, pullResponse: (_m, signal) => {
      const enc = new TextEncoder()
      return new Response(new ReadableStream({ start(c) {
        c.enqueue(enc.encode(`${JSON.stringify({ status: 'pulling a', digest: 'a', total: 4.5 * GIB, completed: 0 })}\n`))
        signal?.addEventListener('abort', () => c.error(new DOMException('aborted', 'AbortError')))
      } }))
    } })
    await server.pull('someone/huge:70b')
    for (let i = 0; i < 40; i++) await Promise.resolve()
    expect(pulls(h).at(-1)).toMatchObject({ failure: 'noDisk' })
  })

  it('AC-3.5 each installed model is marked from the server\'s own metadata; a failing /api/show is unknown, not an error', async () => {
    const { server } = await running({ models: [
      { name: 'a:1', size: 1, capabilities: ['completion', 'tools'] },
      { name: 'b:1', size: 2, capabilities: ['completion'] },
      { name: 'c-tools:1', size: 3 }
    ] })
    const list = await server.models(AbortSignal.timeout(1000))
    expect(list.map((m) => [m.name, m.tools])).toEqual([['a:1', 'able'], ['b:1', 'not'], ['c-tools:1', 'unknown']])
    const broken = await running({ models: [{ name: 'a:1', size: 1, capabilities: ['tools'] }], showStatus: 500 })
    expect((await broken.server.models(AbortSignal.timeout(1000))).map((m) => m.tools)).toEqual(['unknown'])
  })

  it('AC-4.6 test connection: count when running, plain error when not, plain error on garbage', async () => {
    const ok = await running({ models: [{ name: 'a:1', size: 1 }, { name: 'b:1', size: 1 }] })
    expect(await ok.server.testConnection()).toEqual({ ok: true, models: 2 })
    const stopped = installed()
    expect(await stopped.server.testConnection()).toMatchObject({ ok: false })
    const none = fresh()
    expect(await none.server.testConnection()).toMatchObject({ ok: false })
    const bad = await running({ tagsBody: { models: 'nope' } })
    const r = await bad.server.testConnection()
    expect(r.ok).toBe(false)
    const empty = await running({ models: [] })
    expect(await empty.server.testConnection()).toEqual({ ok: true, models: 0 })
  })

  it('AC-3.6 removing a model deletes it from the server, clears it as default, and touches no profile', async () => {
    const { h, server } = await running({ models: [{ name: 'a:1', size: 1, capabilities: ['tools'] }] })
    h.settings.ollama = { installed: true, defaultModel: 'a:1' }
    expect(await server.remove('a:1')).toEqual({ ok: true })
    expect((await server.models(AbortSignal.timeout(1000)))).toEqual([])
    expect(h.settings.ollama.defaultModel).toBe('')
    expect((await server.remove('ghost:1')).ok).toBe(false)
  })

  it('BR-14 / AC-4.5 setDefault refuses a name the pull would refuse', () => {
    const { server } = installed()
    expect(server.setDefault('x:cloud')).toEqual({ ok: false })
    expect(server.setDefault('hf.co/a/b')).toEqual({ ok: false })
    expect(server.setDefault('qwen3:4b')).toEqual({ ok: true })
    expect(server.setDefault('')).toEqual({ ok: true })
  })
})
