// Independent requirement checks for spec 061, pure rules (written from the spec's §4-§6 only).
import { describe, expect, it } from 'vitest'
import { en } from '../src/shared/i18n/en'
import { es } from '../src/shared/i18n/es'
import { isAllowedDownloadHost, PINNED, pickArtifact, releaseAssetUrl, signerMatches } from '../src/shared/ollama/artifact'
import { toolSupport } from '../src/shared/ollama/capability'
import { GIB, OLLAMA_CONTEXT_NOTICE_PERCENT, OLLAMA_IDLE_STOP_MINUTES, OLLAMA_LOOPBACK, OLLAMA_PORT, ollamaBaseUrl } from '../src/shared/ollama/constants'
import { contextNotice, contextTokensFor } from '../src/shared/ollama/context'
import { serverEnv } from '../src/shared/ollama/env'
import { isIdle } from '../src/shared/ollama/idle'
import { checkModelName } from '../src/shared/ollama/model-name'
import { CURATED_MODELS, pickEmptyModel, recommendedFor, tierFor } from '../src/shared/ollama/models'
import { classifyPullError, foldPull, pullDiskViolation, pullFraction, splitNdjson } from '../src/shared/ollama/progress'
import { checkMachine, modelDiskNeed, OLLAMA_PROGRAM_DISK_NEED } from '../src/shared/ollama/requirements'
import { sanitizeOllamaSettings } from '../src/shared/ollama/settings'
import { buttonsFor, nextState } from '../src/shared/ollama/status'
import type { OllamaState } from '../src/shared/ollama/types'

const curated = CURATED_MODELS.map((m) => m.name)

describe('AC-1.10 artifact by architecture', () => {
  it('AC-1.10 x64 and arm64 get a base ZIP, everything else gets none', () => {
    expect(pickArtifact('x64')?.file).toBe('ollama-windows-amd64.zip')
    expect(pickArtifact('arm64')?.file).toBe('ollama-windows-arm64.zip')
    for (const arch of ['ia32', 'arm', 'ppc64', 's390x', '', 'X64', 'x86', 'amd64', ' x64']) expect(pickArtifact(arch), arch).toBeNull()
  })
  it('AC-1.10 never the installer and never a GPU variant', () => {
    for (const arch of ['x64', 'arm64'] as const) {
      const p = PINNED[arch]
      expect(p.file).toMatch(/^ollama-windows-(amd64|arm64)\.zip$/)
      expect(releaseAssetUrl(p)).not.toMatch(/Setup|\.exe$|rocm|cuda|jetpack/i)
      expect(p.zipSha256).toMatch(/^[0-9a-f]{64}$/)
      expect(p.exeSha256).toMatch(/^[0-9a-f]{64}$/)
    }
  })
  it('AC-1.2 a download redirect to a look-alike or plain-http host is refused', () => {
    for (const url of ['https://github.com/ollama/x.zip', 'https://objects.githubusercontent.com/a', 'https://release-assets.githubusercontent.com/a']) expect(isAllowedDownloadHost(url), url).toBe(true)
    for (const url of ['http://github.com/a', 'https://evilgithub.com/a', 'https://github.com.evil.io/a', 'https://githubusercontent.com.evil.io/a', 'https://evilgithubusercontent.com/a', 'https://user:pw@github.com/a', 'ftp://github.com/a', 'file:///c:/x', 'not a url', '']) expect(isAllowedDownloadHost(url), url).toBe(false)
  })
  it('AC-1.5 the signer must match the whole CN', () => {
    expect(signerMatches('CN=Ollama Inc., O=Ollama Inc.', PINNED.x64)).toBe(true)
    expect(signerMatches('CN=Not Ollama Inc., O=x', PINNED.x64)).toBe(false)
    expect(signerMatches('CN=Ollama Inc.Evil', PINNED.x64)).toBe(false)
    expect(signerMatches('O=Ollama Inc.', PINNED.x64)).toBe(false)
    expect(signerMatches('', PINNED.x64)).toBe(false)
  })
})

