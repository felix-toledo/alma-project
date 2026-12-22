import { describe, expect, it } from 'vitest'
import { OllamaServer } from '../src/coordinator/ollama/server'
import { GIB } from '../src/shared/ollama/constants'
import { harness } from './support/ollama-fakes'

const running = async (overrides: Parameters<typeof harness>[0] = {}, initial: Parameters<typeof harness>[1] = {}) => {
  const h = harness(overrides, initial)
  h.installProgram()
  const server = new OllamaServer(h.deps)
  server.reconcile()
  await server.start()
  return { h, server }
}
const signal = new AbortController().signal

describe('models and connection', () => {
  it('AC-3.1 lists installed models with size', async () => {
    const { h, server } = await running({
      models: [
        { name: 'qwen3:8b', size: 5 * GIB, capabilities: ['completion', 'tools'], context: 40960 },
        { name: 'plain:1b', size: 1 * GIB, capabilities: ['completion'] },
        { name: 'odd:1b', size: 2 * GIB }
      ]
    })
    expect(await server.models(signal)).toEqual([
      { name: 'qwen3:8b', sizeBytes: 5 * GIB, tools: 'able', maxContext: 40960 },
      { name: 'plain:1b', sizeBytes: 1 * GIB, tools: 'not' },
      { name: 'odd:1b', sizeBytes: 2 * GIB, tools: 'unknown' }
    ])
    // empty list
    h.config.models.length = 0
    expect(await server.models(signal)).toEqual([])
    // a model whose metadata cannot be read is unknown, not an error
    h.config.models.push({ name: 'x:1b', size: GIB, capabilities: ['tools'] })
    h.config.showStatus = 500
    expect(await server.models(signal)).toEqual([{ name: 'x:1b', sizeBytes: GIB, tools: 'unknown' }])
    // malformed bodies become a plain error
    h.config.tagsBody = { models: 'nope' }
    await expect(server.models(signal)).rejects.toThrow(/could not read/)
    h.config.tagsBody = [1, 2]
    await expect(server.models(signal)).rejects.toThrow(/could not read/)
  })

  it('AC-4.6 test connection reports the count or the error and never starts the server', async () => {
    const { h, server } = await running({ models: [{ name: 'a', size: 1, capabilities: [] }, { name: 'b', size: 1 }] })
    expect(await server.testConnection()).toEqual({ ok: true, models: 2 })
    h.config.tagsBody = { nope: true }
    expect(await server.testConnection()).toMatchObject({ ok: false })

    // stopped: an error that says so, and no spawn
    await server.stop()
    const spawned = h.spawns.length
    const stopped = await server.testConnection()
    expect(stopped).toMatchObject({ ok: false })
    expect((stopped as { error: string }).error).toContain('not running')
    expect(h.spawns).toHaveLength(spawned)
    // not installed: the same, still nothing started
    const none = harness()
    const fresh = new OllamaServer(none.deps)
    fresh.reconcile()
    expect(await fresh.testConnection()).toMatchObject({ ok: false })
    expect(none.spawns).toEqual([])
    expect(none.fetches).toEqual([])
  })

  it('AC-3.1 a call made for a run counts as activity, a status read or the card list does not', async () => {
    const { h, server } = await running({ models: [{ name: 'a', size: 1, capabilities: [] }] })
    const minute = 60_000
    await h.clock.advance(9 * minute)
    server.status()
    await server.models(signal)
    await server.api().models(signal)
    await h.clock.advance(9 * minute)
    expect(server.status().state).toBe('running')
    await h.clock.advance(2 * minute)
    expect(server.status().state).toBe('stopped')
  })
})

import type { OllamaMessage } from '../src/coordinator/ollama/deps'
import { CURATED_MODELS } from '../src/shared/ollama/models'

const ndjson = (lines: unknown[], opts: { hang?: AbortSignal; stopAfter?: boolean } = {}): Response => {
  const encoder = new TextEncoder()
  let i = 0
  return new Response(
    new ReadableStream({
      async pull(controller) {
        if (i < lines.length) {
          const line = lines[i++]
          // a line split across two chunks, like a real socket
          const text = `${typeof line === 'string' ? line : JSON.stringify(line)}\n`
          controller.enqueue(encoder.encode(text.slice(0, 5)))
          controller.enqueue(encoder.encode(text.slice(5)))
        } else if (opts.hang) {
          await new Promise((_, reject) => opts.hang?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))))
        } else if (opts.stopAfter) controller.error(new TypeError('terminated'))
        else controller.close()
      }
    })
  )
}
const pullEvents = (messages: OllamaMessage[]) => messages.flatMap((m) => (m.type === 'ollama.pull' ? [m.pull] : []))
const settle = async (n = 60): Promise<void> => {
  for (let i = 0; i < n; i++) await Promise.resolve()
}

