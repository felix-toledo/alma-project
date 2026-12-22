import { describe, expect, it } from 'vitest'
import type { run } from '../src/coordinator/managed/run'
import { readSignature, SIGNATURE_SCRIPT } from '../src/coordinator/ollama/signature'

const answer = (stdout: string, code: number | null = 0): typeof run => async () => ({ code, stdout: Buffer.from(stdout), stderr: Buffer.alloc(0) })

describe('the Authenticode check', () => {
  const signal = new AbortController().signal

  it('AC-1.5 reads an Authenticode answer', async () => {
    const subject = 'CN=Ollama Inc., O=Ollama Inc., L=Toronto, S=Ontario, C=CA'
    expect(await readSignature('C:\\p\\ollama.exe', signal, { run: answer(JSON.stringify({ status: 'Valid', subject })) })).toEqual({ valid: true, unsigned: false, subject })
    expect(await readSignature('C:\\p\\ollama.exe', signal, { run: answer(JSON.stringify({ status: 'HashMismatch', subject })) })).toEqual({ valid: false, unsigned: false, subject })
    expect(await readSignature('C:\\p\\ollama.exe', signal, { run: answer(JSON.stringify({ status: 'NotSigned', subject: '' })) })).toEqual({ valid: false, unsigned: true, subject: '' })
    // only a genuinely unsigned file is `unsigned`; every other bad status stays a failure (AC-1.5, BR-3)
    for (const status of ['NotTrusted', 'HashMismatch', 'UnknownError', 'NotSupportedFileFormat', 'Incompatible']) {
      expect(await readSignature('x', signal, { run: answer(JSON.stringify({ status, subject: '' })) }), status).toEqual({ valid: false, unsigned: false, subject: '' })
    }
    for (const bad of ['', 'not json', '{}', '[]', '{"status":5,"subject":1}', 'null']) { const got = await readSignature('x', signal, { run: answer(bad) }); expect(got.valid, bad).toBe(false); expect(got.unsigned, bad).toBe(false) }
    expect((await readSignature('x', signal, { run: answer(JSON.stringify({ status: 'Valid', subject })), }).then((r) => r.valid))).toBe(true)
    // a script that failed is never a pass, whatever it printed
    expect((await readSignature('x', signal, { run: answer(JSON.stringify({ status: 'Valid', subject }), 1) })).valid).toBe(false)
  })

  it('AC-1.5 passes only the path, through the environment, to one fixed script', async () => {
    const seen: Array<{ command: string; args: string[]; env?: Record<string, string> }> = []
    const spy: typeof run = async (command, args, options) => {
      seen.push({ command, args, env: options?.env })
      return { code: 0, stdout: Buffer.from('{"status":"Valid","subject":"CN=x"}'), stderr: Buffer.alloc(0) }
    }
    await readSignature("C:\\a b\\o'llama; rm.exe", signal, { run: spy })
    expect(seen[0].command.toLowerCase()).toMatch(/\\windowspowershell\\v1\.0\\powershell\.exe$/)
    expect(seen[0].args.join(' ')).not.toContain('rm.exe')
    expect(seen[0].env?.ALMA_SIGN_PATH).toBe("C:\\a b\\o'llama; rm.exe")
    expect(SIGNATURE_SCRIPT).toContain('$env:ALMA_SIGN_PATH')
  })
})

import { join } from 'node:path'
import { OllamaServer } from '../src/coordinator/ollama/server'
import { PINNED } from '../src/shared/ollama/artifact'
import { GIB } from '../src/shared/ollama/constants'
import { harness, OLLAMA_DIR } from './support/ollama-fakes'

