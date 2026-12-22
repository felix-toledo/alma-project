import { describe, expect, it } from 'vitest'
import { GIB, OLLAMA_MODEL_DISK_MARGIN_GIB } from '../src/shared/ollama/constants'
import { PINNED } from '../src/shared/ollama/artifact'
import { checkMachine, diskShortfall, modelDiskNeed, OLLAMA_PROGRAM_DISK_NEED } from '../src/shared/ollama/requirements'
import { buttonsFor, nextState } from '../src/shared/ollama/status'
import type { OllamaEvent, OllamaState } from '../src/shared/ollama/types'
import { isAllowedDownloadHost, pickArtifact, releaseApiUrl, releaseAssetUrl } from '../src/shared/ollama/artifact'
import { toolSupport } from '../src/shared/ollama/capability'
import { checkModelName } from '../src/shared/ollama/model-name'
import { classifyPullError, foldPull, pullDiskViolation, pullFraction, splitNdjson } from '../src/shared/ollama/progress'
import type { PullState } from '../src/shared/ollama/progress'
import { CURATED_MODELS, pickEmptyModel, recommendedFor, tierFor } from '../src/shared/ollama/models'
import type { OllamaModelView } from '../src/shared/ollama/capability'
import { contextNotice, contextTokensFor } from '../src/shared/ollama/context'
import { isIdle } from '../src/shared/ollama/idle'
import { OLLAMA_CONTEXT_TOKENS, OLLAMA_IDLE_STOP_MINUTES } from '../src/shared/ollama/constants'
import { serverEnv } from '../src/shared/ollama/env'
import { shouldReap } from '../src/shared/ollama/reap'
import { claimsTooMuch } from '../src/shared/ollama/copy-guard'

describe('requirements', () => {
  const archive = PINNED.x64.zipBytes
  const need = OLLAMA_PROGRAM_DISK_NEED(archive, PINNED.x64)
  const base = { arch: 'x64', ramBytes: 16 * GIB, freeBytes: need, archiveBytes: archive }

  it('AC-1.7 requirements: blockers and warnings', () => {
    expect(checkMachine(base)).toMatchObject({ blockers: [], warnings: [] })
    expect(checkMachine({ ...base, arch: 'ia32' }).blockers).toEqual([{ kind: 'arch' }])
    expect(checkMachine({ ...base, arch: '' }).blockers).toEqual([{ kind: 'arch' }])
    expect(checkMachine({ ...base, arch: 'arm64' }).blockers.find((b) => b.kind === 'arch')).toBeUndefined()
    expect(checkMachine({ ...base, freeBytes: need - 1 }).blockers).toEqual([{ kind: 'disk', needBytes: need, freeBytes: need - 1 }])
    const low = checkMachine({ ...base, ramBytes: 7.9 * GIB })
    expect(low.blockers).toEqual([])
    expect(low.warnings).toEqual([{ kind: 'ram', ramBytes: 7.9 * GIB }])
    expect(checkMachine({ ...base, ramBytes: 8 * GIB }).warnings).toEqual([])
    // D8: no graphics-card warning exists
    expect(checkMachine({ ...base, ramBytes: 1 * GIB }).warnings.every((w) => w.kind === 'ram')).toBe(true)
  })

  it('AC-1.8 disk need for the program and for a model', () => {
    expect(need).toBe(archive + PINNED.x64.unzippedBytes)
    expect(checkMachine({ ...base, archiveBytes: archive + 1000, freeBytes: need }).blockers[0]).toMatchObject({ kind: 'disk', needBytes: need + 1000 })
    expect(checkMachine({ ...base, archiveBytes: null }).blockers).toEqual([])
    expect(modelDiskNeed(5 * GIB)).toBe(5 * GIB + OLLAMA_MODEL_DISK_MARGIN_GIB * GIB)
    expect(diskShortfall(10, 10)).toBeNull()
    expect(diskShortfall(10, 9)).toEqual({ needBytes: 10, freeBytes: 9 })
  })
})

