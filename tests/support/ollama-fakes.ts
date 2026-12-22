import { createHash } from 'node:crypto'
import { join } from 'node:path'
import type { ManagedFiles, OllamaDeps, OllamaMessage, ServerProcess } from '../../src/coordinator/ollama/deps'
import { GIB } from '../../src/shared/ollama/constants'
import { PINNED } from '../../src/shared/ollama/artifact'
import type { OllamaSettings } from '../../src/shared/ollama/settings'
import type { OllamaConfirmRequest } from '../../src/shared/ollama/types'

export const DATA = 'C:\\data'
export const OLLAMA_DIR = join(DATA, 'ollama')
export const PROGRAM = join(OLLAMA_DIR, 'program')
export const EXE = join(PROGRAM, 'ollama.exe')

/** An in-memory file tree: a path maps to a file (any value) or is a folder when something lives below it. */
export function memoryFiles(): ManagedFiles & { tree: Map<string, unknown>; folders: Set<string> } {
  const tree = new Map<string, unknown>()
  const folders = new Set<string>()
  const under = (path: string): string[] => [...tree.keys(), ...folders].filter((p) => p === path || p.startsWith(`${path}\\`))
  return {
    tree,
    folders,
    exists: (path) => tree.has(path) || under(path).length > 0,
    mkdir: (path) => void folders.add(path),
    rename(from, to) {
      for (const p of under(from)) {
        const target = to + p.slice(from.length)
        if (tree.has(p)) {
          tree.set(target, tree.get(p))
          tree.delete(p)
        } else {
          folders.add(target)
          folders.delete(p)
        }
      }
    },
    rm(path) {
      for (const p of under(path)) {
        tree.delete(p)
        folders.delete(p)
      }
    },
    readJson: (path) => (tree.has(path) ? (JSON.parse(String(tree.get(path))) as unknown) : null),
    writeJson: (path, value) => void tree.set(path, JSON.stringify(value))
  }
}

export interface Harness {
  deps: OllamaDeps
  files: ReturnType<typeof memoryFiles>
  messages: OllamaMessage[]
  patches: OllamaSettings[]
  settings: { language: 'es' | 'en'; ollama: OllamaSettings }
  fetches: string[]
  pulls: string[]
  confirms: OllamaConfirmRequest[]
  spawns: Array<{ exe: string; args: string[]; env: Record<string, string>; cwd: string }>
  kills: number[]
  records: Array<{ what: string; error: unknown }>
  downloads: string[]
  processes: Array<ServerProcess & { exit(code: number | null): void }>
  config: {
    arch: string
    ram: number
    free: number
    assetSize: number | null
    releaseFails: boolean
    confirm: boolean
    zipSha: string
    exeSha: string
    signature: { valid: boolean; subject: string; unsigned?: boolean }
    downloadError: Error | null
    downloadHook: ((signal: AbortSignal) => Promise<void>) | null
    unzipError: Error | null
    unzipHook: ((signal: AbortSignal) => Promise<void>) | null
    port: 'free' | 'ollama' | 'other'
    healthy: boolean
    healthVersion: string
    pid: number
    models: Array<{ name: string; size: number; capabilities?: unknown; context?: number }>
    tagsBody: unknown
    showStatus: number
    pullResponse: ((model: string, signal: AbortSignal | undefined) => Response | Promise<Response>) | null
  }
  clock: { now(): number; advance(ms: number): Promise<void> }
  /** Puts an installed, pinned program on the fake disk. */
  installProgram(version?: string): void
}

const sha = (text: string): string => createHash('sha256').update(text).digest('hex')

