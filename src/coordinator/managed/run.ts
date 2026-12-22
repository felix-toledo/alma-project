import { spawn } from 'node:child_process'

export interface RunResult {
  code: number | null
  stdout: Buffer
  stderr: Buffer
}

export function run(command: string, args: string[], options: { input?: string | Buffer; timeoutMs?: number; signal?: AbortSignal; env?: Record<string, string> } = {}): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    // `env`, when given, is the whole environment of the child: nothing of Alma's own travels with it
    const child = spawn(command, args, { windowsHide: true, signal: options.signal, ...(options.env ? { env: options.env } : {}) })
    const out: Buffer[] = []
    const err: Buffer[] = []
    child.stdout.on('data', (chunk: Buffer) => out.push(chunk))
    child.stderr.on('data', (chunk: Buffer) => err.push(chunk))
    const timer = options.timeoutMs ? setTimeout(() => child.kill(), options.timeoutMs) : undefined
    child.on('error', reject)
    child.on('close', (code) => {
      clearTimeout(timer)
      resolve({ code, stdout: Buffer.concat(out), stderr: Buffer.concat(err) })
    })
    child.stdin.on('error', () => {})
    child.stdin.end(options.input)
  })
}