describe('status', () => {
  const machine = checkMachine({ arch: 'x64', ramBytes: 16 * GIB, freeBytes: 10 * GIB ** 2, archiveBytes: null })
  const blocked = checkMachine({ arch: 'ia32', ramBytes: 16 * GIB, freeBytes: 10 * GIB ** 2, archiveBytes: null })
  const fail = { type: 'installFailed', failure: 'offline' } as const
  const startFail = { type: 'startFailed', failure: 'startTimeout' } as const

  it('AC-2.1 status transitions and the buttons that follow', () => {
    const table: Array<[OllamaState, OllamaEvent, OllamaState]> = [
      ['not-installed', { type: 'install' }, 'installing'],
      ['installing', { type: 'confirmed' }, 'installing'],
      ['installing', { type: 'declined' }, 'not-installed'],
      ['installing', { type: 'installed' }, 'stopped'],
      ['installing', fail, 'error'],
      ['installing', { type: 'cancelled', hadProgram: false }, 'not-installed'],
      ['installing', { type: 'cancelled', hadProgram: true }, 'stopped'],
      ['stopped', { type: 'install' }, 'installing'],
      ['stopped', { type: 'start' }, 'starting'],
      ['error', { type: 'start' }, 'starting'],
      ['error', { type: 'install' }, 'installing'],
      ['starting', { type: 'healthy' }, 'running'],
      ['starting', startFail, 'error'],
      ['starting', { type: 'died' }, 'error'],
      ['starting', { type: 'stop' }, 'stopped'],
      ['running', { type: 'stop' }, 'stopped'],
      ['running', { type: 'died' }, 'error'],
      ['stopped', { type: 'uninstalled' }, 'not-installed'],
      ['error', { type: 'uninstalled' }, 'not-installed'],
      ['running', { type: 'uninstalled' }, 'not-installed'],
    ]
    for (const [from, event, to] of table) expect(nextState(from, event), `${from} + ${event.type}`).toBe(to)
    // impossible events leave the state unchanged
    expect(nextState('not-installed', { type: 'start' })).toBe('not-installed')
    expect(nextState('not-installed', { type: 'healthy' })).toBe('not-installed')
    expect(nextState('running', { type: 'install' })).toBe('running')
    expect(nextState('running', { type: 'healthy' })).toBe('running')
    expect(nextState('stopped', { type: 'healthy' })).toBe('stopped')
    expect(nextState('installing', { type: 'start' })).toBe('installing')

    const none = { install: false, update: false, start: false, stop: false, retry: false, uninstall: false, cancel: false }
    const s = (state: OllamaState, updateAvailable = false) => buttonsFor({ state, updateAvailable }, machine)
    expect(s('not-installed')).toEqual({ ...none, install: true })
    expect(buttonsFor({ state: 'not-installed', updateAvailable: false }, blocked)).toEqual(none)
    expect(s('installing')).toEqual({ ...none, cancel: true })
    expect(s('stopped')).toEqual({ ...none, start: true, uninstall: true })
    expect(s('stopped', true)).toEqual({ ...none, start: true, uninstall: true, update: true })
    expect(s('starting')).toEqual({ ...none, stop: true })
    expect(s('running')).toEqual({ ...none, stop: true, uninstall: true })
    expect(s('error')).toEqual({ ...none, retry: true, uninstall: true })
    // an old program refused to start (D3): the way out is the update
    expect(s('error', true)).toEqual({ ...none, retry: true, uninstall: true, update: true })
  })
})