export function harness(overrides: Partial<Harness['config']> = {}, initial: Partial<OllamaSettings> = {}): Harness {
  const files = memoryFiles()
  const messages: OllamaMessage[] = []
  const patches: OllamaSettings[] = []
  const settings = { language: 'en' as const, ollama: { installed: false, defaultModel: '', ...initial } }
  const fetches: string[] = []
  const pulls: string[] = []
  const confirms: OllamaConfirmRequest[] = []
  const spawns: Harness['spawns'] = []
  const kills: number[] = []
  const records: Array<{ what: string; error: unknown }> = []
  const downloads: string[] = []
  const processes: Harness['processes'] = []
  const x64 = PINNED.x64
  const config: Harness['config'] = {
    arch: 'x64',
    ram: 16 * GIB,
    free: 100 * GIB,
    assetSize: x64.zipBytes,
    releaseFails: false,
    confirm: true,
    zipSha: x64.zipSha256,
    exeSha: x64.exeSha256,
    signature: { valid: true, subject: 'CN=Ollama Inc., O=Ollama Inc., L=Toronto' },
    downloadError: null,
    downloadHook: null,
    unzipError: null,
    unzipHook: null,
    port: 'free',
    healthy: true,
    healthVersion: x64.version,
    pid: 4242,
    models: [],
    tagsBody: undefined,
    showStatus: 200,
    pullResponse: null,
    ...overrides
  }
  let now = 1_000_000
  const timers: Array<{ callback: () => void; ms: number; next: number; live: boolean }> = []
  const clock: Harness['clock'] = {
    now: () => now,
    async advance(ms) {
      // what the caller started gets to register its timers first
      for (let i = 0; i < 30; i++) await Promise.resolve()
      const target = now + ms
      for (;;) {
        const due = timers.filter((t) => t.live && t.next <= target).sort((a, b) => a.next - b.next)[0]
        if (!due) break
        now = due.next
        due.next += due.ms
        due.callback()
        // let the async work a tick started finish before the next one
        for (let i = 0; i < 20; i++) await Promise.resolve()
      }
      now = target
    }
  }

  const fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input)
    fetches.push(url)
    if (url.startsWith('https://api.github.com/')) {
      if (config.releaseFails) throw new TypeError('fetch failed')
      const assets = config.assetSize === null ? [] : [{ name: PINNED[config.arch === 'arm64' ? 'arm64' : 'x64'].file, size: config.assetSize }]
      return new Response(JSON.stringify({ assets }), { status: 200 })
    }
    if (url.endsWith('/api/version')) {
      if (!config.healthy) throw new TypeError('fetch failed')
      return new Response(JSON.stringify({ version: config.healthVersion }), { status: 200 })
    }
    if (url.endsWith('/api/tags')) return new Response(JSON.stringify(config.tagsBody !== undefined ? config.tagsBody : { models: config.models.map((m) => ({ name: m.name, model: m.name, size: m.size, digest: 'd' })) }), { status: 200 })
    if (url.endsWith('/api/show')) {
      const asked = JSON.parse(String(init?.body ?? '{}')) as { model?: string }
      const found = config.models.find((m) => m.name === asked.model)
      if (!found || config.showStatus !== 200) return new Response('{"error":"model not found"}', { status: found ? config.showStatus : 404 })
      return new Response(JSON.stringify({ ...(found.capabilities !== undefined ? { capabilities: found.capabilities } : {}), model_info: found.context ? { 'general.architecture': 'x', 'x.context_length': found.context } : {} }), { status: 200 })
    }
    if (url.endsWith('/api/pull')) {
      const asked = JSON.parse(String(init?.body ?? '{}')) as { model?: string }
      pulls.push(String(asked.model))
      if (!config.pullResponse) throw new TypeError('fetch failed')
      return config.pullResponse(String(asked.model), init?.signal ?? undefined)
    }
    if (url.endsWith('/api/delete')) {
      const asked = JSON.parse(String(init?.body ?? '{}')) as { model?: string }
      const at = config.models.findIndex((m) => m.name === asked.model)
      if (at < 0) return new Response('{"error":"model not found"}', { status: 404 })
      config.models.splice(at, 1)
      return new Response('', { status: 200 })
    }
    return new Response('{}', { status: 200 })
  }) as typeof globalThis.fetch

  const deps: OllamaDeps = {
    dataDir: DATA,
    settings: () => settings,
    patchSettings: (patch) => {
      settings.ollama = patch.ollama
      patches.push(patch.ollama)
    },
    host: {
      request: async (request) => {
        confirms.push(request)
        return { ok: config.confirm, message: '' }
      }
    },
    emit: (message) => void messages.push(message),
    platform: { arch: () => config.arch, totalmem: () => config.ram, freeBytes: () => config.free, baseEnv: () => ({ SystemRoot: 'C:\\Windows', OLLAMA_HOST: '0.0.0.0', SECRET: 'x' }) },
    http: { fetch },
    files,
    download: async (url, dest, options) => {
      downloads.push(url)
      options.onBytes(1000)
      if (config.downloadHook) await config.downloadHook(options.signal)
      if (config.downloadError) throw config.downloadError
      files.tree.set(dest, 'zip')
      return { sha256: config.zipSha, bytes: config.assetSize ?? 0 }
    },
    hashFile: async () => config.exeSha,
    unzip: async (_zip, into, signal) => {
      if (config.unzipHook) await config.unzipHook(signal)
      if (config.unzipError) throw config.unzipError
      files.tree.set(join(into, 'ollama.exe'), 'exe')
    },
    signature: async () => ({ ...config.signature, unsigned: config.signature.unsigned ?? (!config.signature.valid && config.signature.subject === '') }),
    spawn: (exe, args, options) => {
      spawns.push({ exe, args, ...options })
      const listeners: Array<(code: number | null) => void> = []
      const process = { pid: config.pid, onExit: (cb: (code: number | null) => void) => void listeners.push(cb), tail: () => 'server log tail', exit: (code: number | null) => { for (const cb of listeners) cb(code) } }
      processes.push(process)
      return process
    },
    record: (what, error) => void records.push({ what, error }),
    killTree: async (pid) => {
      kills.push(pid)
    },
    probe: async () => config.port,
    clock: {
      now: () => now,
      setInterval(callback, ms) {
        const timer = { callback, ms, next: now + ms, live: true }
        timers.push(timer)
        return () => {
          timer.live = false
        }
      }
    }
  }

  return {
    deps,
    files,
    messages,
    patches,
    settings,
    fetches,
    pulls,
    confirms,
    spawns,
    kills,
    records,
    downloads,
    processes,
    config,
    clock,
    installProgram(version = x64.version) {
      files.tree.set(EXE, 'exe')
      files.writeJson(join(OLLAMA_DIR, 'install.json'), { version, arch: 'x64', installedAt: 1 })
      settings.ollama = { ...settings.ollama, installed: true }
    }
  }
}

export { sha }
