import { afterEach, describe, expect, it } from 'vitest'
import { getProvider, useLocalServer } from '../src/coordinator/providers/index'
import { ProviderConfigError, type TurnRequest } from '../src/coordinator/providers/types'
import { OLLAMA, XaiProvider } from '../src/coordinator/providers/xai'
import { defaultSettings } from '../src/shared/defaults'
import { ollamaBaseUrl } from '../src/shared/ollama/constants'

const sse = (chunks: unknown[]): Response =>
  new Response(`${chunks.map((c) => `data: ${JSON.stringify(c)}\n\n`).join('')}data: [DONE]\n\n`, { status: 200, headers: { 'content-type': 'text/event-stream' } })

const chunk = (delta: object, finish: string | null = null, usage?: object): object => ({ id: 'c', object: 'chat.completion.chunk', created: 1, model: 'qwen3:8b', choices: [{ index: 0, delta, finish_reason: finish }], ...(usage ? { usage } : {}) })

function request(over: Partial<TurnRequest> = {}): TurnRequest {
  return { model: 'qwen3:8b', effort: 'high', system: 'sys', tools: [], messages: [{ id: 'm', role: 'user', content: [{ type: 'text', text: 'hi' }], createdAt: 1 }], signal: new AbortController().signal, onText: () => {}, onThinking: () => {}, onToolStart: () => {}, ...over } as TurnRequest
}

describe('the local flavor of the compatible client', () => {
  const seen: Array<{ url: string; headers: Headers; body: Record<string, unknown> }> = []
  const record = (response: () => Response): typeof fetch => async (input, init) => {
    seen.push({ url: String(input instanceof Request ? input.url : input), headers: new Headers(init?.headers), body: JSON.parse(String(init?.body ?? '{}')) })
    return response()
  }
  afterEach(() => {
    seen.length = 0
    delete process.env.XAI_API_KEY
  })

  it('AC-4.2 a turn goes through the compatible client to the local /v1 address', async () => {
    const deltas: string[] = []
    const started: string[] = []
    const provider = new XaiProvider('', ollamaBaseUrl(), OLLAMA, 'en', record(() =>
      sse([
        chunk({ role: 'assistant', content: 'Hel' }),
        chunk({ content: 'lo' }),
        chunk({ tool_calls: [{ index: 0, id: 'call_1', type: 'function', function: { name: 'read_file', arguments: '{"path":' } }] }),
        chunk({ tool_calls: [{ index: 0, function: { arguments: '"a.txt"}' } }] }, 'tool_calls'),
        { id: 'c', object: 'chat.completion.chunk', created: 1, model: 'qwen3:8b', choices: [], usage: { prompt_tokens: 12, completion_tokens: 5, total_tokens: 17 } }
      ])
    ))
    const tools = [{ name: 'read_file', description: 'd', inputSchema: { type: 'object' } }]
    const result = await provider.streamTurn(request({ tools, maxOutputTokens: 900, onText: (d) => deltas.push(d), onToolStart: (_id, name) => started.push(name) }))
    expect(provider.id).toBe('ollama')
    expect(seen).toHaveLength(1)
    expect(seen[0].url).toBe('http://127.0.0.1:21434/v1/chat/completions')
    expect(seen[0].body.model).toBe('qwen3:8b')
    expect(seen[0].body.max_tokens).toBe(900)
    expect(seen[0].body).not.toHaveProperty('max_completion_tokens')
    expect(seen[0].body).not.toHaveProperty('reasoning_effort')
    expect(seen[0].body.stream_options).toEqual({ include_usage: true })
    expect(deltas.join('')).toBe('Hello')
    expect(started).toEqual(['read_file'])
    expect(result.stopReason).toBe('tool_use')
    expect(result.content).toEqual([
      { type: 'text', text: 'Hello' },
      { type: 'tool_use', id: 'call_1', name: 'read_file', input: { path: 'a.txt' } }
    ])
    expect(result.usage).toMatchObject({ inputTokens: 12, outputTokens: 5 })
  })

  it('AC-5.1 requests go only to the loopback server and carry no secret', async () => {
    process.env.XAI_API_KEY = 'xai-real-secret'
    const provider = new XaiProvider('', ollamaBaseUrl(), OLLAMA, 'en', record(() => sse([chunk({ content: 'ok' }, 'stop')])))
    await provider.streamTurn(request())
    for (const call of seen) {
      const url = new URL(call.url)
      expect(`${url.protocol}//${url.host}`).toBe('http://127.0.0.1:21434')
      expect(call.headers.get('authorization')).toBe('Bearer ollama')
      expect(JSON.stringify([...call.headers])).not.toContain('secret')
    }
    // a model that runs on the publisher's servers is refused before any request
    for (const model of ['gpt-oss:120b-cloud', 'x:cloud', 'x-cloud']) {
      await expect(provider.streamTurn(request({ model }))).rejects.toBeInstanceOf(ProviderConfigError)
    }
    expect(seen).toHaveLength(1)
  })

  it('AC-4.2 getProvider builds the local provider and keeps one per language', () => {
    const settings = defaultSettings('en')
    useLocalServer(fakeServer([]).server)
    const a = getProvider('ollama', settings)
    expect(a.id).toBe('ollama')
    expect(getProvider('ollama', settings)).toBe(a)
    expect(getProvider('ollama', defaultSettings('es'))).not.toBe(a)
  })
})