describe('the server object at start-up', () => {
  it('AC-5.3 nothing is requested at start-up', async () => {
    const h = harness()
    const server = new OllamaServer(h.deps)
    server.reconcile()
    expect(h.fetches).toEqual([])
    expect(h.spawns).toEqual([])
    expect(h.downloads).toEqual([])
    expect(h.confirms).toEqual([])
    h.installProgram()
    new OllamaServer(h.deps).reconcile()
    expect(h.fetches).toEqual([])
    expect(h.spawns).toEqual([])
  })

  it('AC-2.1 status reflects the files and the machine', () => {
    const h = harness()
    const server = new OllamaServer(h.deps)
    server.reconcile()
    expect(server.status()).toMatchObject({ state: 'not-installed', updateAvailable: false, pinnedVersion: PINNED.x64.version })
    expect(server.status().machine.blockers).toEqual([])

    // the flag says installed but the files are gone: not installed, and the flag is corrected
    h.settings.ollama = { installed: true, defaultModel: 'qwen3:8b' }
    server.reconcile()
    expect(server.status().state).toBe('not-installed')
    expect(h.patches.at(-1)).toEqual({ installed: false, defaultModel: 'qwen3:8b' })

    // files present: stopped, and the flag follows the files
    h.installProgram()
    h.settings.ollama = { installed: false, defaultModel: '' }
    server.reconcile()
    expect(server.status()).toMatchObject({ state: 'stopped', installedVersion: PINNED.x64.version, updateAvailable: false })
    expect(h.patches.at(-1)).toEqual({ installed: true, defaultModel: '' })

    // an older program: update offered
    h.installProgram('0.0.1')
    server.reconcile()
    expect(server.status()).toMatchObject({ state: 'stopped', installedVersion: '0.0.1', updateAvailable: true })

    // an exe with no record is damaged, not installed
    h.files.rm(join(OLLAMA_DIR, 'install.json'))
    server.reconcile()
    expect(server.status().state).toBe('not-installed')

    // the machine report comes from the platform
    h.config.arch = 'ia32'
    h.config.ram = 4 * GIB
    server.reconcile()
    expect(server.status().machine.blockers).toEqual([{ kind: 'arch' }])
    expect(server.status().machine.warnings).toHaveLength(1)
    expect(h.messages.at(-1)).toMatchObject({ type: 'ollama.status' })
  })
})

import { releaseApiUrl, releaseAssetUrl } from '../src/shared/ollama/artifact'
import { PROGRAM } from './support/ollama-fakes'

describe('install', () => {
  const real = PINNED.x64.zipBytes + 123_456

  it('AC-1.2 asks the native dialog with the real size, then downloads, unzips, verifies and installs', async () => {
    const h = harness({ assetSize: real })
    const server = new OllamaServer(h.deps)
    server.reconcile()
    await server.install()
    // the dialog gets the size read from the release, not the pinned one; main derives the rest
    expect(h.confirms).toEqual([{ action: 'ollama.confirm', kind: 'install', arch: 'x64', bytes: real }])
    expect(h.fetches[0]).toBe(releaseApiUrl(PINNED.x64.version))
    expect(h.downloads).toEqual([releaseAssetUrl(PINNED.x64)])
    expect(server.status()).toMatchObject({ state: 'running', installedVersion: PINNED.x64.version })
    expect(h.spawns).toHaveLength(1)
    expect(h.files.tree.has(join(PROGRAM, 'ollama.exe'))).toBe(true)
    expect(h.files.exists(`${PROGRAM}.new`)).toBe(false)
    expect(h.files.exists(join(OLLAMA_DIR, 'downloads'))).toBe(false)
    expect(h.files.readJson(join(OLLAMA_DIR, 'install.json'))).toMatchObject({ version: PINNED.x64.version, arch: 'x64' })
    expect(h.patches.at(-1)).toEqual({ installed: true, defaultModel: '' })
    const installing = h.messages.flatMap((m) => (m.type === 'ollama.status' && m.status.state === 'installing' ? [m.status] : []))
    const progress = installing.map((s) => s.progress ?? 0)
    expect(progress[0]).toBe(0)
    expect(progress).toEqual([...progress].sort((a, b) => a - b))
    expect(Math.max(...progress)).toBeLessThanOrEqual(1)
    expect(installing.some((s) => s.step === 'Downloading')).toBe(true)
    expect(installing.some((s) => s.step === 'Unpacking')).toBe(true)
  })

  it('AC-1.8 install fails before downloading when the disk is short', async () => {
    const need = real + PINNED.x64.unzippedBytes
    const h = harness({ assetSize: real, free: need - 1 })
    const server = new OllamaServer(h.deps)
    server.reconcile()
    await server.install()
    expect(h.confirms).toEqual([])
    expect(h.downloads).toEqual([])
    const status = server.status()
    expect(status).toMatchObject({ state: 'error', failure: 'noDisk' })
    expect(status.error).toContain((need / 1e9).toFixed(1))
    expect(status.error).toContain(((need - 1) / 1e9).toFixed(1))
    // just enough: it goes on
    h.config.free = need
    await server.install()
    expect(server.status().state).toBe('running')
  })
})

