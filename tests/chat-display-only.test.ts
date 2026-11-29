import { describe, expect, it } from 'vitest'
import { readSources } from './support/arch'

const ALLOWED = [/^src\/shared\/chat\/toolActivity\.ts$/, /^src\/shared\/(types|defaults)\.ts$/, /^src\/main\/settings\.ts$/, /^src\/shared\/i18n\//, /^src\/renderer\//]

/** Source files that mention the setting where only display code may. */
function readers(files: Record<string, string>): string[] {
  return Object.keys(files).filter((file) => /showToolActivity/.test(files[file]) && !ALLOWED.some((ok) => ok.test(file)))
}

describe('tool activity is display only (spec 040)', () => {
  it('AC-2.10 (040) nothing in coordinator, thread storage or the audit reads the setting', () => {
    // Negative fixture: the check must catch a coordinator file and a thread-storage file reading it.
    expect(readers({ 'src/coordinator/agent.ts': 'if (settings.chat.showToolActivity) {}', 'src/shared/threads.ts': 'showToolActivity', 'src/shared/audit.ts': 'x' })).toEqual([
      'src/coordinator/agent.ts',
      'src/shared/threads.ts'
    ])
    expect(readers(readSources(process.cwd()))).toEqual([])
  })
})