describe('AC-1.7 / AC-1.8 requirements and boundaries', () => {
  const p = PINNED.x64
  const need = OLLAMA_PROGRAM_DISK_NEED(p.zipBytes, p)
  it('AC-1.7 disk: exactly the need passes, one byte less blocks, and it counts archive + unzipped (not twice the archive)', () => {
    expect(need).toBe(p.zipBytes + p.unzippedBytes)
    expect(need).toBeGreaterThan(2 * p.zipBytes)
    expect(checkMachine({ arch: 'x64', ramBytes: 16 * GIB, freeBytes: need, archiveBytes: null }).blockers).toEqual([])
    const short = checkMachine({ arch: 'x64', ramBytes: 16 * GIB, freeBytes: need - 1, archiveBytes: null })
    expect(short.blockers).toEqual([{ kind: 'disk', needBytes: need, freeBytes: need - 1 }])
  })
  it('AC-1.7 uses the archive size read at the click when there is one', () => {
    const bigger = p.zipBytes + 1_000_000
    const r = checkMachine({ arch: 'x64', ramBytes: 16 * GIB, freeBytes: need, archiveBytes: bigger })
    expect(r.blockers).toHaveLength(1)
  })
  it('AC-1.7 an unsupported architecture blocks; ARM64 does not', () => {
    expect(checkMachine({ arch: 'ia32', ramBytes: 64 * GIB, freeBytes: 1e13, archiveBytes: null }).blockers).toEqual([{ kind: 'arch' }])
    expect(checkMachine({ arch: 'arm64', ramBytes: 16 * GIB, freeBytes: 1e13, archiveBytes: null }).blockers).toEqual([])
    const arm = checkMachine({ arch: 'arm64', ramBytes: 16 * GIB, freeBytes: PINNED.arm64.zipBytes + PINNED.arm64.unzippedBytes, archiveBytes: null })
    expect(arm.blockers).toEqual([])
  })
  it('AC-1.7 low memory warns (8 GiB exactly does not) and never blocks; the video-card warning is not applied', () => {
    const at = (ram: number) => checkMachine({ arch: 'x64', ramBytes: ram, freeBytes: 1e13, archiveBytes: null })
    expect(at(8 * GIB).warnings).toEqual([])
    expect(at(8 * GIB - 1).warnings).toEqual([{ kind: 'ram', ramBytes: 8 * GIB - 1 }])
    expect(at(1 * GIB).blockers).toEqual([])
    expect(at(0).warnings).toHaveLength(1)
  })
  it('AC-1.8 a model needs its size plus 2 GiB; the boundary is exact', () => {
    expect(modelDiskNeed(1000)).toBe(1000 + 2 * GIB)
    expect(pullDiskViolation({ totalsSeen: 1000, freeBytes: 1000 + 2 * GIB })).toBeNull()
    expect(pullDiskViolation({ totalsSeen: 1000, freeBytes: 1000 + 2 * GIB - 1 })).toEqual({ needBytes: 1000 + 2 * GIB, freeBytes: 1000 + 2 * GIB - 1 })
    expect(pullDiskViolation({ totalsSeen: 0, freeBytes: 0 })).toBeNull()
  })
})

