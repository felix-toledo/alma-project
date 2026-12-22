import { redactSecrets } from '../../shared/oauth'

const MAX_LINES = 10
const MAX_CHARS = 1500
const MAX_LINE_CHARS = 2000
// `Authorization: Bearer x`, `api_key=x`, `token: x`: whatever follows the name is dropped
const NAMED_SECRET = /(authorization|api[_-]?key|token|secret|password|passwd)(\s*[:=]\s*)(bearer\s+)?\S+/gi

/** The last lines the server printed, kept for the crash message. Bounded, and cleaned of anything that looks like a secret. */
export class LogTail {
  private lines: string[] = ['']

  constructor(private readonly secrets: () => readonly string[]) {}

  push(chunk: string): void {
    const parts = chunk.split(/\r?\n/)
    this.lines[this.lines.length - 1] = (this.lines[this.lines.length - 1] + parts[0]).slice(-MAX_LINE_CHARS)
    this.lines.push(...parts.slice(1).map((line) => line.slice(-MAX_LINE_CHARS)))
    if (this.lines.length > MAX_LINES * 4) this.lines = this.lines.slice(-MAX_LINES * 2)
  }

  text(): string {
    const recent = this.lines.slice(-MAX_LINES).join('\n').trim()
    const clean = redactSecrets(recent, this.secrets()).replace(NAMED_SECRET, '$1$2***')
    return clean.slice(-MAX_CHARS)
  }
}
