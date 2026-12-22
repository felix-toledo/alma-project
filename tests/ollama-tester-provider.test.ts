// Independent requirement checks for spec 061: the provider, privacy and isolation rules.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { handleOllamaRequest } from '../src/coordinator/ollama/requests'
import { OllamaServer } from '../src/coordinator/ollama/server'
import { OllamaProvider, type LocalServerPort } from '../src/coordinator/providers/ollama'
import { ProviderConfigError, type TurnRequest } from '../src/coordinator/providers/types'
import { threadReaders } from '../src/shared/attach/readers'
import { costOf } from '../src/shared/company'
import { defaultSettings, isCloudProvider } from '../src/shared/defaults'
import { isPrivateHost } from '../src/shared/private-host'
import type { OllamaModelView } from '../src/shared/ollama/capability'
import { SECTION_STATUS, SETTINGS_REGISTRY } from '../src/shared/settings-registry'
import { harness } from './support/ollama-fakes'

const sse = (chunks: unknown[]): Response => new Response(`${chunks.map((c) => `data: ${JSON.stringify(c)}\n\n`).join('')}data: [DONE]\n\n`, { status: 200, headers: { 'content-type': 'text/event-stream' } })
const delta = (d: object, finish: string | null = null): object => ({ id: 'c', object: 'chat.completion.chunk', created: 1, model: 'm', choices: [{ index: 0, delta: d, finish_reason: finish }] })
const tool = { name: 'read_file', description: 'd', inputSchema: { type: 'object' } }
const req = (over: Partial<TurnRequest> = {}): TurnRequest =>
  ({ model: 'qwen3:8b', effort: 'high', system: 'sys', tools: [], messages: [{ id: 'm', role: 'user', content: [{ type: 'text', text: 'hello secret-conversation' }], createdAt: 1 }], signal: new AbortController().signal, onText: () => {}, onThinking: () => {}, onToolStart: () => {}, ...over }) as TurnRequest
const view = (name: string, tools: OllamaModelView['tools'] = 'able'): OllamaModelView => ({ name, sizeBytes: 1, tools })

function port(models: OllamaModelView[], over: { ensure?: () => Promise<void>; defaultModel?: string } = {}) {
  const live = { runs: 0, maxRuns: 0, touched: 0 }
  const server: LocalServerPort = {
    ensureRunning: async () => over.ensure?.(),
    api: () => ({ models: async () => models }),
    settings: () => ({ installed: true, defaultModel: over.defaultModel ?? '' }),
    contextTokens: () => 32768,
    beginRun: () => {
      live.runs++
      live.maxRuns = Math.max(live.maxRuns, live.runs)
      return () => void live.runs--
    },
    touch: () => void live.touched++
  }
  return { server, live }
}

describe('AC-5.1 the model call goes to loopback only, with no key', () => {
  const calls: Array<{ url: string; auth: string | null; all: string }> = []
  afterEach(() => {
    vi.unstubAllGlobals()
    calls.length = 0
    delete process.env.XAI_API_KEY
    delete process.env.OPENAI_API_KEY
  })
  const stub = (answer: () => Response): void => {
    vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
      const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined))
      calls.push({ url: String(input instanceof Request ? input.url : input), auth: headers.get('authorization'), all: JSON.stringify([...headers.entries()]) })
      return answer()
    })
  }

  it('AC-5.1 every request of a turn (with provider keys in the environment) goes to 127.0.0.1:21434 and carries no key', async () => {
    process.env.XAI_API_KEY = 'xai-SECRET-KEY'
    process.env.OPENAI_API_KEY = 'openai-SECRET-KEY'
    stub(() => sse([delta({ role: 'assistant', content: 'hi' }), delta({}, 'stop')]))
    const { server } = port([view('qwen3:8b')])
    const settings = defaultSettings('en')
    settings.providers.xai.apiKey = 'xai-STORED-KEY'
    const provider = new OllamaProvider(server, 'en')
    await provider.streamTurn(req())
    expect(calls.length).toBeGreaterThan(0)
    for (const c of calls) {
      expect(new URL(c.url).origin, c.url).toBe('http://127.0.0.1:21434')
      expect(c.all).not.toMatch(/SECRET|STORED/)
      expect(c.auth).toBe('Bearer ollama')
    }
  })

  it('BR-15 / AC-5.1 an installed cloud model is refused before any chat request leaves', async () => {
    stub(() => sse([delta({ content: 'x' }, 'stop')]))
    const { server } = port([view('gpt-oss:120b-cloud')])
    const provider = new OllamaProvider(server, 'en')
    await expect(provider.streamTurn(req({ model: 'gpt-oss:120b-cloud' }))).rejects.toBeInstanceOf(ProviderConfigError)
    expect(calls.filter((c) => c.url.includes('/chat/completions'))).toEqual([])
    // the same through the empty-field path (default model is a cloud one)
    const viaDefault = new OllamaProvider(port([view('kimi:cloud')], { defaultModel: 'kimi:cloud' }).server, 'en')
    await expect(viaDefault.streamTurn(req({ model: '' }))).rejects.toBeInstanceOf(ProviderConfigError)
    expect(calls.filter((c) => c.url.includes('/chat/completions'))).toEqual([])
  })

  it('BR-15 / AC-5.1 an installed cloud model is never "able" first pick for an empty profile', async () => {
    stub(() => sse([delta({ content: 'x' }, 'stop')]))
    const { server } = port([view('a-cloud-thing:latest'), view('z:cloud'), view('m:1b')])
    const provider = new OllamaProvider(server, 'en')
    // alphabetical first "able" is a:... which is not a cloud tag; but z:cloud must never be reached
    await provider.streamTurn(req({ model: '' }))
    for (const c of calls) expect(c.url).not.toMatch(/cloud/)
  })

  it('AC-5.1 a profile naming a hostile address instead of a model name never changes where the call goes', async () => {
    stub(() => sse([delta({ content: 'x' }, 'stop')]))
    const { server } = port([view('qwen3:8b')])
    const provider = new OllamaProvider(server, 'en')
    await expect(provider.streamTurn(req({ model: 'http://evil.example/v1' }))).rejects.toBeInstanceOf(ProviderConfigError)
    expect(calls.every((c) => new URL(c.url).hostname === '127.0.0.1')).toBe(true)
  })
})