describe('artifact', () => {
  it('AC-1.10 picks the base zip by architecture', () => {
    expect(pickArtifact('x64')?.file).toBe('ollama-windows-amd64.zip')
    expect(pickArtifact('arm64')?.file).toBe('ollama-windows-arm64.zip')
    expect(pickArtifact('ia32')).toBeNull()
    expect(pickArtifact('')).toBeNull()
    for (const arch of ['x64', 'arm64']) {
      const program = pickArtifact(arch)
      if (!program) throw new Error(`no artifact for ${arch}`)
      const file = program.file
      expect(file).not.toMatch(/OllamaSetup|rocm|mlx/i)
      expect(releaseAssetUrl(program)).toBe(`https://github.com/ollama/ollama/releases/download/v${PINNED.x64.version}/${file}`)
    }
    expect(releaseApiUrl('0.40.25')).toBe('https://api.github.com/repos/ollama/ollama/releases/tags/v0.40.25')
  })

  it('BR-3 download hosts', () => {
    for (const ok of ['https://github.com/ollama/ollama/x', 'https://api.github.com/x', 'https://objects.githubusercontent.com/x', 'https://release-assets.githubusercontent.com/a']) expect(isAllowedDownloadHost(ok), ok).toBe(true)
    for (const bad of ['http://github.com/x', 'https://github.com.evil.example/x', 'https://evilgithubusercontent.com/x', 'https://evil.example/github.com', 'https://user@evil.example/', 'ftp://github.com/x', 'not a url', '', 'https://githubusercontent.com.evil.io/']) expect(isAllowedDownloadHost(bad), bad).toBe(false)
  })
})

describe('pinned data', () => {
  it('AC-1.5 pinned data is well-formed', () => {
    for (const arch of ['x64', 'arm64'] as const) {
      const p = PINNED[arch]
      expect(p.zipSha256, arch).toMatch(/^[0-9a-f]{64}$/)
      expect(p.exeSha256, arch).toMatch(/^[0-9a-f]{64}$/)
      expect(p.version, arch).toMatch(/^\d+\.\d+\.\d+$/)
      expect(p.zipBytes, arch).toBeGreaterThan(0)
      expect(p.unzippedBytes, arch).toBeGreaterThan(p.zipBytes)
      expect(p.signer.cn).toBe('Ollama Inc.')
    }
    expect(PINNED.x64.version).toBe(PINNED.arm64.version)
  })
})

describe('capability', () => {
  it('AC-3.5 tool support from the reported capabilities', () => {
    expect(toolSupport({ capabilities: ['completion', 'tools'] })).toBe('able')
    expect(toolSupport({ capabilities: ['tools'] })).toBe('able')
    expect(toolSupport({ capabilities: ['completion'] })).toBe('not')
    expect(toolSupport({ capabilities: ['completion', 'vision', 'thinking'] })).toBe('not')
    for (const bad of [{}, { capabilities: null }, { capabilities: 'tools' }, { capabilities: [] }, { capabilities: [1, 2] }, { capabilities: { tools: true } }, null, undefined, 'tools', 5, []]) {
      expect(toolSupport(bad), JSON.stringify(bad)).toBe('unknown')
    }
    // never from the name, even a name that looks like a tool model
    expect(toolSupport({ model: 'qwen3:8b', name: 'qwen3:8b', capabilities: ['completion'] })).toBe('not')
    expect(toolSupport({ model: 'qwen3:8b' })).toBe('unknown')
  })
})

describe('model name', () => {
  const curated = ['qwen3:8b']
  const reason = (name: string) => { const v = checkModelName(name, curated); return v.ok ? 'ok' : v.reason }

  it('AC-3.4 model-name rule', () => {
    expect(reason('hf.co/x/y')).toBe('otherRegistry')
    expect(reason('registry.example.com/a/b:1')).toBe('otherRegistry')
    expect(reason('localhost:5000/m')).toBe('otherRegistry')
    expect(reason('C:\\m.gguf')).toBe('path')
    expect(reason('\\\\srv\\m')).toBe('path')
    expect(reason('../m')).toBe('path')
    expect(reason('/etc/m')).toBe('path')
    expect(reason('x:cloud')).toBe('cloud')
    expect(reason('x-cloud')).toBe('cloud')
    expect(reason('gpt-oss:120b-cloud')).toBe('cloud')
    expect(reason('')).toBe('empty')
    expect(reason('   ')).toBe('empty')
    expect(reason('a'.repeat(300))).toBe('malformed')
    expect(reason('ｑwen3:8b')).toBe('malformed')
    expect(reason('qwen3 8b')).toBe('malformed')
    expect(reason('qwen3:8b\n--insecure')).toBe('malformed')
    expect(reason('user/model:tag')).toBe('ok')
    expect(reason('qwen3:14b')).toBe('ok')
    expect(reason('qwen3:8b')).toBe('ok')
  })
})