import { DownloadError } from '../src/coordinator/managed/download'

describe('install: decline and failure', () => {
  const fresh = (overrides: Parameters<typeof harness>[0] = {}) => {
    const h = harness(overrides)
    const server = new OllamaServer(h.deps)
    server.reconcile()
    return { h, server }
  }
  const nothingLeft = (h: ReturnType<typeof harness>): void => {
    expect(h.spawns).toEqual([])
    expect(h.files.exists(join(OLLAMA_DIR, 'downloads'))).toBe(false)
    expect(h.files.exists(`${PROGRAM}.new`)).toBe(false)
    expect(h.files.exists(PROGRAM)).toBe(false)
  }

  it('AC-1.3 a declined dialog writes nothing', async () => {
    const { h, server } = fresh({ confirm: false })
    const before = server.status()
    await server.install()
    expect(h.confirms).toHaveLength(1)
    expect(h.downloads).toEqual([])
    expect(h.patches).toEqual([])
    expect(h.files.tree.size + h.files.folders.size).toBe(0)
    expect(server.status()).toEqual(before)
    // retry button after a decline is just the install button again
    h.config.confirm = true
    await server.install()
    expect(server.status().state).toBe('running')
  })

  it('AC-1.4 offline or a cut download ends in error with retry and nothing runs', async () => {
    // offline before the dialog: no dialog, error
    let { h, server } = fresh({ releaseFails: true })
    await server.install()
    expect(server.status()).toMatchObject({ state: 'error', failure: 'offline' })
    expect(h.confirms).toEqual([])
    nothingLeft(h)
    h.config.releaseFails = false
    await server.install()
    expect(server.status().state).toBe('running')

    // the size cannot be read: no dialog, nothing downloaded
    ;({ h, server } = fresh({ assetSize: null }))
    await server.install()
    expect(server.status()).toMatchObject({ state: 'error', failure: 'sizeUnreadable' })
    expect(h.confirms).toEqual([])
    expect(h.downloads).toEqual([])

    // the network drops during the download
    ;({ h, server } = fresh({ downloadError: new TypeError('fetch failed') }))
    await server.install()
    expect(server.status()).toMatchObject({ state: 'error', failure: 'offline' })
    nothingLeft(h)

    // the body ends early
    ;({ h, server } = fresh({ downloadError: new DownloadError('truncated', 'short') }))
    await server.install()
    expect(server.status()).toMatchObject({ state: 'error', failure: 'download' })
    expect(server.status().error).toBeTruthy()
    nothingLeft(h)
    expect(h.patches).toEqual([])
    expect(server.buttons().retry).toBe(true)
  })
})