describe('pull', () => {
  it('AC-3.2 the pull continues while the window is closed and can be cancelled', async () => {
    const { h, server } = await running()
    h.config.pullResponse = (model) => {
      h.config.models.push({ name: model, size: GIB, capabilities: ['tools'] })
      return ndjson([
        { status: 'pulling manifest' },
        { status: 'pulling aa', digest: 'aa', total: 100 },
        { status: 'pulling aa', digest: 'aa', total: 100, completed: 50 },
        { status: 'pulling aa', digest: 'aa', total: 100, completed: 100 },
        { status: 'success' }
      ])
    }
    // nobody is listening: the pull is the coordinator's, not the window's
    expect(await server.pull('user/model:tag')).toEqual({ ok: true })
    await settle()
    const events = pullEvents(h.messages)
    expect(events[0]).toMatchObject({ model: 'user/model:tag', step: 'pulling manifest', fraction: null })
    expect(events.some((e) => e?.fraction === 0.5)).toBe(true)
    expect(events.at(-1)).toBeNull()
    expect(h.pulls).toEqual(['user/model:tag'])
    expect((await server.models(signal)).map((m) => m.name)).toContain('user/model:tag')

    // cancel
    const t = await running()
    t.h.config.pullResponse = (_m, s) => ndjson([{ status: 'pulling manifest' }, { status: 'pulling aa', digest: 'aa', total: 100, completed: 1 }], { hang: s })
    await t.server.pull('other/model')
    await settle()
    t.server.pullCancel()
    await settle()
    const last = pullEvents(t.h.messages).at(-1)
    expect(last).toMatchObject({ model: 'other/model', failure: 'cancelled' })
    expect(t.h.config.models).toEqual([])
    // the idle stop waits for a pull in progress
    const u = await running()
    u.h.config.pullResponse = (_m, s) => ndjson([{ status: 'pulling manifest' }], { hang: s })
    await u.server.pull('a/b')
    await settle()
    await u.h.clock.advance(60 * 60_000)
    expect(u.server.status().state).toBe('running')
    u.server.pullCancel()
  })

  it('AC-3.3 a failed or cancelled pull lists nothing new and keeps the partial', async () => {
    const failures: Array<[string, unknown[], { stopAfter?: boolean }, string]> = [
      ['offline', [{ error: 'pull model manifest: dial tcp: lookup registry.ollama.ai: no such host' }], {}, 'offline'],
      ['notFound', [{ error: 'pull model manifest: file does not exist' }], {}, 'notFound'],
      ['noDisk', [{ error: 'no space left on device' }], {}, 'noDisk'],
      ['other', [{ error: 'something unplanned' }], {}, 'other'],
      ['stopped', [{ status: 'pulling manifest' }], { stopAfter: true }, 'serverStopped']
    ]
    for (const [label, lines, opts, failure] of failures) {
      const { h, server } = await running()
      h.config.pullResponse = () => ndjson(lines, opts)
      await server.pull('user/model')
      await settle()
      const last = pullEvents(h.messages).at(-1)
      expect(last, label).toMatchObject({ model: 'user/model', failure })
      expect(last?.message, label).toBeTruthy()
      expect(h.config.models, label).toEqual([])
      if (failure === 'other') expect(last?.message).toContain('something unplanned')
    }
    // a second pull of the same name goes to the server again (it resumes from the partial it kept)
    const { h, server } = await running()
    let attempts = 0
    h.config.pullResponse = () => ndjson(++attempts === 1 ? [{ error: 'dial tcp: i/o timeout' }] : [{ status: 'success' }])
    await server.pull('user/model')
    await settle()
    await server.pull('user/model')
    await settle()
    expect(h.pulls).toEqual(['user/model', 'user/model'])
    expect(pullEvents(h.messages).at(-1)).toBeNull()

    // the server dying mid-pull fails it and nothing restarts
    const d = await running()
    d.h.config.pullResponse = (_m, s) => ndjson([{ status: 'pulling manifest' }], { hang: s })
    await d.server.pull('user/model')
    await settle()
    d.h.processes[0].exit(1)
    await settle()
    expect(pullEvents(d.h.messages).at(-1)).toMatchObject({ failure: 'serverStopped' })
    expect(d.h.spawns).toHaveLength(1)

    // stopping the server by hand ends the pull the same way
    const e = await running()
    e.h.config.pullResponse = (_m, s) => ndjson([{ status: 'pulling manifest' }], { hang: s })
    await e.server.pull('user/model')
    await settle()
    await e.server.stop()
    await settle()
    expect(pullEvents(e.h.messages).at(-1)).toMatchObject({ failure: 'serverStopped' })
  })

  it('AC-3.4 a pull refuses a name that is not the publisher\'s own, and one pull runs at a time', async () => {
    const { h, server } = await running()
    h.config.pullResponse = (_m, s) => ndjson([{ status: 'pulling manifest' }], { hang: s })
    for (const [name, reason] of [['hf.co/x/y', 'otherRegistry'], ['x:cloud', 'cloud'], ['', 'empty'], ['../m', 'path']] as const) expect(await server.pull(name)).toEqual({ ok: false, reason })
    expect(h.pulls).toEqual([])
    expect(await server.pull('a/b')).toEqual({ ok: true })
    expect(await server.pull('c/d')).toEqual({ ok: false, reason: 'busy' })
    server.pullCancel()
    await settle()
    // not running: refused with a reason, nothing started
    await server.stop()
    expect(await server.pull('a/b')).toEqual({ ok: false, reason: 'notRunning' })
    expect(h.spawns).toHaveLength(1)
  })

  it('AC-1.8 a pull fails before downloading when the disk is short', async () => {
    const curated = CURATED_MODELS[1]
    const need = curated.approxBytes + 2 * GIB
    const { h, server } = await running({ free: need - 1 })
    h.config.pullResponse = () => ndjson([{ status: 'success' }])
    await server.pull(curated.name)
    await settle()
    expect(h.pulls).toEqual([])
    const last = pullEvents(h.messages).at(-1)
    expect(last).toMatchObject({ failure: 'noDisk' })
    expect(last?.message).toContain((need / 1e9).toFixed(1))
    // a typed name has no size up front: the first layer totals decide, and the pull is cancelled with the partial kept
    const typed = await running({ free: 3 * GIB })
    let aborted = false
    typed.h.config.pullResponse = (_m, s) => {
      s?.addEventListener('abort', () => (aborted = true))
      return ndjson([{ status: 'pulling manifest' }, { status: 'pulling aa', digest: 'aa', total: 4 * GIB }], { hang: s })
    }
    await typed.server.pull('user/huge')
    await settle()
    expect(aborted).toBe(true)
    expect(pullEvents(typed.h.messages).at(-1)).toMatchObject({ failure: 'noDisk' })
    expect(typed.h.config.models).toEqual([])
  })
})

