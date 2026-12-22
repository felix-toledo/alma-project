// A child process behind a port, so what runs it can be faked (spec 046 plan 10.1, 10.2). Never a shell string.
import { execFile } from 'node:child_process'
import { homedir } from 'node:os'
import { join } from 'node:path'

export interface ProcessRun {
  /** Runs `file` with `args` and ends the process tree it started at `timeoutMs` or when `signal` aborts; `code` is null then. */
  (file: string, args: readonly string[], opts: { signal?: AbortSignal; timeoutMs: number }): Promise<{ code: number | null; stdout: string; timedOut: boolean }>
}

/** A program of Windows by its absolute path, so nothing in the current directory or on the PATH can answer for it. */
export const system32 = (name: string, env: NodeJS.ProcessEnv = process.env): string => `${env.SystemRoot ?? 'C:\\Windows'}\\System32\\${name}`

/** winget's execution alias in the person's own WindowsApps folder: a fixed place the check and the install both use, never the PATH (BR-18). */
export const wingetPath = (env: NodeJS.ProcessEnv = process.env): string => join(env.LOCALAPPDATA ?? join(homedir(), 'AppData', 'Local'), 'Microsoft', 'WindowsApps', 'winget.exe')

export const realProcessRun: ProcessRun = (file, args, opts) =>
  new Promise((resolve) => {
    let timedOut = false
    const child = execFile(file, [...args], { windowsHide: true, maxBuffer: 1_000_000, encoding: 'utf8' }, (error, stdout) => {
      clearTimeout(timer)
      opts.signal?.removeEventListener('abort', stop)
      const code = error ? (typeof error.code === 'number' ? error.code : null) : 0
      resolve({ code: timedOut || opts.signal?.aborted ? null : code, stdout: String(stdout), timedOut })
    })
    // Only the process this call started, and its children (the installer winget launches), are ended.
    const stop = (): void => {
      if (child.pid) execFile(system32('taskkill.exe'), ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true }, () => undefined)
      else child.kill()
    }
    const timer = setTimeout(() => {
      timedOut = true
      stop()
    }, opts.timeoutMs)
    if (opts.signal?.aborted) stop()
    else opts.signal?.addEventListener('abort', stop, { once: true })
  })