describe('AC-2.1 status and buttons', () => {
  const machine = checkMachine({ arch: 'x64', ramBytes: 16 * GIB, freeBytes: 1e13, archiveBytes: null })
  const blocked = checkMachine({ arch: 'ia32', ramBytes: 16 * GIB, freeBytes: 1e13, archiveBytes: null })
  it('AC-2.1 buttons follow the status, one primary action each', () => {
    const b = (state: OllamaState, m = machine) => buttonsFor({ state, updateAvailable: false }, m)
    expect(b('not-installed').install).toBe(true)
    expect(b('not-installed', blocked).install).toBe(false)
    expect(b('stopped')).toMatchObject({ start: true, stop: false, install: false })
    expect(b('running')).toMatchObject({ stop: true, start: false, install: false })
    expect(b('error')).toMatchObject({ retry: true, install: false })
    expect(b('installing')).toMatchObject({ cancel: true, install: false, start: false, stop: false })
  })
  it('AC-1.9 the update button exists only with a different pinned version, on stopped or error', () => {
    expect(buttonsFor({ state: 'stopped', updateAvailable: true }, machine).update).toBe(true)
    expect(buttonsFor({ state: 'running', updateAvailable: true }, machine).update).toBe(false)
    expect(buttonsFor({ state: 'stopped', updateAvailable: false }, machine).update).toBe(false)
  })
  it('AC-2.3 a death while running or starting is an error and nothing else restarts it', () => {
    expect(nextState('running', { type: 'died' })).toBe('error')
    expect(nextState('starting', { type: 'died' })).toBe('error')
    expect(nextState('error', { type: 'healthy' })).toBe('error')
    expect(nextState('stopped', { type: 'died' })).toBe('stopped')
  })
  it('AC-1.6 cancelling a first install returns to not-installed; a hostile event order cannot start from nowhere', () => {
    expect(nextState('installing', { type: 'cancelled', hadProgram: false })).toBe('not-installed')
    expect(nextState('not-installed', { type: 'healthy' })).toBe('not-installed')
    expect(nextState('not-installed', { type: 'start' })).toBe('not-installed')
    expect(nextState('installing', { type: 'start' })).toBe('installing')
  })
})

describe('AC-2.7 idle', () => {
  const MIN = 60_000
  it('AC-2.7 idle exactly at the limit, never with a run or a pull going', () => {
    const base = { nowMs: OLLAMA_IDLE_STOP_MINUTES * MIN, lastActivityMs: 0, runs: 0, pulls: 0 }
    expect(isIdle(base)).toBe(true)
    expect(isIdle({ ...base, nowMs: base.nowMs - 1 })).toBe(false)
    expect(isIdle({ ...base, runs: 1 })).toBe(false)
    expect(isIdle({ ...base, pulls: 1 })).toBe(false)
  })
})

describe('AC-3.4 / BR-15 model names', () => {
  it('AC-3.4 the curated names and plain library names pass', () => {
    for (const name of [...curated, 'llama3.2:3b', 'qwen3', 'mistral:7b-instruct-q4_K_M', 'someuser/some-model:latest']) expect(checkModelName(name, curated).ok, name).toBe(true)
  })
  it('AC-3.4 other registries, paths, URLs and cloud models are refused', () => {
    const refused: Array<[string, string]> = [
      ['hf.co/user/model', 'otherRegistry'],
      ['hf.co/model', 'otherRegistry'],
      ['registry.example.com/library/x', 'otherRegistry'],
      ['localhost:5000/x', 'otherRegistry'],
      ['a/b/c', 'otherRegistry'],
      ['C:\\models\\x.gguf', 'path'],
      ['c:/models/x.gguf', 'path'],
      ['\\\\server\\share\\x', 'path'],
      ['/etc/passwd', 'path'],
      ['../x', 'path'],
      ['a/../b', 'path'],
      ['gpt-oss:120b-cloud', 'cloud'],
      ['qwen3-coder:480b-cloud', 'cloud'],
      ['kimi:cloud', 'cloud'],
      ['KIMI:CLOUD', 'cloud'],
      ['  x:cloud  ', 'cloud'],
      ['', 'empty'],
      ['   ', 'empty'],
      ['http://evil/x', 'malformed'],
      ['file:///c:/x', 'malformed'],
      ['model name with spaces', 'malformed'],
      ['mod\nel', 'malformed'],
      ['mödel', 'malformed'],
      ['a'.repeat(201), 'malformed']
    ]
    for (const [name, reason] of refused) {
      const verdict = checkModelName(name, curated)
      expect(verdict.ok, name).toBe(false)
      if (!verdict.ok) expect(verdict.reason, name).toBe(reason)
    }
  })
  it('BR-15 a cloud name is refused even when someone lists it as curated', () => {
    expect(checkModelName('gpt-oss:120b-cloud', ['gpt-oss:120b-cloud']).ok).toBe(false)
  })
})

