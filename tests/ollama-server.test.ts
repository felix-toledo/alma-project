import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { OllamaServer } from '../src/coordinator/ollama/server'
import { PINNED } from '../src/shared/ollama/artifact'
import { GIB, OLLAMA_START_TIMEOUT_SECONDS } from '../src/shared/ollama/constants'
import { EXE, harness, OLLAMA_DIR, PROGRAM } from './support/ollama-fakes'

const installed = (overrides: Parameters<typeof harness>[0] = {}, version?: string) => {
  const h = harness(overrides)
  h.installProgram(version)
  const server = new OllamaServer(h.deps)
  server.reconcile()
  return { h, server }
}

describe('start', () => {
  it('AC-2.8 the executable is hashed before every start and no dialog is shown', async () => {
    const { h, server } = installed()
    await server.start()
    expect(h.confirms).toEqual([])
    expect(h.spawns).toHaveLength(1)
    expect(h.spawns[0]).toMatchObject({ exe: EXE, args: ['serve'], cwd: PROGRAM })
    expect(server.status()).toMatchObject({ state: 'running', version: PINNED.x64.version })
    expect(h.files.readJson(join(OLLAMA_DIR, 'server.json'))).toMatchObject({ pid: 4242, exe: EXE })

    // a tampered executable is never run
    for (const [overrides, version, failure] of [
      [{ exeSha: 'e'.repeat(64) }, undefined, 'untrusted'],
      [{}, '0.0.1', 'notPinned']
    ] as const) {
      const t = installed(overrides, version)
      await t.server.start()
      expect(t.h.spawns, failure).toEqual([])
      expect(t.server.status()).toMatchObject({ state: 'error', failure })
      expect(t.h.confirms).toEqual([])
    }
    const bad = installed({ exeSha: 'e'.repeat(64) })
    await bad.server.start()
    expect(bad.server.status().error).toContain('could not be trusted')

    // files that went missing after the last look
    const gone = installed()
    gone.h.files.rm(EXE)
    await gone.server.start()
    expect(gone.server.status()).toMatchObject({ state: 'error', failure: 'missingFiles' })
    expect(gone.h.spawns).toEqual([])

    // nothing installed: nothing to start
    const none = new OllamaServer(harness().deps)
    none.reconcile()
    await none.start()
    expect(none.status().state).toBe('not-installed')
  })

  it('AC-5.2 the server is spawned with the built environment', async () => {
    const { h, server } = installed({ ram: 32 * GIB })
    await server.start()
    const env = h.spawns[0].env
    expect(env.OLLAMA_HOST).toBe('127.0.0.1:21434')
    expect(env.OLLAMA_NO_CLOUD).toBe('1')
    expect(env.OLLAMA_MODELS).toBe(join(OLLAMA_DIR, 'models'))
    expect(env.USERPROFILE).toBe(join(OLLAMA_DIR, 'home'))
    expect(env.OLLAMA_CONTEXT_LENGTH).toBe('65536')
    expect(env).not.toHaveProperty('SECRET')
    // the provider reads the context the running server was started with, and nothing when it is not running
    expect(server.contextTokens()).toBe(65536)
    expect(server.settings()).toEqual({ installed: true, defaultModel: '' })
    await server.stop()
    expect(server.contextTokens()).toBeNull()
  })

  it('AC-2.5 a busy port ends in error and ends nobody', async () => {
    const messages = new Set<string>()
    for (const [port, failure] of [['ollama', 'portTakenOllama'], ['other', 'portTakenOther']] as const) {
      const { h, server } = installed({ port })
      await server.start()
      expect(h.spawns).toEqual([])
      expect(h.kills).toEqual([])
      expect(server.status()).toMatchObject({ state: 'error', failure })
      expect(server.status().error).toContain('21434')
      messages.add(server.status().error ?? '')
    }
    expect(messages.size).toBe(2)
  })

  it('AC-2.6 a server that never answers is killed after the start timeout', async () => {
    const { h, server } = installed({ healthy: false })
    const starting = server.start()
    await h.clock.advance((OLLAMA_START_TIMEOUT_SECONDS - 5) * 1000)
    expect(server.status().state).toBe('starting')
    await h.clock.advance(10_000)
    await starting
    expect(h.kills).toEqual([4242])
    expect(server.status()).toMatchObject({ state: 'error', failure: 'startTimeout' })
    expect(h.files.exists(join(OLLAMA_DIR, 'server.json'))).toBe(false)
  })
})

