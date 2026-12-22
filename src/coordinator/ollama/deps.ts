import type { OllamaSettings } from '../../shared/ollama/settings'
import type { OllamaStatus } from '../../shared/ollama/status'
import type { OllamaConfirmRequest } from '../../shared/ollama/types'
import type { Language } from '../../shared/i18n/language'
import type { PullEvent } from '../../shared/ollama/progress'

export interface ManagedFiles {
  exists(path: string): boolean
  mkdir(path: string): void
  rename(from: string, to: string): void
  /** Recursive and forgiving: a missing path is not an error. */
  rm(path: string): void
  readJson(path: string): unknown | null
  writeJson(path: string, value: unknown): void
}

export interface ServerProcess {
  pid: number
  onExit(callback: (code: number | null) => void): void
  /** The last lines the server printed, for the crash message. */
  tail(): string
}

export type OllamaMessage =
  | { type: 'ollama.status'; status: OllamaStatus }
  | { type: 'ollama.pull'; pull: PullEvent | null }

export interface OllamaDeps {
  dataDir: string
  settings(): { language: Language; ollama: OllamaSettings }
  patchSettings(patch: { ollama: OllamaSettings }): void
  host: { request(request: OllamaConfirmRequest): Promise<{ ok: boolean; message: string }> }
  emit(message: OllamaMessage): void
  platform: { arch(): string; totalmem(): number; freeBytes(dir: string): number; baseEnv(): Record<string, string | undefined> }
  http: { fetch: typeof fetch }
  files: ManagedFiles
  download(url: string, dest: string, options: { signal: AbortSignal; onBytes(n: number): void; maxBytes?: number }): Promise<{ sha256: string; bytes: number }>
  hashFile(path: string): Promise<string>
  unzip(zip: string, into: string, signal: AbortSignal): Promise<void>
  /** `unsigned`: Authenticode says NotSigned (no signature at all); any other invalid status is a failure. */
  signature(exe: string, signal: AbortSignal): Promise<{ valid: boolean; unsigned: boolean; subject: string }>
  spawn(exe: string, args: string[], options: { cwd: string; env: Record<string, string> }): ServerProcess
  killTree(pid: number): Promise<void>
  /** A problem that is not shown to the person but must not vanish (audit, secrets removed). */
  record(what: string, error: unknown): void
  probe(port: number): Promise<'free' | 'ollama' | 'other'>
  clock: { now(): number; setInterval(callback: () => void, ms: number): () => void }
}