describe('AC-3.5 / BR-10 tool support comes from the reported capabilities only', () => {
  it('AC-3.5 able / not / unknown', () => {
    expect(toolSupport({ capabilities: ['completion', 'tools'] })).toBe('able')
    expect(toolSupport({ capabilities: ['completion'] })).toBe('not')
    for (const bad of [undefined, null, {}, [], 'tools', 5, { capabilities: [] }, { capabilities: 'tools' }, { capabilities: null }, { capabilities: ['tools', 5] }, { capabilities: { tools: true } }]) expect(toolSupport(bad), JSON.stringify(bad)).toBe('unknown')
  })
  it('AC-3.5 a name or a look-alike capability never counts', () => {
    expect(toolSupport({ name: 'qwen3:8b-tools', capabilities: ['completion'] })).toBe('not')
    expect(toolSupport({ capabilities: ['toolsX', 'Tools'] })).toBe('not')
  })
})

describe('AC-3.7 / AC-4.5 tiers and the empty-model rule', () => {
  it('AC-3.7 tier cut-offs at 16 and 32 GiB, and the recommended model follows', () => {
    expect(tierFor(16 * GIB - 1)).toBe('small')
    expect(tierFor(16 * GIB)).toBe('medium')
    expect(tierFor(32 * GIB - 1)).toBe('medium')
    expect(tierFor(32 * GIB)).toBe('large')
    expect(tierFor(2 * GIB)).toBe('small')
    expect(recommendedFor(4 * GIB).tier).toBe('small')
    expect(recommendedFor(64 * GIB).tier).toBe('large')
    expect(new Set(CURATED_MODELS.map((m) => m.tier)).size).toBe(3)
  })
  it('AC-4.5 default if installed; else first able alphabetically; else none', () => {
    const m = (name: string, tools: 'able' | 'not' | 'unknown') => ({ name, sizeBytes: 1, tools })
    const installed = [m('zeta', 'able'), m('beta', 'unknown'), m('alpha', 'not'), m('gamma', 'able')]
    expect(pickEmptyModel({ defaultModel: 'beta', installed })).toBe('beta')
    expect(pickEmptyModel({ defaultModel: 'removed', installed })).toBe('gamma')
    expect(pickEmptyModel({ defaultModel: '', installed })).toBe('gamma')
    expect(pickEmptyModel({ defaultModel: '', installed: [m('a', 'unknown'), m('b', 'not')] })).toBeNull()
    expect(pickEmptyModel({ defaultModel: 'x', installed: [] })).toBeNull()
  })
})

describe('BR-16 context', () => {
  it('BR-16 tiers by memory at the boundaries; capped by the model maximum; warning below 16k', () => {
    expect(contextTokensFor(16 * GIB - 1).tokens).toBe(16384)
    expect(contextTokensFor(16 * GIB).tokens).toBe(32768)
    expect(contextTokensFor(32 * GIB - 1).tokens).toBe(32768)
    expect(contextTokensFor(32 * GIB).tokens).toBe(65536)
    expect(contextTokensFor(64 * GIB, 8192)).toEqual({ tokens: 8192, tooSmall: true })
    expect(contextTokensFor(64 * GIB, 1_000_000).tokens).toBe(65536)
    expect(contextTokensFor(4 * GIB, 16384).tooSmall).toBe(false)
    expect(contextTokensFor(4 * GIB, 0).tokens).toBe(16384)
  })
  it('BR-16 the notice fires at exactly 90 percent and not before; a zero context never divides', () => {
    expect(OLLAMA_CONTEXT_NOTICE_PERCENT).toBe(90)
    expect(contextNotice(900, 1000)).toBe(true)
    expect(contextNotice(899, 1000)).toBe(false)
    expect(contextNotice(1, 0)).toBe(false)
  })
})