describe('stop, crash and shutdown', () => {
  it('AC-2.2 stop ends the whole tree and frees the port', async () => {
    const { h, server } = installed()
    await server.start()
    await server.stop()
    expect(h.kills).toEqual([4242])
    expect(server.status().state).toBe('stopped')
    expect(h.files.exists(join(OLLAMA_DIR, 'server.json'))).toBe(false)
    // the child's own exit after a stop is not a crash, and the port is free for the next start
    h.processes[0].exit(0)
    expect(server.status().state).toBe('stopped')
    await server.start()
    expect(h.spawns).toHaveLength(2)
    expect(server.status().state).toBe('running')
    // stopping what is not running is harmless
    await server.stop()
    await server.stop()
    expect(h.kills).toEqual([4242, 4242])
  })

  it('AC-2.3 a server that dies is reported, a pull fails, and nothing restarts', async () => {
    const { h, server } = installed()
    let died = 0
    server.onDied(() => died++)
    await server.start()
    h.processes[0].exit(1)
    expect(died).toBe(1)
    expect(server.status()).toMatchObject({ state: 'error', failure: 'crashed' })
    expect(server.status().error).toContain('server log tail')
    expect(h.files.exists(join(OLLAMA_DIR, 'server.json'))).toBe(false)
    await h.clock.advance(60_000)
    expect(h.spawns).toHaveLength(1)
    expect(server.buttons()).toMatchObject({ retry: true, start: false })

    // dying while it starts does not leave start waiting
    const early = installed({ healthy: false })
    const starting = early.server.start()
    await early.h.clock.advance(1000)
    early.h.processes[0].exit(1)
    await starting
    expect(early.server.status()).toMatchObject({ state: 'error', failure: 'crashed' })
    expect(early.h.kills).toEqual([])
  })

  it('AC-2.4 shutdown stops the server', async () => {
    const { h, server } = installed()
    await server.start()
    await server.shutdown()
    expect(h.kills).toEqual([4242])
    expect(server.status().state).toBe('stopped')
    await server.shutdown()
    expect(h.kills).toEqual([4242])

    // an install under way is aborted too
    const hang = (signal: AbortSignal): Promise<void> => new Promise((_, reject) => signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))))
    const fresh = harness({ downloadHook: hang })
    const other = new OllamaServer(fresh.deps)
    other.reconcile()
    const installing = other.install()
    await fresh.clock.advance(10)
    await other.shutdown()
    await installing
    expect(other.status().state).toBe('not-installed')
    expect(fresh.files.exists(join(OLLAMA_DIR, 'downloads'))).toBe(false)
  })
})

import { ProviderConfigError } from '../src/coordinator/providers/types'
import { OLLAMA_IDLE_STOP_MINUTES } from '../src/shared/ollama/constants'