describe('install: integrity', () => {
  const run = async (overrides: Parameters<typeof harness>[0]) => {
    const h = harness(overrides)
    const server = new OllamaServer(h.deps)
    server.reconcile()
    await server.install()
    return { h, server }
  }
  const refused = (h: ReturnType<typeof harness>, server: OllamaServer): void => {
    expect(server.status()).toMatchObject({ state: 'error', failure: 'untrusted' })
    expect(server.status().error).toContain('could not be trusted')
    expect(h.spawns).toEqual([])
    expect(h.files.exists(join(OLLAMA_DIR, 'downloads'))).toBe(false)
    expect(h.files.exists(`${PROGRAM}.new`)).toBe(false)
    expect(h.files.exists(PROGRAM)).toBe(false)
    expect(h.patches).toEqual([])
  }

  it('AC-1.5 a wrong hash or a bad signature deletes the file and never runs it', async () => {
    let r = await run({ zipSha: 'f'.repeat(64) })
    refused(r.h, r.server)
    r = await run({ exeSha: 'e'.repeat(64) })
    refused(r.h, r.server)
    r = await run({ signature: { valid: false, subject: 'CN=Ollama Inc.' } })
    refused(r.h, r.server)
    for (const subject of ['CN=Somebody Else', 'CN=Evil Ollama Inc., O=Ollama Inc.', 'O=Ollama Inc., CN=Evil', '', 'Ollama Inc.']) {
      r = await run({ signature: { valid: true, subject } })
      refused(r.h, r.server)
    }
    // a redirect to a host outside the allowlist
    r = await run({ downloadError: new DownloadError('host', 'download host not allowed') })
    refused(r.h, r.server)
    // the right file with the signer anywhere in the subject is fine
    r = await run({ signature: { valid: true, subject: 'O=Ollama Inc., CN=Ollama Inc., C=CA' } })
    expect(r.server.status().state).toBe('running')
  })

  it('AC-1.4 a zip that cannot be unpacked leaves nothing installed', async () => {
    const { h, server } = await run({ unzipError: new Error('bad archive') })
    expect(server.status()).toMatchObject({ state: 'error', failure: 'unzip' })
    expect(h.files.exists(PROGRAM)).toBe(false)
    expect(h.files.exists(`${PROGRAM}.new`)).toBe(false)
  })
})

describe('install: cancel', () => {
  const hang = (signal: AbortSignal): Promise<void> => new Promise((_, reject) => signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))))
  const settle = async (): Promise<void> => {
    for (let i = 0; i < 30; i++) await Promise.resolve()
  }

  it('AC-1.6 cancel, feature off and quit abort the download and clean up', async () => {
    for (const where of ['downloadHook', 'unzipHook'] as const) {
      const h = harness({ [where]: hang })
      const server = new OllamaServer(h.deps)
      server.reconcile()
      const running = server.install()
      await settle()
      expect(server.status().state).toBe('installing')
      expect(server.buttons().cancel).toBe(true)
      server.cancel()
      await running
      expect(server.status()).toMatchObject({ state: 'not-installed' })
      expect(server.status().error).toBeUndefined()
      expect(h.files.exists(join(OLLAMA_DIR, 'downloads'))).toBe(false)
      expect(h.files.exists(`${PROGRAM}.new`)).toBe(false)
      expect(h.files.exists(PROGRAM)).toBe(false)
      expect(h.patches).toEqual([])
      expect(h.spawns).toEqual([])
    }
    // nothing to cancel: harmless
    const idle = new OllamaServer(harness().deps)
    expect(() => idle.cancel()).not.toThrow()
  })
})