describe('AC-4.4 / AC-4.5 which model runs', () => {
  it('AC-4.4 a model that is not installed fails naming it and pointing to Settings; nothing is downloaded', async () => {
    const h = harness({ models: [] })
    h.installProgram()
    const server = new OllamaServer(h.deps)
    server.reconcile()
    const provider = new OllamaProvider(server as unknown as LocalServerPort, 'en', { streamTurn: async () => { throw new Error('should not be called') }, review: async () => ({ verdict: 'allow', reason: '' }), listModels: async () => [] } as never)
    const error = await provider.streamTurn(req({ model: 'llama3.2:3b' })).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(ProviderConfigError)
    expect(String((error as Error).message)).toContain('llama3.2:3b')
    expect(String((error as Error).message)).toMatch(/Settings/)
    expect(h.downloads).toEqual([])
    expect(h.pulls).toEqual([])
  })

  it('AC-4.5 an empty field uses the default if installed, else the first tool-able alphabetically, else fails with a pointer', async () => {
    const seen: string[] = []
    const inner = { streamTurn: async (r: TurnRequest) => (seen.push(r.model), { content: [], stopReason: 'end_turn', model: r.model }), review: async () => ({ verdict: 'allow', reason: '' }), listModels: async () => [] }
    const models = [view('zz:1'), view('bb:1', 'unknown'), view('mm:1'), view('aa:1', 'not')]
    await new OllamaProvider(port(models, { defaultModel: 'bb:1' }).server, 'en', inner as never).streamTurn(req({ model: '' }))
    await new OllamaProvider(port(models, { defaultModel: 'gone:1' }).server, 'en', inner as never).streamTurn(req({ model: '  ' }))
    expect(seen).toEqual(['bb:1', 'mm:1'])
    const none = new OllamaProvider(port([view('aa:1', 'not'), view('bb:1', 'unknown')]).server, 'en', inner as never)
    const error = await none.streamTurn(req({ model: '' })).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(ProviderConfigError)
    expect(String((error as Error).message)).toMatch(/Settings/)
    const empty = await new OllamaProvider(port([]).server, 'en', inner as never).streamTurn(req({ model: '' })).catch((e: unknown) => e)
    expect(empty).toBeInstanceOf(ProviderConfigError)
  })

  it('AC-4.4 a missing model name without a tag finds its :latest', async () => {
    const seen: string[] = []
    const inner = { streamTurn: async (r: TurnRequest) => (seen.push(r.model), { content: [], stopReason: 'end_turn', model: r.model }), review: async () => ({ verdict: 'allow', reason: '' }), listModels: async () => [] }
    await new OllamaProvider(port([view('llama3.2:latest')]).server, 'en', inner as never).streamTurn(req({ model: 'llama3.2' }))
    expect(seen).toEqual(['llama3.2:latest'])
  })
})

describe('AC-4.7 / BR-10 text only', () => {
  const run = async (tools: OllamaModelView['tools'], withTools = true) => {
    const seen: TurnRequest[] = []
    const inner = { streamTurn: async (r: TurnRequest) => (seen.push(r), { content: [], stopReason: 'end_turn', model: r.model }), review: async () => ({ verdict: 'allow', reason: '' }), listModels: async () => [] }
    const result = await new OllamaProvider(port([view('m:1', tools)]).server, 'en', inner as never).streamTurn(req({ model: 'm:1', tools: withTools ? [tool] : [] }))
    return { seen, result }
  }
  it('AC-4.7 not-able and unknown offer the model no tool and show a one-line notice; able keeps its tools', async () => {
    for (const tools of ['not', 'unknown'] as const) {
      const { seen, result } = await run(tools)
      expect(seen[0].tools, tools).toEqual([])
      expect(result.notice, tools).toBeTruthy()
      expect(String(result.notice).split('\n')).toHaveLength(1)
    }
    const able = await run('able')
    expect(able.seen[0].tools).toHaveLength(1)
    expect(able.result.notice).toBeUndefined()
  })
  it('AC-4.7 a conversation with no tools at all does not claim anything about them', async () => {
    expect((await run('not', false)).result.notice).toBeUndefined()
  })
})