describe('remove and default', () => {
  it('AC-3.6 removing a model frees it and leaves profiles alone', async () => {
    const { h, server } = await running({ models: [{ name: 'a:1b', size: GIB, capabilities: ['tools'] }, { name: 'b:1b', size: GIB, capabilities: ['tools'] }] }, { defaultModel: 'a:1b' })
    expect(await server.remove('b:1b')).toEqual({ ok: true })
    expect((await server.models(signal)).map((m) => m.name)).toEqual(['a:1b'])
    expect(h.settings.ollama.defaultModel).toBe('a:1b')
    // removing the default clears it
    expect(await server.remove('a:1b')).toEqual({ ok: true })
    expect(h.settings.ollama).toEqual({ installed: true, defaultModel: '' })
    // an unknown model is a plain failure and nothing is cleared
    h.settings.ollama = { installed: true, defaultModel: 'keep:1b' }
    const missing = await server.remove('ghost:1b')
    expect(missing.ok).toBe(false)
    expect(h.settings.ollama.defaultModel).toBe('keep:1b')
    // stopped: nothing to ask
    await server.stop()
    expect((await server.remove('a:1b')).ok).toBe(false)
  })

  it('AC-4.5 the default model is chosen from the card, and only a name of the publisher can be', async () => {
    const { h, server } = await running()
    expect(server.setDefault('qwen3:8b')).toEqual({ ok: true })
    expect(h.settings.ollama).toEqual({ installed: true, defaultModel: 'qwen3:8b' })
    expect(server.setDefault('')).toEqual({ ok: true })
    expect(h.settings.ollama.defaultModel).toBe('')
    expect(server.setDefault('hf.co/x/y')).toEqual({ ok: false })
    expect(server.setDefault('x:cloud')).toEqual({ ok: false })
    expect(h.settings.ollama.defaultModel).toBe('')
  })
})