describe('update', () => {
  const old = (overrides: Parameters<typeof harness>[0] = {}) => {
    const h = harness(overrides)
    h.installProgram('0.0.1')
    h.files.tree.set(join(OLLAMA_DIR, 'program', 'marker.txt'), 'old')
    const server = new OllamaServer(h.deps)
    server.reconcile()
    return { h, server }
  }
  const oldIntact = (h: ReturnType<typeof harness>): void => {
    expect(h.files.tree.get(join(PROGRAM, 'marker.txt'))).toBe('old')
    expect(h.files.readJson(join(OLLAMA_DIR, 'install.json'))).toMatchObject({ version: '0.0.1' })
    expect(h.files.exists(`${PROGRAM}.new`)).toBe(false)
    expect(h.files.exists(`${PROGRAM}.old`)).toBe(false)
  }

  it('AC-1.9 an update is offered, asks the dialog again and swaps atomically', async () => {
    const { h, server } = old()
    expect(server.status()).toMatchObject({ state: 'stopped', updateAvailable: true })
    expect(server.buttons()).toMatchObject({ update: true, start: true })
    // the old program cannot start: the card points to the update (D3)
    await server.start()
    expect(h.spawns).toEqual([])
    expect(server.status().failure).toBe('notPinned')
    await server.update()
    expect(h.confirms).toEqual([{ action: 'ollama.confirm', kind: 'update', arch: 'x64', bytes: PINNED.x64.zipBytes }])
    expect(h.files.exists(join(PROGRAM, 'marker.txt'))).toBe(false)
    expect(h.files.tree.has(join(PROGRAM, 'ollama.exe'))).toBe(true)
    expect(h.files.readJson(join(OLLAMA_DIR, 'install.json'))).toMatchObject({ version: PINNED.x64.version })
    expect(h.files.exists(`${PROGRAM}.old`)).toBe(false)
    expect(server.status()).toMatchObject({ state: 'running', updateAvailable: false, installedVersion: PINNED.x64.version })
  })

  it('AC-1.9 a swap that fails half-way restores the old program', async () => {
    const { h, server } = old()
    const rename = h.files.rename
    h.files.rename = (from, to) => {
      if (to === PROGRAM && from === `${PROGRAM}.new`) throw new Error('EPERM: locked')
      rename(from, to)
    }
    await server.update()
    expect(server.status()).toMatchObject({ state: 'stopped', updateAvailable: true })
    expect(server.status().error).toBeTruthy()
    oldIntact(h)
    expect(h.records.map((r) => r.what)).toContain('install.swap')
  })

  it('AC-1.9 a leftover old folder that cannot be removed does not fail the update, and is recorded', async () => {
    const { h, server } = old()
    const rm = h.files.rm
    h.files.rm = (path) => {
      if (path === `${PROGRAM}.old` && h.files.exists(path)) throw new Error('EBUSY')
      rm(path)
    }
    await server.update()
    expect(server.status()).toMatchObject({ state: 'running', updateAvailable: false })
    expect(h.records.map((r) => r.what)).toContain('install.cleanup')
  })

  it('AC-1.9 a start of Alma clears what an interrupted swap left, and restores the old program if the new one never arrived', () => {
    const a = harness()
    a.installProgram()
    a.files.tree.set(join(`${PROGRAM}.old`, 'x'), 'x')
    a.files.tree.set(join(`${PROGRAM}.new`, 'y'), 'y')
    new OllamaServer(a.deps).reconcile()
    expect(a.files.exists(`${PROGRAM}.old`)).toBe(false)
    expect(a.files.exists(`${PROGRAM}.new`)).toBe(false)
    expect(a.files.exists(PROGRAM)).toBe(true)

    const b = harness()
    b.installProgram()
    b.files.tree.delete(join(PROGRAM, 'ollama.exe'))
    b.files.tree.set(join(`${PROGRAM}.old`, 'ollama.exe'), 'exe')
    const server = new OllamaServer(b.deps)
    server.reconcile()
    expect(b.files.tree.has(join(PROGRAM, 'ollama.exe'))).toBe(true)
    expect(server.status().state).toBe('stopped')
  })

  it('AC-1.9 a declined, failed or cancelled update leaves the old program and stopped', async () => {
    let t = old({ confirm: false })
    await t.server.update()
    expect(t.server.status()).toMatchObject({ state: 'stopped', updateAvailable: true })
    expect(t.h.downloads).toEqual([])
    oldIntact(t.h)

    t = old({ exeSha: 'e'.repeat(64) })
    await t.server.update()
    expect(t.server.status()).toMatchObject({ state: 'stopped', failure: 'untrusted', updateAvailable: true })
    expect(t.server.status().error).toBeTruthy()
    oldIntact(t.h)

    t = old({ downloadError: new TypeError('fetch failed') })
    await t.server.update()
    expect(t.server.status()).toMatchObject({ state: 'stopped', failure: 'offline' })
    oldIntact(t.h)

    const hang = (signal: AbortSignal): Promise<void> => new Promise((_, reject) => signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))))
    t = old({ unzipHook: hang })
    const running = t.server.update()
    await t.h.clock.advance(10)
    t.server.cancel()
    await running
    expect(t.server.status()).toMatchObject({ state: 'stopped', updateAvailable: true })
    oldIntact(t.h)
  })

  it('AC-1.9 nothing to update, or an install while installed, does nothing', async () => {
    const h = harness()
    h.installProgram()
    const server = new OllamaServer(h.deps)
    server.reconcile()
    await server.update()
    await server.install()
    expect(h.confirms).toEqual([])
    expect(h.fetches).toEqual([])
    expect(server.status().state).toBe('stopped')
  })
})