describe('US-4 abort and cleanup', () => {
  it('AC-2.7 a run that throws or is aborted still releases the idle hold', async () => {
    const t = port([view('m:1')])
    const aborted = new AbortController()
    const inner = { streamTurn: async () => { aborted.abort(); throw new DOMException('aborted', 'AbortError') }, review: async () => ({ verdict: 'allow', reason: '' }), listModels: async () => [] }
    const provider = new OllamaProvider(t.server, 'en', inner as never)
    await expect(provider.streamTurn(req({ model: 'm:1', signal: aborted.signal }))).rejects.toBeTruthy()
    expect(t.live.runs).toBe(0)
    const failing = new OllamaProvider(port([view('m:1')], { ensure: async () => { throw new ProviderConfigError('x') } }).server, 'en', inner as never)
    await expect(failing.streamTurn(req({ model: 'm:1' }))).rejects.toBeTruthy()
    const t2 = port([], { ensure: async () => { throw new ProviderConfigError('x') } })
    await new OllamaProvider(t2.server, 'en', inner as never).streamTurn(req()).catch(() => {})
    expect(t2.live.runs).toBe(0)
  })
  it('AC-4.2 a local server that answers 5xx is a plain error, not a hang or a crash', async () => {
    vi.stubGlobal('fetch', async () => new Response('{"error":"boom"}', { status: 500 }))
    try {
      const provider = new OllamaProvider(port([view('m:1')]).server, 'en')
      await expect(provider.streamTurn(req({ model: 'm:1' }))).rejects.toBeTruthy()
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

describe('AC-4.9 / AC-4.10 / AC-5.5 / AC-5.6 isolation', () => {
  it('AC-4.9 an agent on Ollama makes the attachment readers cloud-free and ollama is not a cloud provider', () => {
    const settings = defaultSettings('en')
    const agent = { ...settings.agents[0], provider: 'ollama' as const, model: 'm:1' }
    settings.agents = [agent]
    expect(isCloudProvider('ollama')).toBe(false)
    expect(threadReaders(settings, { agentId: agent.id, model: undefined } as never, false, {})).toEqual([])
  })
  it('AC-4.10 company usage is cost zero at any size', () => {
    expect(costOf('ollama', { inputTokens: 9e9, outputTokens: 9e9, cacheReadTokens: 5e9 } as never, undefined)).toBe(0)
    expect(costOf('anthropic', { inputTokens: 1000, outputTokens: 1000 } as never, undefined)).toBeGreaterThan(0)
  })
  it('AC-5.5 the web tools refuse the server\'s address however it is written', () => {
    for (const host of ['127.0.0.1', 'localhost', '[::1]', '127.1', '0.0.0.0', '2130706433', '0x7f.0.0.1', 'LOCALHOST', 'localhost.', '[::ffff:127.0.0.1]']) expect(isPrivateHost(new URL(`http://${host}:21434/`).hostname), host).toBe(true)
  })
  it('AC-5.6 the settings tool cannot reach the feature section nor any download', () => {
    expect(SECTION_STATUS.ollama).toBe('excluded')
    expect(JSON.stringify(SETTINGS_REGISTRY.map((d) => d.id))).not.toMatch(/ollama/i)
  })
  it('AC-5.6 the stored settings have no address, key or path field', () => {
    expect(Object.keys(defaultSettings('en').ollama).sort()).toEqual(['defaultModel', 'installed'])
  })
})

describe('Constitution V: the only door is typed and validated', () => {
  it('AC-6.3 a malformed model field or hostile request does nothing', async () => {
    const h = harness()
    h.installProgram()
    const server = new OllamaServer(h.deps)
    server.reconcile()
    await server.start()
    for (const bad of [{ method: 'ollama.pull' }, { method: 'ollama.pull', model: 5 }, { method: 'ollama.pull', model: 'x'.repeat(5000) }] as never[]) expect(await handleOllamaRequest(server, bad)).toMatchObject({ ok: false })
    expect(await handleOllamaRequest(server, { method: 'ollama.remove', model: 5 } as never)).toEqual({ ok: false })
    expect(await handleOllamaRequest(server, { method: 'ollama.uninstall' } as never)).toBeNull()
    expect(server.status().state).toBe('running')
    expect(h.pulls).toEqual([])
    expect(await handleOllamaRequest(server, { method: 'ollama.nonsense' } as never)).toBeNull()
  })
})