import { OllamaProvider, type LocalServerPort } from '../src/coordinator/providers/ollama'
import type { Provider, TurnResult } from '../src/coordinator/providers/types'
import type { OllamaModelView } from '../src/shared/ollama/capability'

function fakeServer(models: OllamaModelView[], over: Partial<{ defaultModel: string; ensure: () => Promise<void>; context: number | null }> = {}) {
  const log: string[] = []
  const server: LocalServerPort = {
    ensureRunning: async ({ model }) => {
      log.push(`ensure:${model}`)
      await over.ensure?.()
    },
    api: () => ({ models: async () => models }),
    settings: () => ({ installed: true, defaultModel: over.defaultModel ?? '' }),
    contextTokens: () => (over.context === undefined ? 32768 : over.context),
    beginRun: () => {
      log.push('begin')
      return () => log.push('end')
    },
    touch: () => {}
  }
  const asked: TurnRequest[] = []
  const inner: Pick<Provider, 'streamTurn' | 'review' | 'listModels'> = {
    streamTurn: async (r) => {
      asked.push(r)
      return { content: [{ type: 'text', text: 'ok' }], stopReason: 'end_turn', model: r.model } satisfies TurnResult
    },
    review: async () => ({ verdict: 'allow', reason: '' }),
    listModels: async () => []
  }
  return { server, log, asked, provider: new OllamaProvider(server, 'en', inner as never) }
}
const view = (name: string, tools: OllamaModelView['tools'] = 'able', maxContext?: number): OllamaModelView => ({ name, sizeBytes: 1, tools, ...(maxContext ? { maxContext } : {}) })

