// The real ports of `OllamaServer`: files, process, network and clock. Glue only; the rules are in `shared/ollama` and the tests use fakes.
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { totalmem } from 'node:os'
import { dirname } from 'node:path'
import { audit } from '../../shared/audit'
import { isAllowedDownloadHost } from '../../shared/ollama/artifact'
import type { Language } from '../../shared/i18n/language'
import type { OllamaSettings } from '../../shared/ollama/settings'
import type { HostRequest } from '../../shared/types'
import { freeBytes } from '../managed/disk'
import { downloadToFile } from '../managed/download'
import { portBusy } from '../managed/port'
import { killTree } from '../managed/tree-kill'
import { unzip } from '../managed/unpack'
import type { ManagedFiles, OllamaDeps, OllamaMessage, ServerProcess } from './deps'
import { LogTail } from './log-tail'
import { readSignature } from './signature'

export interface RealDepsInput {
  dataDir: string
  settings(): { language: Language; ollama: OllamaSettings }
  patchSettings(patch: { ollama: OllamaSettings }): void
  host: { request(request: HostRequest): Promise<{ ok: boolean; message: string }> }
  emit(message: OllamaMessage): void
  /** Secrets of Alma that must never reach a status text (the provider keys). */
  secrets(): readonly string[]
}

const files: ManagedFiles = {
  exists: (path) => existsSync(path),
  mkdir: (path) => void mkdirSync(path, { recursive: true }),
  rename: (from, to) => renameSync(from, to),
  rm: (path) => rmSync(path, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }),
  readJson(path) {
    try {
      return JSON.parse(readFileSync(path, 'utf8')) as unknown
    } catch {
      return null
    }
  },
  writeJson(path, value) {
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, JSON.stringify(value))
  }
}

function hashFile(path: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256')
    createReadStream(path)
      .on('data', (chunk) => hash.update(chunk))
      .on('error', reject)
      .on('end', () => resolve(hash.digest('hex')))
  })
}

/** Who answers on the port: the program's own server says its version, anything else is "other". */
async function probe(port: number): Promise<'free' | 'ollama' | 'other'> {
  if (!(await portBusy(port))) return 'free'
  try {
    const response = await fetch(`http://127.0.0.1:${port}/api/version`, { signal: AbortSignal.timeout(1500) })
    const body = (await response.json()) as { version?: unknown }
    return response.ok && typeof body.version === 'string' ? 'ollama' : 'other'
  } catch {
    return 'other'
  }
}

export function createOllamaDeps(input: RealDepsInput): OllamaDeps {
  return {
    dataDir: input.dataDir,
    settings: input.settings,
    patchSettings: input.patchSettings,
    host: input.host as OllamaDeps['host'],
    emit: input.emit,
    platform: { arch: () => process.arch, totalmem, freeBytes, baseEnv: () => process.env },
    http: { fetch: (url, init) => fetch(url, init) },
    files,
    download: (url, dest, options) => downloadToFile(url, dest, { ...options, fetch, allowHost: isAllowedDownloadHost }),
    hashFile,
    unzip: (zip, into, signal) => unzip(zip, into, signal),
    signature: (exe, signal) => readSignature(exe, signal),
    spawn(exe, args, options): ServerProcess {
      const tail = new LogTail(input.secrets)
      const child = spawn(exe, args, { cwd: options.cwd, env: options.env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
      child.stdout.on('data', (chunk: Buffer) => tail.push(chunk.toString('utf8')))
      child.stderr.on('data', (chunk: Buffer) => tail.push(chunk.toString('utf8')))
      return {
        pid: child.pid ?? 0,
        onExit(callback) {
          child.once('exit', (code) => callback(code))
          child.once('error', () => callback(null))
        },
        tail: () => tail.text()
      }
    },
    killTree: (pid) => killTree(pid),
    record: (what, error) => audit({ action: 'ollama.problem', actor: 'system', target: what, outcome: 'error', detail: { message: error instanceof Error ? error.message.slice(0, 200) : 'unknown' } }),
    probe,
    clock: {
      now: () => Date.now(),
      setInterval(callback, ms) {
        const timer = setInterval(callback, ms)
        return () => clearInterval(timer)
      }
    }
  }
}