describe('pull progress', () => {
  const fold = (lines: unknown[]) => lines.reduce<PullState>((s, l) => foldPull(s, l), { step: '', totals: {}, done: {} })

  it('AC-3.2 pull progress folds NDJSON', () => {
    const a = splitNdjson('', '{"status":"pulling manifest"}\n{"status":"pulling aa","dige')
    expect(a.lines).toEqual([{ status: 'pulling manifest' }])
    const b = splitNdjson(a.rest, 'st":"aa","total":100}\n{"status":"x"')
    expect(b.lines).toEqual([{ status: 'pulling aa', digest: 'aa', total: 100 }])
    expect(b.rest).toBe('{"status":"x"')
    expect(splitNdjson('', 'garbage\n{"status":"ok"}\n\n').lines).toEqual([{ status: 'ok' }])

    // completed absent: the total is known but nothing done yet
    let s = fold([{ status: 'pulling manifest' }])
    expect(s.step).toBe('pulling manifest')
    expect(pullFraction(s)).toBeNull()
    s = fold([{ status: 'pulling aa', digest: 'aa', total: 100 }])
    expect(pullFraction(s)).toBe(0)
    // several layers
    s = fold([
      { status: 'pulling aa', digest: 'aa', total: 100, completed: 100 },
      { status: 'pulling bb', digest: 'bb', total: 300, completed: 100 },
    ])
    expect(pullFraction(s)).toBe(0.5)
    expect(pullFraction(fold([{ digest: 'aa', total: 10, completed: 99 }]))).toBe(1)
    // junk lines change nothing
    expect(fold([42, null, 'x', { total: 'big' }])).toEqual({ step: '', totals: {}, done: {} })
    expect(fold([{ error: 'boom' }]).error).toBe('boom')
  })

  it('AC-3.3 pull failures are classified', () => {
    expect(classifyPullError('pull model manifest: Get "https://registry.ollama.ai/v2/library/x/manifests/latest": dial tcp: lookup registry.ollama.ai: no such host')).toBe('offline')
    expect(classifyPullError('pull model manifest: file does not exist')).toBe('notFound')
    expect(classifyPullError('write C:\\x: There is not enough space on the disk.')).toBe('noDisk')
    expect(classifyPullError('no space left on device')).toBe('noDisk')
    expect(classifyPullError('context canceled')).toBe('cancelled')
    expect(classifyPullError('something nobody planned for')).toBe('other')
    expect(classifyPullError('')).toBe('other')
  })

  it('AC-1.8 typed-name disk check on the first layer totals', () => {
    const GiB = 1024 ** 3
    expect(pullDiskViolation({ totalsSeen: 5 * GiB, freeBytes: 100 * GiB })).toBeNull()
    expect(pullDiskViolation({ totalsSeen: 5 * GiB, freeBytes: 7 * GiB })).toBeNull()
    expect(pullDiskViolation({ totalsSeen: 5 * GiB, freeBytes: 7 * GiB - 1 })).toEqual({ needBytes: 7 * GiB, freeBytes: 7 * GiB - 1 })
    expect(pullDiskViolation({ totalsSeen: 0, freeBytes: 0 })).toBeNull()
  })
})

