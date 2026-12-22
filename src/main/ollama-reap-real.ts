import { execFileSync } from 'node:child_process'
import { readFileSync, rmSync } from 'node:fs'
import { audit } from '../shared/audit'
import { system32 } from '../shared/system32'
import type { OllamaReapDeps } from './ollama-reap'

// Synchronous on purpose: on quit the process may be gone before an asynchronous call would finish
export const realReapDeps: OllamaReapDeps = {
  readJson(path) {
    try {
      return JSON.parse(readFileSync(path, 'utf8')) as unknown
    } catch {
      return null
    }
  },
  processPath(pid) {
    if (!Number.isInteger(pid) || pid <= 0) return null
    try {
      const script = `(Get-Process -Id ${pid} -ErrorAction Stop).Path`
      const out = execFileSync(system32('WindowsPowerShell\\v1.0\\powershell.exe'), ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true, timeout: 5000, encoding: 'utf8' })
      return out.trim() || null
    } catch {
      return null
    }
  },
  async killTree(pid) {
    if (!Number.isInteger(pid) || pid <= 0) return
    try {
      execFileSync(system32('taskkill.exe'), ['/PID', String(pid), '/T', '/F'], { windowsHide: true, timeout: 5000, stdio: 'ignore' })
    } catch (error) {
      // taskkill answers 128 when the process is already gone; anything else is written down
      if ((error as { status?: number }).status !== 128) audit({ action: 'ollama.problem', actor: 'system', target: 'reap.kill', outcome: 'error' })
    }
  },
  remove: (path) => rmSync(path, { force: true })
}
