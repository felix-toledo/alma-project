import { join } from 'node:path'
import { shouldReap } from '../shared/ollama/reap'

export interface OllamaReapDeps {
  readJson(path: string): unknown
  processPath(pid: number): string | null
  killTree(pid: number): Promise<void>
  remove(path: string): void
}

// Ends a server Alma recorded but never got to stop (crash, forced quit), then forgets the record
export async function reapOllama(dataDir: string, deps: OllamaReapDeps): Promise<void> {
  const file = join(dataDir, 'ollama', 'server.json')
  const raw = deps.readJson(file) as { pid?: unknown; exe?: unknown } | null
  if (!raw) return
  const record = typeof raw.pid === 'number' && typeof raw.exe === 'string' ? { pid: raw.pid, exe: raw.exe } : null
  if (record) {
    const path = deps.processPath(record.pid)
    if (shouldReap(record, path ? { pid: record.pid, exe: path } : null)) await deps.killTree(record.pid).catch(() => {})
  }
  deps.remove(file)
}
