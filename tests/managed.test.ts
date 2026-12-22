import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { describe, expect, it } from 'vitest'
import { freeBytes } from '../src/coordinator/managed/disk'
import { portBusy } from '../src/coordinator/managed/port'
import { run } from '../src/coordinator/managed/run'

describe('managed helpers lifted from the home engine', () => {
  it('run collects the exit code and both streams, and feeds stdin', async () => {
    const result = await run(process.execPath, ['-e', "process.stdin.on('data', (d) => { process.stdout.write(d); process.stderr.write('e'); process.exit(3) })"], { input: 'hi' })
    expect(result.code).toBe(3)
    expect(result.stdout.toString()).toBe('hi')
    expect(result.stderr.toString()).toBe('e')
  })

  it('run kills a process that outlives its timeout', async () => {
    const started = Date.now()
    await run(process.execPath, ['-e', 'setTimeout(() => {}, 30000)'], { timeoutMs: 200 })
    expect(Date.now() - started).toBeLessThan(10_000)
  })

  it('portBusy tells a listening port from a free one', async () => {
    const server = createServer()
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const address = server.address()
    const port = typeof address === 'object' && address ? address.port : 0
    expect(await portBusy(port)).toBe(true)
    await new Promise<void>((resolve) => server.close(() => resolve()))
    expect(await portBusy(port)).toBe(false)
  })

  it('freeBytes reads the free space of a folder and answers Infinity when it cannot', () => {
    const free = freeBytes(tmpdir())
    expect(free).toBeGreaterThan(0)
    expect(Number.isFinite(free)).toBe(true)
    expect(freeBytes('Z:\\no\\such\\drive\\folder')).toBe(Infinity)
  })
})

import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach } from 'vitest'
import { DownloadError, downloadToFile } from '../src/coordinator/managed/download'

describe('streaming download', () => {
  const dirs: string[] = []
  const tmp = (): string => {
    const dir = mkdtempSync(join(tmpdir(), 'alma-download-'))
    dirs.push(dir)
    return dir
  }
  afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
  })

  const body = (chunks: Uint8Array[], opts: { failAfter?: number; hang?: AbortSignal } = {}): ReadableStream<Uint8Array> => {
    let i = 0
    return new ReadableStream({
      async pull(controller) {
        if (opts.failAfter !== undefined && i >= opts.failAfter) controller.error(new Error('connection reset'))
        else if (i < chunks.length) controller.enqueue(chunks[i++])
        else if (opts.hang) await new Promise((_, reject) => opts.hang?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))))
        else controller.close()
      }
    })
  }
  const ok = (chunks: Uint8Array[], headers: Record<string, string> = {}): Response => new Response(body(chunks), { status: 200, headers })
  const allow = (url: string): boolean => new URL(url).hostname === 'github.com'
  const parts = [Buffer.from('hello '), Buffer.from('world'), Buffer.from('!!')]
  const whole = Buffer.concat(parts)

  it('streams a download to a file with an incremental SHA-256', async () => {
    const dest = join(tmp(), 'a.zip')
    const seen: number[] = []
    const result = await downloadToFile('https://github.com/x', dest, { signal: new AbortController().signal, onBytes: (n) => seen.push(n), fetch: async () => ok(parts, { 'content-length': String(whole.length) }), allowHost: allow })
    expect(result).toEqual({ sha256: createHash('sha256').update(whole).digest('hex'), bytes: whole.length })
    expect(readFileSync(dest)).toEqual(whole)
    expect(seen).toEqual([6, 5, 2])
    expect(existsSync(`${dest}.part`)).toBe(false)
  })

  it('a body that ends early is an error, not a success, and leaves nothing', async () => {
    const dir = tmp()
    const dest = join(dir, 'a.zip')
    await expect(downloadToFile('https://github.com/x', dest, { signal: new AbortController().signal, onBytes: () => {}, fetch: async () => ok(parts, { 'content-length': '999' }), allowHost: allow })).rejects.toMatchObject({ kind: 'truncated' })
    await expect(downloadToFile('https://github.com/x', dest, { signal: new AbortController().signal, onBytes: () => {}, fetch: async () => new Response(body(parts, { failAfter: 1 })), allowHost: allow })).rejects.toThrow()
    expect(readdirSync(dir)).toEqual([])
  })

  it('a body larger than maxBytes is aborted as tooLarge and leaves nothing', async () => {
    const dir = tmp()
    const dest = join(dir, 'a.zip')
    const run = (maxBytes: number) => downloadToFile('https://github.com/x', dest, { signal: new AbortController().signal, onBytes: () => {}, fetch: async () => ok(parts), allowHost: allow, maxBytes })
    await expect(run(whole.length - 1)).rejects.toMatchObject({ kind: 'tooLarge' })
    expect(readdirSync(dir)).toEqual([])
    await expect(run(whole.length)).resolves.toMatchObject({ bytes: whole.length })
  })

  it('a redirect response body is released before the next hop', async () => {
    const dest = join(tmp(), 'a.zip')
    let cancelled = false
    const redirect = new Response(new ReadableStream({ cancel: () => { cancelled = true } }), { status: 302, headers: { location: '/y' } })
    let hops = 0
    await downloadToFile('https://github.com/x', dest, { signal: new AbortController().signal, onBytes: () => {}, fetch: async () => (hops++ === 0 ? redirect : ok(parts)), allowHost: allow })
    expect(cancelled).toBe(true)
  })

  it('aborts and removes the part file', async () => {
    const dir = tmp()
    const dest = join(dir, 'a.zip')
    const controller = new AbortController()
    const promise = downloadToFile('https://github.com/x', dest, {
      signal: controller.signal,
      onBytes: () => controller.abort(),
      fetch: async () => new Response(body(parts, { hang: controller.signal })),
      allowHost: allow
    })
    await expect(promise).rejects.toThrow()
    expect(readdirSync(dir)).toEqual([])
  })

  it('refuses a redirect to a host outside the allowlist, follows one inside it, and refuses a non-success status', async () => {
    const dest = join(tmp(), 'a.zip')
    const run = (fetch: typeof globalThis.fetch) => downloadToFile('https://github.com/x', dest, { signal: new AbortController().signal, onBytes: () => {}, fetch, allowHost: allow })
    const calls: string[] = []
    await expect(
      run(async (input) => {
        calls.push(String(input))
        return new Response(null, { status: 302, headers: { location: 'https://evil.example/file.zip' } })
      })
    ).rejects.toMatchObject({ kind: 'host' })
    expect(calls).toEqual(['https://github.com/x'])
    await expect(downloadToFile('http://github.com/x', dest, { signal: new AbortController().signal, onBytes: () => {}, fetch: async () => ok(parts), allowHost: (url) => url.startsWith('https:') })).rejects.toMatchObject({ kind: 'host' })
    let hops = 0
    const result = await run(async () => (hops++ === 0 ? new Response(null, { status: 302, headers: { location: '/y' } }) : ok(parts)))
    expect(result.bytes).toBe(whole.length)
    await expect(run(async () => new Response('no', { status: 404 }))).rejects.toBeInstanceOf(DownloadError)
    expect(existsSync(`${dest}.part`)).toBe(false)
  })
})

import { spawnSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { system32 } from '../src/shared/system32'
import { killTree } from '../src/coordinator/managed/tree-kill'
import { unzip } from '../src/coordinator/managed/unpack'
import type { RunResult } from '../src/coordinator/managed/run'

describe('unpack, tree kill and run environment', () => {
  const calls: Array<{ command: string; args: string[] }> = []
  const fake = (code: number | null = 0, stderr = ''): typeof run => async (command, args) => {
    calls.push({ command, args })
    return { code, stdout: Buffer.alloc(0), stderr: Buffer.from(stderr) } satisfies RunResult
  }
  const signal = new AbortController().signal

  it('run hands its own environment to the child and nothing else of Alma', async () => {
    process.env.ALMA_SECRET = 'leak'
    try {
      // biome-ignore lint/suspicious/noTemplateCurlyInString: the template literal belongs to the child's own script, not to this file
      const result = await run(process.execPath, ['-e', 'process.stdout.write(`${process.env.ALMA_PROBE}|${process.env.ALMA_SECRET}`)'], { env: { ALMA_PROBE: 'yes', SystemRoot: process.env.SystemRoot ?? '' } })
      expect(result.stdout.toString()).toBe('yes|undefined')
    } finally {
      delete process.env.ALMA_SECRET
    }
  })

  it('unzips with System32 tar.exe by full path', async () => {
    calls.length = 0
    await unzip('C:\\d\\a.zip', 'C:\\p\\new', signal, { run: fake() })
    expect(calls).toEqual([{ command: system32('tar.exe'), args: ['-xf', 'C:\\d\\a.zip', '-C', 'C:\\p\\new'] }])
    expect(system32('tar.exe').toLowerCase()).toMatch(/\\system32\\tar\.exe$/)
    await expect(unzip('a.zip', 'b', signal, { run: fake(1, 'tar: Error opening archive') })).rejects.toThrow(/Error opening archive/)
  })

  it('unzips a real zip with the system tar', async () => {
    if (process.platform !== 'win32') return
    const dir = mkdtempSync(join(tmpdir(), 'alma-unzip-'))
    try {
      mkdirSync(join(dir, 'src', 'lib'), { recursive: true })
      writeFileSync(join(dir, 'src', 'ollama.exe'), 'exe')
      writeFileSync(join(dir, 'src', 'lib', 'a.dll'), 'dll')
      const made = spawnSync(system32('tar.exe'), ['-a', '-cf', join(dir, 'a.zip'), '-C', join(dir, 'src'), '.'])
      expect(made.status).toBe(0)
      mkdirSync(join(dir, 'out'))
      await unzip(join(dir, 'a.zip'), join(dir, 'out'), signal)
      expect(readFileSync(join(dir, 'out', 'lib', 'a.dll'), 'utf8')).toBe('dll')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('kills a process tree by pid', async () => {
    calls.length = 0
    await killTree(4321, { run: fake() })
    expect(calls).toEqual([{ command: system32('taskkill.exe'), args: ['/PID', '4321', '/T', '/F'] }])
    await expect(killTree(4321, { run: fake(128, 'not found') })).resolves.toBeUndefined()
    await expect(killTree(4321, { run: fake(1, 'access denied') })).rejects.toThrow()
    calls.length = 0
    for (const bad of [0, -1, 1.5, Number.NaN]) await expect(killTree(bad, { run: fake() })).rejects.toThrow()
    expect(calls).toEqual([])
  })
})