describe('BR-4 / AC-5.2 the server is started loopback-only with an environment built from nothing', () => {
  const env = serverEnv({ base: { SystemRoot: 'D:\\Win', OLLAMA_HOST: '0.0.0.0:11434', OLLAMA_ORIGINS: '*', OLLAMA_MODELS: 'E:\\mine', HTTP_PROXY: 'http://p', XAI_API_KEY: 'sk-secret', ANTHROPIC_API_KEY: 'sk-secret2', USERPROFILE: 'C:\\Users\\me', PATH: 'C:\\evil' }, modelsDir: 'C:\\a\\models', homeDir: 'C:\\a\\home', contextTokens: 16384 })
  it('AC-5.2 binds to 127.0.0.1 on the fixed port, never the person\'s own host settings', () => {
    expect(env.OLLAMA_HOST).toBe(`127.0.0.1:${OLLAMA_PORT}`)
    expect(OLLAMA_LOOPBACK).toBe('127.0.0.1')
    expect(OLLAMA_PORT).toBe(21434)
    expect(env.OLLAMA_MODELS).toBe('C:\\a\\models')
    expect(env).not.toHaveProperty('OLLAMA_ORIGINS')
    expect(env.USERPROFILE).toBe('C:\\a\\home')
    expect(env.HOME).toBe('C:\\a\\home')
  })
  it('AC-5.1 no secret, proxy or foreign PATH reaches the process; cloud features are off', () => {
    const text = JSON.stringify(env)
    expect(text).not.toContain('sk-secret')
    expect(text).not.toContain('http://p')
    expect(text).not.toContain('C:\\evil')
    expect(env.OLLAMA_NO_CLOUD).toBe('1')
    expect(env.OLLAMA_CONTEXT_LENGTH).toBe('16384')
  })
  it('BR-4 the model call address is loopback /v1', () => {
    expect(ollamaBaseUrl()).toBe('http://127.0.0.1:21434/v1')
  })
  it('AC-5.2 a lower-case SystemRoot in the base environment is honoured, an empty one falls back', () => {
    expect(serverEnv({ base: { systemroot: 'Z:\\W' }, modelsDir: 'm', homeDir: 'h', contextTokens: 1 }).SystemRoot).toBe('Z:\\W')
    expect(serverEnv({ base: {}, modelsDir: 'm', homeDir: 'h', contextTokens: 1 }).SystemRoot).toBe('C:\\Windows')
  })
})

describe('AC-3.2 / AC-3.3 pull stream', () => {
  it('AC-3.2 indeterminate until a total is known; never above 1; hostile lines ignored', () => {
    let s = { step: '', totals: {} as Record<string, number>, done: {} as Record<string, number> }
    expect(pullFraction(s)).toBeNull()
    s = foldPull(s, { status: 'pulling manifest' })
    expect(pullFraction(s)).toBeNull()
    s = foldPull(s, { status: 'pulling a', digest: 'a', total: 100, completed: 50 })
    expect(pullFraction(s)).toBe(0.5)
    s = foldPull(s, { digest: 'a', total: 100, completed: 500 })
    expect(pullFraction(s)).toBe(1)
    const before = JSON.stringify(s)
    for (const bad of [null, 5, 'x', [], { total: -1, digest: 'a' }, { status: 5 }]) expect(JSON.stringify(foldPull(s, bad)), JSON.stringify(bad)).toBe(before)
  })
  it('AC-3.2 an ndjson stream cut in the middle of a line keeps the rest and survives garbage', () => {
    const a = splitNdjson('', '{"status":"a"}\n{"stat')
    expect(a.lines).toHaveLength(1)
    const b = splitNdjson(a.rest, 'us":"b"}\nnot json\n\n')
    expect(b.lines).toEqual([{ status: 'b' }])
    expect(b.rest).toBe('')
  })
  it('AC-3.3 failure causes are told apart', () => {
    expect(classifyPullError('dial tcp: lookup registry.ollama.ai: no such host')).toBe('offline')
    expect(classifyPullError('pull model manifest: file does not exist')).toBe('notFound')
    expect(classifyPullError('write: no space left on device')).toBe('noDisk')
    expect(classifyPullError('context canceled by cancel')).toBe('cancelled')
    expect(classifyPullError('weird')).toBe('other')
  })
})

