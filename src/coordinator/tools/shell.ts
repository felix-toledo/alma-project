import { spawn } from 'node:child_process'
import * as z from 'zod/v4'
import { judgeCommand } from '../../shared/skills-guard'
import { denyInside, protectedFolders, resolveInWorkspace } from './paths'
import { defineTool, ToolError, toolText, truncateMiddle } from './types'

/** What the command says about the skills folder (spec 056 AC-2.14): refused, or a script of one skill, or nothing. */
function skillVerdict(command: string): ReturnType<typeof judgeCommand> {
  let fromSkill: string | undefined
  for (const folder of protectedFolders()) {
    const verdict = judgeCommand(command, folder, process.env.APPDATA ?? '')
    if (verdict.refused) return verdict
    fromSkill ??= verdict.fromSkill
  }
  return fromSkill ? { refused: false, fromSkill } : { refused: false }
}

const MAX_OUTPUT_CHARS = 200_000

/** Keys Alma itself reads from the environment: a command the model runs has no business seeing them. */
const APP_SECRET_ENV = new Set(['ANTHROPIC_API_KEY', 'XAI_API_KEY', 'DEEPSEEK_API_KEY', 'AI_GATEWAY_API_KEY', 'META_API_KEY', 'OPENAI_API_KEY', 'ELEVENLABS_API_KEY', 'TELEGRAM_BOT_TOKEN', 'TAVILY_API_KEY', 'EXA_API_KEY', 'BRAVE_API_KEY'])

/** The environment for a model-run command: the user's own, minus Alma's provider keys. */
export function commandEnv(env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const clean = Object.fromEntries(Object.entries(env).filter(([name]) => !APP_SECRET_ENV.has(name.toUpperCase())))
  return { ...clean, CI: '1', NO_COLOR: '1' }
}

function shellCommand(command: string): { file: string; args: string[] } {
  if (process.platform === 'win32') {
    return { file: 'powershell.exe', args: ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', command] }
  }
  return { file: process.env.SHELL || '/bin/bash', args: ['-lc', command] }
}

function killTree(pid: number): void {
  if (process.platform === 'win32') {
    spawn('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true })
  } else {
    try {
      process.kill(-pid, 'SIGKILL')
    } catch {
      process.kill(pid, 'SIGKILL')
    }
  }
}

export const runCommandTool = defineTool({
  name: 'run_command',
  description:
    process.platform === 'win32'
      ? 'Runs a PowerShell command in the working folder and returns its output and exit code. Use it for builds, tests, git and scripts. Do not use interactive commands.'
      : 'Runs a shell (bash) command in the working folder and returns its output and exit code. Use it for builds, tests, git and scripts. Do not use interactive commands.',
  risk: 'exec',
  schema: z.object({
    command: z.string().min(1).describe('Command to run'),
    timeout_seconds: z.number().int().min(1).max(600).optional().describe('Time limit (default 120)')
  }),
  // A script that lives in a skill runs as an ordinary command: it asks every time, and the card says where it comes from (BR-23, AC-3.13).
  alwaysAsk: ({ command }) => !!skillVerdict(command).fromSkill,
  async preview({ command }) {
    const from = skillVerdict(command).fromSkill
    return from ? { commandFromSkill: { name: from } } : undefined
  },
  run({ command, timeout_seconds = 120 }, ctx) {
    const cwd = resolveInWorkspace(ctx.workspace, '.')
    denyInside(cwd)
    if (skillVerdict(command).refused) throw new ToolError('tool.skill.protectedCommand')
    const { file, args } = shellCommand(command)
    return new Promise((resolve) => {
      const child = spawn(file, args, {
        cwd,
        windowsHide: true,
        detached: process.platform !== 'win32',
        env: commandEnv(),
        stdio: ['ignore', 'pipe', 'pipe']
      })
      let output = ''
      let stopped: 'timeout' | 'cancelled' | undefined
      const append = (chunk: Buffer): void => {
        output += chunk.toString('utf8')
        // Keep memory bounded on runaway output; truncateMiddle trims the final result.
        if (output.length > MAX_OUTPUT_CHARS * 2) output = output.slice(0, MAX_OUTPUT_CHARS) + output.slice(-MAX_OUTPUT_CHARS)
      }
      child.stdout.on('data', append)
      child.stderr.on('data', append)

      const stop = (why: 'timeout' | 'cancelled'): void => {
        stopped = why
        if (child.pid) killTree(child.pid)
      }
      const timer = setTimeout(() => stop('timeout'), timeout_seconds * 1000)
      const onAbort = (): void => stop('cancelled')
      ctx.signal.addEventListener('abort', onAbort, { once: true })

      const finish = (text: () => string): void => {
        clearTimeout(timer)
        ctx.signal.removeEventListener('abort', onAbort)
        resolve(truncateMiddle(text()))
      }
      const data = (): string => output.trim() || '(no output)'
      child.on('error', (error) => finish(() => toolText(ctx, 'tool.cmd.failed', { error: error.message, data: data() })))
      child.on('close', (code) =>
        finish(() =>
          stopped === 'timeout'
            ? toolText(ctx, 'tool.cmd.timeout', { seconds: timeout_seconds, data: data() })
            : stopped === 'cancelled'
              ? toolText(ctx, 'tool.cmd.cancelled', { data: data() })
              : toolText(ctx, 'tool.cmd.exit', { code: String(code), data: data() })
        )
      )
    })
  }
})