describe('models', () => {
  it('AC-3.7 the recommended model by memory', () => {
    const t = (gib: number) => tierFor(gib * GIB)
    expect([7.9, 8, 15.99].map(t)).toEqual(['small', 'small', 'small'])
    expect([16, 31.99].map(t)).toEqual(['medium', 'medium'])
    expect([32, 64].map(t)).toEqual(['large', 'large'])
    expect(CURATED_MODELS.map((m) => m.name)).toEqual(['qwen3:4b', 'qwen3:8b', 'qwen3:14b'])
    expect(recommendedFor(8 * GIB).name).toBe('qwen3:4b')
    expect(recommendedFor(16 * GIB).name).toBe('qwen3:8b')
    expect(recommendedFor(64 * GIB).name).toBe('qwen3:14b')
  })

  it('AC-4.5 which model an empty field uses', () => {
    const m = (name: string, tools: OllamaModelView['tools']): OllamaModelView => ({ name, sizeBytes: 1, tools })
    const installed = [m('zeta', 'able'), m('alpha', 'able'), m('mid', 'not'), m('unk', 'unknown')]
    expect(pickEmptyModel({ defaultModel: 'mid', installed })).toBe('mid')
    expect(pickEmptyModel({ defaultModel: 'gone', installed })).toBe('alpha')
    expect(pickEmptyModel({ defaultModel: '', installed })).toBe('alpha')
    expect(pickEmptyModel({ defaultModel: '', installed: [m('b', 'not'), m('a', 'unknown')] })).toBeNull()
    expect(pickEmptyModel({ defaultModel: 'x', installed: [] })).toBeNull()
  })
})

describe('idle and context', () => {
  it('AC-2.7 idle rule', () => {
    const limit = OLLAMA_IDLE_STOP_MINUTES * 60_000
    const at = (ago: number, runs = 0, pulls = 0) => isIdle({ nowMs: 1_000_000, lastActivityMs: 1_000_000 - ago, runs, pulls })
    expect(at(limit)).toBe(true)
    expect(at(limit - 1)).toBe(false)
    expect(at(limit * 5, 1)).toBe(false)
    expect(at(limit * 5, 0, 1)).toBe(false)
    expect(at(0)).toBe(false)
  })

  it('BR-16 context length and notice', () => {
    expect(contextTokensFor(8 * GIB)).toEqual({ tokens: OLLAMA_CONTEXT_TOKENS.small, tooSmall: false })
    expect(contextTokensFor(16 * GIB)).toEqual({ tokens: OLLAMA_CONTEXT_TOKENS.medium, tooSmall: false })
    expect(contextTokensFor(32 * GIB)).toEqual({ tokens: OLLAMA_CONTEXT_TOKENS.large, tooSmall: false })
    expect(contextTokensFor(32 * GIB, 40_000)).toEqual({ tokens: 40_000, tooSmall: false })
    expect(contextTokensFor(32 * GIB, 100_000)).toEqual({ tokens: OLLAMA_CONTEXT_TOKENS.large, tooSmall: false })
    expect(contextTokensFor(32 * GIB, 8192)).toEqual({ tokens: 8192, tooSmall: true })
    expect(contextTokensFor(8 * GIB, OLLAMA_CONTEXT_TOKENS.small)).toEqual({ tokens: OLLAMA_CONTEXT_TOKENS.small, tooSmall: false })
    expect(contextNotice(9000, 10000)).toBe(true)
    expect(contextNotice(8999, 10000)).toBe(false)
    expect(contextNotice(10000, 10000)).toBe(true)
    expect(contextNotice(5, 0)).toBe(false)
  })
})