describe('idle stop and on-demand start', () => {
  const MIN = 60_000
  const signal = new AbortController().signal

  it('AC-2.7 the idle stop fires and the next run starts it again', async () => {
    const { h, server } = installed()
    await server.start()
    // a status read is not activity
    for (let i = 0; i < OLLAMA_IDLE_STOP_MINUTES - 1; i++) {
      await h.clock.advance(MIN)
      server.status()
    }
    expect(server.status().state).toBe('running')
    // real activity moves the limit
    server.touch()
    await h.clock.advance((OLLAMA_IDLE_STOP_MINUTES - 1) * MIN)
    expect(server.status().state).toBe('running')
    await h.clock.advance(2 * MIN)
    expect(server.status().state).toBe('stopped')
    expect(h.kills).toEqual([4242])

    // the next run starts it again
    await server.ensureRunning({ model: 'qwen3:8b', signal })
    expect(server.status().state).toBe('running')
    expect(h.spawns).toHaveLength(2)

    // a run in progress is never idle; the idle time counts from its end
    const end = server.beginRun()
    await h.clock.advance(3 * OLLAMA_IDLE_STOP_MINUTES * MIN)
    expect(server.status().state).toBe('running')
    end()
    await h.clock.advance((OLLAMA_IDLE_STOP_MINUTES - 1) * MIN)
    expect(server.status().state).toBe('running')
    await h.clock.advance(2 * MIN)
    expect(server.status().state).toBe('stopped')
  })

  it('AC-2.7 the settings card (list, test) does not move the idle limit; a run does', async () => {
    const { h, server } = installed()
    await server.start()
    await h.clock.advance((OLLAMA_IDLE_STOP_MINUTES - 1) * MIN)
    await server.models(signal)
    await server.testConnection()
    await h.clock.advance(2 * MIN)
    expect(server.status().state).toBe('stopped')
  })

  it('AC-4.3 a run starts a stopped server, or fails with a pointer, and never installs', async () => {
    // already running: no second start
    const a = installed()
    await a.server.start()
    await a.server.ensureRunning({ model: 'm', signal })
    expect(a.h.spawns).toHaveLength(1)

    // concurrent runs share one start
    const b = installed()
    await Promise.all([b.server.ensureRunning({ model: 'm', signal }), b.server.ensureRunning({ model: 'm', signal })])
    expect(b.h.spawns).toHaveLength(1)

    // after a crash a run may start it again (it is the person's own action, BR-1)
    const c = installed()
    await c.server.start()
    c.h.processes[0].exit(1)
    await c.server.ensureRunning({ model: 'm', signal })
    expect(c.h.spawns).toHaveLength(2)

    // not installed: fails at once, downloads nothing, points to Settings
    const none = harness()
    const server = new OllamaServer(none.deps)
    server.reconcile()
    const error = await server.ensureRunning({ model: 'm', signal }).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(ProviderConfigError)
    expect((error as Error).message).toContain('Settings')
    expect(none.downloads).toEqual([])
    expect(none.fetches).toEqual([])
    expect(none.confirms).toEqual([])

    // the start fails: the plain message of the failure
    const d = installed({ exeSha: 'e'.repeat(64) })
    const failed = await d.server.ensureRunning({ model: 'm', signal }).catch((e: unknown) => e)
    expect(failed).toBeInstanceOf(ProviderConfigError)
    expect((failed as Error).message).toContain('could not be trusted')
  })
})

describe('a stop that arrives while the start is still before the spawn', () => {
  const gated = () => {
    const h = harness()
    h.installProgram()
    let release: () => void = () => {}
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const real = h.deps.hashFile
    const server = new OllamaServer({ ...h.deps, hashFile: async (path) => {
        await gate
        return real(path)
      } })
    server.reconcile()
    return { h, server, release }
  }
  const flush = async (): Promise<void> => {
    for (let i = 0; i < 20; i++) await Promise.resolve()
  }

  it('AC-2.4 stop() cancels the start: no process is spawned and the state is stopped', async () => {
    const { h, server, release } = gated()
    const starting = server.start()
    await flush()
    expect(server.status().state).toBe('starting')
    const stopping = server.stop()
    release()
    await Promise.all([stopping, starting])
    expect(h.spawns).toEqual([])
    expect(server.status().state).toBe('stopped')
  })

  it('AC-2.4 shutdown() leaves nothing behind when the app quits mid-start', async () => {
    const { h, server, release } = gated()
    const starting = server.start()
    await flush()
    const quitting = server.shutdown()
    release()
    await Promise.all([quitting, starting])
    expect(h.spawns).toEqual([])
  })

  it('AC-3.8 uninstall waits for a start under way and removes the program with no server left', async () => {
    const { h, server, release } = gated()
    const starting = server.start()
    await flush()
    const removing = server.uninstall({ deleteModels: false })
    release()
    await Promise.all([starting, removing])
    expect(h.spawns).toEqual([])
    expect(server.status().state).toBe('not-installed')
  })
})
