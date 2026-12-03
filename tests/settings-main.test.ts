import { describe, expect, it } from 'vitest'
import { securityDialog, settingsOwedLines } from '../src/main/messages'
import { confirmationsOwed } from '../src/shared/settings-policy'
import { defaultSettings } from '../src/shared/defaults'

describe('the native dialog for a settings change an agent proposed (spec 041)', () => {
  it('AC-3.2 each change that widens agents lists what it allows, by name, in both languages', () => {
    const before = defaultSettings('en')
    const after = {
      ...before,
      alwaysAllowTools: ['run_command'],
      agents: before.agents.map((agent) => (agent.id === 'investigador' ? { ...agent, allowMcp: true, tools: [...agent.tools, 'run_command'], autoApproveTools: ['write_file'] } : agent)),
      autoReview: { ...before.autoReview, instructions: 'x' }
    }
    const owed = confirmationsOwed(before, after, 'agent')
    for (const language of ['es', 'en'] as const) {
      const lines = settingsOwedLines(language, owed)
      expect(lines).toHaveLength(5)
      expect(lines.join('\n')).toContain('run_command')
      expect(lines.join('\n')).not.toMatch(/\{names\}/)
      const dialog = securityDialog(language, 'settings', lines)
      expect(dialog.detail).toBe(lines.join('\n'))
      expect(dialog.message).not.toBe('')
    }
    // the program, remote and always-allow dialogs keep their own lines
    expect(settingsOwedLines('en', [{ kind: 'mcpStdio', names: ['a'] }, { kind: 'mcpRemote', names: ['b'] }, { kind: 'alwaysAllowMode', names: [] }])).toEqual([])
  })
})