describe('uninstall', () => {
  const setup = async () => {
    const h = harness({}, { defaultModel: 'qwen3:8b' })
    h.installProgram()
    h.files.tree.set(join(OLLAMA_DIR, 'models', 'blobs', 'sha256-abc'), 'weights')
    h.files.tree.set(join(OLLAMA_DIR, 'home', '.ollama', 'id_ed25519'), 'key')
    const server = new OllamaServer(h.deps)
    server.reconcile()
    await server.start()
    return { h, server }
  }

  it('AC-3.8 uninstall stops first, removes the program, and removes models only when asked', async () => {
    const { h, server } = await setup()
    await server.uninstall({ deleteModels: false })
    expect(h.kills).toEqual([4242])
    expect(server.status().state).toBe('not-installed')
    for (const gone of ['program', 'home', 'downloads', 'install.json', 'server.json']) expect(h.files.exists(join(OLLAMA_DIR, gone)), gone).toBe(false)
    expect(h.files.exists(join(OLLAMA_DIR, 'models', 'blobs', 'sha256-abc'))).toBe(true)
    // the default model stays while the models stay; the profiles are not in this section at all
    expect(h.patches.at(-1)).toEqual({ installed: false, defaultModel: 'qwen3:8b' })

    const again = await setup()
    await again.server.uninstall({ deleteModels: true })
    expect(again.h.files.exists(join(OLLAMA_DIR, 'models'))).toBe(false)
    expect(again.h.patches.at(-1)).toEqual({ installed: false, defaultModel: '' })
    expect(again.h.files.exists(OLLAMA_DIR)).toBe(false)

    // an install can follow, and nothing installed means nothing to do
    await again.server.uninstall({ deleteModels: true })
    expect(again.h.patches).toHaveLength(1)
  })

  it('AC-3.8 uninstall works from a stopped or broken install', async () => {
    const { h, server } = await setup()
    await server.stop()
    await server.uninstall({ deleteModels: false })
    expect(server.status().state).toBe('not-installed')
    const broken = harness()
    broken.installProgram()
    broken.config.exeSha = 'e'.repeat(64)
    const bad = new OllamaServer(broken.deps)
    bad.reconcile()
    await bad.start()
    expect(bad.status().state).toBe('error')
    await bad.uninstall({ deleteModels: false })
    expect(bad.status().state).toBe('not-installed')
    expect(h.spawns).toHaveLength(1)
  })
})

import { LogTail } from '../src/coordinator/ollama/log-tail'

describe('the server log tail', () => {
  it('AC-2.3 keeps the last lines, bounded, with no secret in them', () => {
    const tail = new LogTail(() => ['sk-real-key-123456'])
    for (let i = 0; i < 100; i++) tail.push(`line ${i}\n`)
    const text = tail.text()
    expect(text).toContain('line 99')
    expect(text).not.toContain('line 10\n')
    expect(text.split('\n').length).toBeLessThanOrEqual(12)
    expect(text.length).toBeLessThanOrEqual(1500)

    const leaky = new LogTail(() => ['sk-real-key-123456'])
    leaky.push('started with sk-real-key-123456 on the line\n')
    leaky.push('Authorization: Bearer abcdef.ghijkl\n')
    leaky.push('OLLAMA_API_KEY=hunter2 and token: zzz999\n')
    const out = leaky.text()
    for (const secret of ['sk-real-key-123456', 'abcdef.ghijkl', 'hunter2', 'zzz999']) expect(out).not.toContain(secret)
    // a chunk may stop in the middle of a line
    const split = new LogTail(() => [])
    split.push('half a li')
    split.push('ne\nnext')
    expect(split.text()).toBe('half a line\nnext')
    expect(new LogTail(() => []).text()).toBe('')
  })
})