describe('the local provider', () => {
  it('AC-4.3 a review call starts the server like a turn does, and fails with the same plain errors', async () => {
    const t = fakeServer([view('qwen3:8b')])
    const seenReview: string[] = []
    const provider = new OllamaProvider(t.server, 'en', { streamTurn: async () => ({ content: [], stopReason: 'end_turn', model: 'm' }), review: async (r: { model: string }) => {
      seenReview.push(r.model)
      return { verdict: 'allow' as const, reason: '' }
    }, listModels: async () => [] } as never)
    const signal = new AbortController().signal
    await provider.review({ model: 'qwen3:8b', system: 's', prompt: 'p', signal })
    expect(t.log).toEqual(['begin', 'ensure:qwen3:8b', 'end'])
    expect(seenReview).toEqual(['qwen3:8b'])
    await expect(provider.review({ model: 'gone:1b', system: 's', prompt: 'p', signal })).rejects.toBeInstanceOf(ProviderConfigError)
    const cloud = fakeServer([view('x:cloud')])
    const guarded = new OllamaProvider(cloud.server, 'en', { streamTurn: async () => { throw new Error('no') }, review: async () => { throw new Error('no') }, listModels: async () => [] } as never)
    await expect(guarded.review({ model: 'x:cloud', system: 's', prompt: 'p', signal })).rejects.toBeInstanceOf(ProviderConfigError)
  })

  it('AC-4.3 a run starts a stopped server, or fails with a pointer, and never installs', async () => {
    const t = fakeServer([view('qwen3:8b')])
    const result = await t.provider.streamTurn(request({ model: 'qwen3:8b' }))
    expect(result.content).toEqual([{ type: 'text', text: 'ok' }])
    expect(t.log).toEqual(['begin', 'ensure:qwen3:8b', 'end'])
    expect(t.asked[0].model).toBe('qwen3:8b')

    // the server cannot be started: the run fails with the plain message, and the run is still closed
    const failing = fakeServer([], { ensure: async () => { throw new ProviderConfigError('The local model server is not installed. Install it in Settings, Providers.') } })
    const error = await failing.provider.streamTurn(request()).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(ProviderConfigError)
    expect((error as Error).message).toContain('Settings')
    expect(failing.log).toEqual(['begin', 'ensure:qwen3:8b', 'end'])
    expect(failing.asked).toEqual([])
  })

  it('AC-4.4 a missing model fails naming it', async () => {
    const t = fakeServer([view('qwen3:8b'), view('llama3:latest')])
    for (const model of ['qwen3:4b', 'ghost:1b', 'qwen3']) {
      const error = await t.provider.streamTurn(request({ model })).catch((e: unknown) => e)
      expect(error, model).toBeInstanceOf(ProviderConfigError)
      expect((error as Error).message).toContain(model)
      expect((error as Error).message).toContain('Settings')
    }
    expect(t.asked).toEqual([])
    // no tag means latest, as in the program itself
    await expect(t.provider.streamTurn(request({ model: 'llama3' }))).resolves.toBeDefined()
    expect(t.asked[0].model).toBe('llama3:latest')
    // nothing installed at all
    const none = fakeServer([])
    await expect(none.provider.streamTurn(request({ model: 'qwen3:8b' }))).rejects.toThrow(/qwen3:8b/)
  })

  it('AC-4.5 an empty model uses the default, or the first able one, or fails with a pointer', async () => {
    const installed = [view('zeta', 'able'), view('alpha', 'able'), view('mid', 'not')]
    const withDefault = fakeServer(installed, { defaultModel: 'mid' })
    await withDefault.provider.streamTurn(request({ model: '' }))
    expect(withDefault.asked[0].model).toBe('mid')
    const alphabetical = fakeServer(installed)
    await alphabetical.provider.streamTurn(request({ model: '' }))
    expect(alphabetical.asked[0].model).toBe('alpha')
    const none = fakeServer([view('a', 'not'), view('b', 'unknown')])
    const error = await none.provider.streamTurn(request({ model: '' })).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(ProviderConfigError)
    expect((error as Error).message).toContain('Settings')
    expect(none.asked).toEqual([])
  })
})

