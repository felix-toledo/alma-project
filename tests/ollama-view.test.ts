import { describe, expect, it } from 'vitest'
import { GIB } from '../src/shared/ollama/constants'
import { checkMachine } from '../src/shared/ollama/requirements'
import { agentModelWarning, formatGb, machineNotes, pullRefusalKey, toolBadge } from '../src/shared/ollama/view'

const model = (name: string, tools: 'able' | 'not' | 'unknown') => ({ name, sizeBytes: GIB, tools })

describe('what the Ollama card shows', () => {
  it('AC-3.1 the tool badge is ok, warn or muted from the reported support', () => {
    expect(toolBadge('able')).toEqual({ tone: 'ok', key: 'settings.ollama.tools.able' })
    expect(toolBadge('not')).toEqual({ tone: 'warn', key: 'settings.ollama.tools.not' })
    expect(toolBadge('unknown')).toEqual({ tone: 'muted', key: 'settings.ollama.tools.unknown' })
  })

  it('AC-4.1 an agent on a model without tools, or with unknown support, carries a visible warning', () => {
    const installed = [model('a:1b', 'able'), model('b:1b', 'not'), model('c:1b', 'unknown')]
    expect(agentModelWarning('a:1b', installed, '')).toBeNull()
    expect(agentModelWarning('b:1b', installed, '')).toBe('settings.ollama.agent.noTools')
    expect(agentModelWarning('c:1b', installed, '')).toBe('settings.ollama.agent.unknownTools')
  })

  it('AC-4.1 an empty model field is judged by the model it would use', () => {
    const installed = [model('b:1b', 'not'), model('a:1b', 'able')]
    expect(agentModelWarning('', installed, '')).toBeNull()
    expect(agentModelWarning('', installed, 'b:1b')).toBe('settings.ollama.agent.noTools')
    expect(agentModelWarning('', [model('b:1b', 'not')], '')).toBeNull()
  })

  it('AC-4.1 a model not on the list gets no warning (the server may be stopped)', () => {
    expect(agentModelWarning('zzz:1b', [model('a:1b', 'able')], '')).toBeNull()
  })

  it('AC-3.6 every refusal of a model name has its own text key', () => {
    for (const reason of ['empty', 'otherRegistry', 'path', 'cloud', 'malformed', 'busy', 'notRunning'] as const) {
      expect(pullRefusalKey(reason)).toBe(`settings.ollama.pull.refuse.${reason}`)
    }
  })

  it('AC-1.1 the machine report names the memory, the free disk, the blockers and the warnings', () => {
    const low = checkMachine({ arch: 'x64', ramBytes: 4 * GIB, freeBytes: 1 * GIB, archiveBytes: null })
    const keys = machineNotes(low).map((n) => n.key)
    expect(keys).toContain('settings.ollama.machine.ram')
    expect(keys).toContain('settings.ollama.machine.free')
    expect(keys).toContain('settings.ollama.machine.blockerDisk')
    expect(keys).toContain('settings.ollama.machine.warnRam')
    const odd = checkMachine({ arch: 'ia32', ramBytes: 16 * GIB, freeBytes: 100 * GIB, archiveBytes: null })
    expect(machineNotes(odd).map((n) => n.key)).toContain('settings.ollama.machine.blockerArch')
    const fine = checkMachine({ arch: 'x64', ramBytes: 16 * GIB, freeBytes: 100 * GIB, archiveBytes: null })
    expect(machineNotes(fine).map((n) => n.key)).toEqual(['settings.ollama.machine.ram', 'settings.ollama.machine.free'])
  })

  it('AC-3.1 sizes are shown in decimal gigabytes with one decimal, like the dialog', () => {
    expect(formatGb(2_497_293_931)).toBe('2.5')
    expect(formatGb(0)).toBe('0.0')
  })
})