describe('BR-14 minimum settings', () => {
  it('BR-14 only installed and defaultModel survive, anything hostile reads as the default', () => {
    expect(sanitizeOllamaSettings({ installed: true, defaultModel: 'qwen3:8b', url: 'http://evil', apiKey: 'k' })).toEqual({ installed: true, defaultModel: 'qwen3:8b' })
    for (const bad of [null, undefined, 5, 'x', [], { installed: 'yes' }]) expect(sanitizeOllamaSettings(bad)).toEqual({ installed: false, defaultModel: '' })
    expect(sanitizeOllamaSettings({ installed: true, defaultModel: 'hf.co/x/y' }).defaultModel).toBe('')
    expect(sanitizeOllamaSettings({ installed: true, defaultModel: 'a:cloud' }).defaultModel).toBe('')
    expect(sanitizeOllamaSettings({ installed: true, defaultModel: 5 }).defaultModel).toBe('')
  })
})

describe('AC-5.7 the texts never promise more than the model call', () => {
  const broad: RegExp[] = [/\beverything\b/i, /\ball (stays|remains|data)\b/i, /\bnothing (leaves|goes out|is sent|leaves)\b/i, /\btodo\b/i, /\btoda\b/i, /\btodos\b/i, /\btodas\b/i, /no sale nada/i, /100 ?%/, /\bfully (private|local|offline)\b/i, /\b(totalmente|completamente) (privad|local)/i, /\bentirely\b/i, /\bnever leaves\b/i, /\bprivate\b/i, /\bprivad[oa]\b/i]
  const dictionaries = { en: en as unknown as Record<string, unknown>, es: es as unknown as Record<string, unknown> }
  const keys = (d: Record<string, unknown>): string[] => Object.keys(d).filter((k) => k.startsWith('settings.ollama.') || /\.ollama$/.test(k) || k === 'agents.modelHint.ollama')
  it('AC-5.7 no promise word in any card, editor or notice text (both languages)', () => {
    for (const [lang, d] of Object.entries(dictionaries)) for (const key of keys(d)) for (const re of broad) expect(String(d[key]), `${lang}:${key} ${re}`).not.toMatch(re)
  })
  it('AC-5.7 the first-read text says in one sentence that the rest works as before', () => {
    for (const [lang, d] of Object.entries(dictionaries)) {
      const about = String(d['settings.ollama.about']).toLowerCase()
      for (const word of lang === 'en' ? ['web search', 'voice', 'mail', 'telegram', 'whatsapp', 'other providers'] : ['búsqueda web', 'voz', 'correo', 'telegram', 'whatsapp', 'otros proveedores']) expect(about, `${lang} ${word}`).toContain(word)
    }
  })
  it('AC-4.1 / AC-5.7 the editor label does not misdescribe the provider as text only (models that use tools exist)', () => {
    // Spec: tool-capable models act normally (AC-4.2, AC-4.7); only incapable ones run text-only.
    expect(String(dictionaries.en['providers.name.ollama'])).not.toMatch(/text only/i)
    expect(String(dictionaries.es['providers.name.ollama'])).not.toMatch(/solo texto/i)
  })
  it('AC-6.1 the card text explains what Ollama is where it is first met', () => {
    expect(String(en['settings.ollama.about'])).toMatch(/language models/i)
    expect(String(es['settings.ollama.about'])).toMatch(/modelos de lenguaje/i)
  })
})