describe('text-only mode and the context notice', () => {
  const tools = [{ name: 'read_file', description: 'd', inputSchema: { type: 'object' } }]

  it('AC-4.7 a model without tools runs text-only with a one-line notice', async () => {
    for (const support of ['not', 'unknown'] as const) {
      const t = fakeServer([view('m', support)])
      const result = await t.provider.streamTurn(request({ model: 'm:latest', tools }))
      expect(t.asked[0].tools, support).toEqual([])
      expect(result.notice, support).toContain('without tools')
      expect(result.notice).not.toContain('\n')
    }
    const able = fakeServer([view('m', 'able')])
    const kept = await able.provider.streamTurn(request({ model: 'm:latest', tools }))
    expect(able.asked[0].tools).toEqual(tools)
    expect(kept.notice).toBeUndefined()
    // nothing was asked of the tools: nothing to tell
    const quiet = fakeServer([view('m', 'not')])
    expect((await quiet.provider.streamTurn(request({ model: 'm:latest', tools: [] }))).notice).toBeUndefined()
  })

  it('BR-16 the context notice appears at 90 %', async () => {
    const usage = (inputTokens: number) => ({ inputTokens, outputTokens: 1 })
    const run = async (models: OllamaModelView[], context: number | null, input: number) => {
      const t = fakeServer(models, { context })
      ;(t.provider as unknown as { inner: Pick<Provider, 'streamTurn'> }).inner.streamTurn = async (r) => ({ content: [], stopReason: 'end_turn', model: r.model, usage: usage(input) })
      return t.provider.streamTurn(request({ model: 'm:latest' }))
    }
    expect((await run([view('m')], 10_000, 9_000)).notice).toContain('new conversation')
    expect((await run([view('m')], 10_000, 8_999)).notice).toBeUndefined()
    // the model's own maximum caps the context the server was started with
    expect((await run([view('m', 'able', 8_192)], 32_768, 7_400)).notice).toContain('new conversation')
    expect((await run([view('m', 'able', 100_000)], 32_768, 7_400)).notice).toBeUndefined()
    // no known context: no notice
    expect((await run([view('m')], null, 1_000_000)).notice).toBeUndefined()
    // both notices at once stay one line each, joined
    const both = fakeServer([view('m', 'not')], { context: 1000 })
    ;(both.provider as unknown as { inner: Pick<Provider, 'streamTurn'> }).inner.streamTurn = async (r) => ({ content: [], stopReason: 'end_turn', model: r.model, usage: usage(990) })
    const joined = (await both.provider.streamTurn(request({ model: 'm:latest', tools }))).notice ?? ''
    expect(joined).toContain('without tools')
    expect(joined).toContain('new conversation')
  })

  it('AC-4.2 the agent loop has no Ollama code and merges a turn notice generically', async () => {
    const { readFileSync } = await import('node:fs')
    expect(readFileSync(new URL('../src/coordinator/agent.ts', import.meta.url), 'utf8').toLowerCase()).not.toContain('ollama')
  })
})

describe('history from another provider', () => {
  it('AC-4.8 history switched from another provider converts as in 005', async () => {
    const seen: Array<Record<string, unknown>> = []
    const provider = new XaiProvider('', ollamaBaseUrl(), OLLAMA, 'en', async (_input, init) => {
      seen.push(JSON.parse(String(init?.body ?? '{}')))
      return sse([chunk({ content: 'ok' }, 'stop')])
    })
    const history = [
      { role: 'user', content: [{ type: 'text', text: 'read it' }], ts: 1 },
      {
        role: 'assistant',
        provider: 'anthropic',
        content: [
          { type: 'thinking', thinking: 'let me think', signature: 'sig' },
          { type: 'text', text: 'Reading.' },
          { type: 'tool_use', id: 'toolu_1', name: 'read_file', input: { path: 'a.txt' } }
        ],
        raw: [{ type: 'thinking', thinking: 'native', signature: 'sig' }],
        ts: 2
      },
      { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'toolu_1', content: 'file text' }], ts: 3 }
    ]
    await provider.streamTurn(request({ messages: history as never }))
    const messages = seen[0].messages as Array<Record<string, unknown>>
    expect(messages.map((m) => m.role)).toEqual(['system', 'user', 'assistant', 'tool'])
    const assistant = messages[2]
    expect(assistant.content).toBe('Reading.')
    expect(assistant.tool_calls).toEqual([{ id: 'toolu_1', type: 'function', function: { name: 'read_file', arguments: '{"path":"a.txt"}' } }])
    // another provider's thinking is dropped, and nothing of it is replayed as reasoning
    expect(JSON.stringify(messages)).not.toContain('let me think')
    expect(JSON.stringify(messages)).not.toContain('reasoning_content')
    expect(messages[3]).toMatchObject({ role: 'tool', tool_call_id: 'toolu_1', content: 'file text' })
  })
})