import { handleOllamaRequest } from '../src/coordinator/ollama/requests'

describe('the window reaches the server only through typed requests', () => {
  it('the coordinator routes ollama.* and stops the server on shutdown', async () => {
    const h = harness({ models: [{ name: 'a:1b', size: 1, capabilities: ['tools'] }] })
    h.installProgram()
    const server = new OllamaServer(h.deps)
    server.reconcile()
    expect(await handleOllamaRequest(server, { method: 'ollama.status' })).toMatchObject({ state: 'stopped' })
    expect(await handleOllamaRequest(server, { method: 'ollama.start' })).toBeNull()
    expect(server.status().state).toBe('running')
    expect(await handleOllamaRequest(server, { method: 'ollama.test' })).toEqual({ ok: true, models: 1 })
    expect(await handleOllamaRequest(server, { method: 'ollama.models' })).toEqual([{ name: 'a:1b', sizeBytes: 1, tools: 'able' }])
    expect(await handleOllamaRequest(server, { method: 'ollama.setDefault', model: 'a:1b' })).toEqual({ ok: true })
    expect(h.settings.ollama.defaultModel).toBe('a:1b')
    expect(await handleOllamaRequest(server, { method: 'ollama.pull', model: 'hf.co/x/y' })).toEqual({ ok: false, reason: 'otherRegistry' })
    expect(await handleOllamaRequest(server, { method: 'ollama.remove', model: 'a:1b' })).toEqual({ ok: true })
    expect(await handleOllamaRequest(server, { method: 'ollama.stop' })).toBeNull()
    expect(server.status().state).toBe('stopped')

    // a malformed request is refused, never half-done
    for (const bad of [{ method: 'ollama.pull', model: 5 }, { method: 'ollama.pull' }, { method: 'ollama.remove', model: {} }, { method: 'ollama.setDefault', model: null }, { method: 'ollama.uninstall', deleteModels: 'yes' }, { method: 'ollama.nope' }]) {
      const before = h.settings.ollama
      const answer = await handleOllamaRequest(server, bad as never)
      expect(answer === null || (answer as { ok?: boolean }).ok === false, JSON.stringify(bad)).toBe(true)
      expect(h.settings.ollama).toBe(before)
    }
    expect(server.status().state).toBe('stopped')
    await handleOllamaRequest(server, { method: 'ollama.uninstall', deleteModels: false })
    expect(server.status().state).toBe('not-installed')
  })

  it('the coordinator process builds the server, routes the requests and stops it on shutdown', async () => {
    const { readFileSync } = await import('node:fs')
    const source = readFileSync(new URL('../src/coordinator/index.ts', import.meta.url), 'utf8')
    expect(source).toContain('useLocalServer(ollama)')
    expect(source).toContain('ollama.reconcile()')
    expect(source).toContain('handleOllamaRequest(ollama, request)')
    expect(source).toMatch(/shutdown = [\s\S]*ollama\?\.shutdown\(\)/)
  })
})

describe('the log tail line cap', () => {
  it('AC-2.6 one endless line is cut, so a flood without a newline cannot grow the memory', () => {
    const tail = new LogTail(() => [])
    for (let i = 0; i < 200; i++) tail.push('x'.repeat(10_000))
    expect(tail.text().length).toBeLessThanOrEqual(1500)
    tail.push('\nnext line')
    expect(tail.text()).toContain('next line')
    // the internal line itself is bounded, not only the text read back
    const lines = (tail as unknown as { lines: string[] }).lines
    for (const line of lines) expect(line.length).toBeLessThanOrEqual(4000)
  })
})

describe('the unzip failure keeps its detail', () => {
  it('AC-1.5 a failed unpack is shown plainly and its cause is recorded', async () => {
    const h = harness({ unzipError: new Error('tar: bad entry at C:\\x') })
    const server = new OllamaServer(h.deps)
    server.reconcile()
    await server.install()
    expect(server.status()).toMatchObject({ state: 'error', failure: 'unzip' })
    expect(h.records.map((r) => r.what)).toContain('install.unzip')
  })
})