describe('server environment', () => {
  it('AC-5.2 the server environment binds loopback only', () => {
    const input = {
      base: { OLLAMA_HOST: '0.0.0.0', OLLAMA_ORIGINS: '*', OLLAMA_MODELS: 'D:\\theirs', OLLAMA_KEEP_ALIVE: '-1', OLLAMA_NO_CLOUD: '0', SystemRoot: 'C:\\Windows', TEMP: 'C:\\t', TMP: 'C:\\t', PATH: 'C:\\evil', HTTPS_PROXY: 'http://p', API_KEY: 'secret', USERPROFILE: 'C:\\Users\\x' },
      modelsDir: 'C:\\A\\ollama\\models',
      homeDir: 'C:\\A\\ollama\\home',
      contextTokens: 32768,
    }
    const env = serverEnv(input)
    expect(env.OLLAMA_HOST).toBe('127.0.0.1:21434')
    expect(env.OLLAMA_NO_CLOUD).toBe('1')
    expect(env.OLLAMA_MODELS).toBe('C:\\A\\ollama\\models')
    expect(env.OLLAMA_CONTEXT_LENGTH).toBe('32768')
    expect(env.USERPROFILE).toBe('C:\\A\\ollama\\home')
    expect(env.HOME).toBe('C:\\A\\ollama\\home')
    expect(env.SystemRoot).toBe('C:\\Windows')
    expect(env.PATH).toBe('C:\\Windows\\System32')
    expect(env).not.toHaveProperty('OLLAMA_ORIGINS')
    expect(env).not.toHaveProperty('OLLAMA_KEEP_ALIVE')
    expect(env).not.toHaveProperty('HTTPS_PROXY')
    expect(env).not.toHaveProperty('API_KEY')
    expect(Object.keys(env).sort()).toEqual(['HOME', 'OLLAMA_CONTEXT_LENGTH', 'OLLAMA_HOST', 'OLLAMA_MODELS', 'OLLAMA_NO_CLOUD', 'PATH', 'SystemRoot', 'TEMP', 'TMP', 'USERPROFILE'])
    // a base without Windows variables still gets a usable environment; case of the keys does not matter
    expect(serverEnv({ ...input, base: { SYSTEMROOT: 'D:\\Win' } }).PATH).toBe('D:\\Win\\System32')
    expect(serverEnv({ ...input, base: {} }).SystemRoot).toBe('C:\\Windows')
  })
})

describe('reap and copy guard', () => {
  const exe = 'C:\\Users\\a\\AppData\\Roaming\\Alma\\ollama\\program\\ollama.exe'

  it('AC-2.4 reap decision', () => {
    expect(shouldReap({ pid: 10, exe }, { pid: 10, exe })).toBe(true)
    expect(shouldReap({ pid: 10, exe }, { pid: 10, exe: exe.toUpperCase().replaceAll('\\', '/') })).toBe(true)
    expect(shouldReap({ pid: 10, exe }, { pid: 10, exe: 'C:\\Users\\a\\AppData\\Local\\Programs\\Ollama\\ollama.exe' })).toBe(false)
    expect(shouldReap({ pid: 10, exe }, { pid: 11, exe })).toBe(false)
    expect(shouldReap({ pid: 10, exe }, null)).toBe(false)
    expect(shouldReap(null, { pid: 10, exe })).toBe(false)
  })

  it('AC-5.7 promise words', () => {
    for (const bad of ['Everything stays on your PC', 'todo queda en tu PC', 'All stays local', 'Nothing leaves your computer', 'Todo se queda en tu compu', 'Toda tu informacion queda aqui', 'no sale nada de tu PC'])
      expect(claimsTooMuch(bad), bad).toBe(true)
    for (const ok of ['The model call of an agent that uses Ollama goes to the server on this PC.', 'La llamada al modelo de un agente que usa Ollama va al servidor de esta PC.', 'Web search and voice work as before'])
      expect(claimsTooMuch(ok), ok).toBe(false)
  })
})

describe('curated models', () => {
  it('AC-3.7 curated models carry a size and a verification date', () => {
    for (const model of CURATED_MODELS) {
      expect(model.approxBytes, model.name).toBeGreaterThan(1 * GIB)
      expect(model.verifiedOn, model.name).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    }
    // larger tiers are larger models
    const sizes = CURATED_MODELS.map((m) => m.approxBytes)
    expect(sizes).toEqual([...sizes].sort((a, b) => a - b))
    // every curated name passes the model-name rule
    for (const model of CURATED_MODELS) expect(checkModelName(model.name, []).ok, model.name).toBe(true)
  })
})
