import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const electron = vi.hoisted(() => ({ userData: '' }))
vi.mock('electron', () => ({
  app: { getPath: () => electron.userData },
  safeStorage: { isEncryptionAvailable: () => false }
}))

import { SettingsStore } from '../src/main/settings'

const NONE = { installed: false, defaultModel: '' }

beforeEach(() => {
  electron.userData = mkdtempSync(join(tmpdir(), 'alma-ollama-settings-'))
})
afterEach(() => rmSync(electron.userData, { recursive: true, force: true }))

describe('the ollama section in main', () => {
  it('AC-5.6 main refuses ollama from the window and sanitizes it on load', () => {
    const cases: [unknown, unknown][] = [
      [{ installed: 'yes', defaultModel: 5 }, NONE],
      [null, NONE],
      ['x', NONE],
      [[], NONE],
      [{ installed: true, defaultModel: 'a'.repeat(500) }, { installed: true, defaultModel: '' }],
      [{ installed: true, defaultModel: 'x\ny' }, { installed: true, defaultModel: '' }]
    ]
    for (const [junk, expected] of cases) {
      writeFileSync(join(electron.userData, 'settings.json'), JSON.stringify({ ollama: junk }))
      expect(new SettingsStore(['es']).get().ollama).toEqual(expected)
    }
    writeFileSync(join(electron.userData, 'settings.json'), JSON.stringify({ ollama: { installed: true, defaultModel: 'qwen3:8b' } }))
    const store = new SettingsStore(['es'])
    expect(store.get().ollama).toEqual({ installed: true, defaultModel: 'qwen3:8b' })
    expect(store.update({ ollama: { installed: false, defaultModel: '' } }, 'window').ollama).toEqual({ installed: true, defaultModel: 'qwen3:8b' })
    expect(store.update({ ollama: { installed: true, defaultModel: 'qwen3:4b' } }, 'coordinator').ollama).toEqual({ installed: true, defaultModel: 'qwen3:4b' })
    expect(store.update({ ollama: { installed: 'x', defaultModel: 3 } as never }, 'coordinator').ollama).toEqual(NONE)
    expect(new SettingsStore(['es']).get().ollama).toEqual(NONE)
  })
})

import { confirmOllama } from '../src/main/ollama-confirm'
import { PINNED } from '../src/shared/ollama/artifact'
import type { AuditEvent } from '../src/shared/audit'

describe('the native dialog', () => {
  const setup = (answer = 0, language: 'es' | 'en' = 'en') => {
    const shown: Array<{ message: string; detail: string; buttons: string[]; defaultId: number; cancelId: number }> = []
    const audits: AuditEvent[] = []
    const deps = {
      showMessageBox: (options: (typeof shown)[number]) => {
        shown.push(options)
        return answer
      },
      language: () => language,
      audit: (event: AuditEvent) => void audits.push(event)
    }
    return { shown, audits, deps }
  }

  it('AC-1.2 the native dialog is built by main from pinned data', () => {
    const { shown, audits, deps } = setup()
    // fields the coordinator might add are ignored: host, file and version come from the pinned data
    const reply = confirmOllama({ action: 'ollama.confirm', kind: 'install', arch: 'x64', bytes: 1_808_745_969, url: 'https://evil.example/x.zip', file: 'evil.zip', version: '9.9.9' }, deps)
    expect(reply).toEqual({ ok: true, message: '' })
    const text = `${shown[0].message}\n${shown[0].detail}`
    expect(text).toContain('github.com')
    expect(text).toContain(PINNED.x64.file)
    expect(text).toContain(PINNED.x64.version)
    expect(text).toContain('1.8 GB')
    expect(text).not.toContain('evil')
    expect(text).not.toContain('9.9.9')
    // the default button is Cancel, and closing the box is Cancel
    expect(shown[0].defaultId).toBe(1)
    expect(shown[0].cancelId).toBe(1)
    expect(audits).toEqual([{ action: 'ollama.confirm', actor: 'user', target: 'install', outcome: 'ok', detail: { arch: 'x64', version: PINNED.x64.version } }])

    // declined or closed
    const declined = setup(1)
    expect(confirmOllama({ action: 'ollama.confirm', kind: 'install', arch: 'x64', bytes: 5 }, declined.deps).ok).toBe(false)
    expect(declined.audits[0].outcome).toBe('denied')

    // an update says so, and arm64 names the arm64 file, in the language of the app
    const spanish = setup(0, 'es')
    confirmOllama({ action: 'ollama.confirm', kind: 'update', arch: 'arm64', bytes: 466_513_638 }, spanish.deps)
    const spanishText = `${spanish.shown[0].message}\n${spanish.shown[0].detail}`
    expect(spanishText).toContain(PINNED.arm64.file)
    expect(spanishText).toContain('0.5 GB')
    expect(spanishText).toMatch(/actualiz/i)
    expect(spanish.audits[0].target).toBe('update')

    // a request main does not understand shows nothing and is refused
    for (const bad of [
      { action: 'ollama.confirm', kind: 'install', arch: 'x64', bytes: 0 },
      { action: 'ollama.confirm', kind: 'install', arch: 'x64', bytes: -5 },
      { action: 'ollama.confirm', kind: 'install', arch: 'x64', bytes: 1.5 },
      { action: 'ollama.confirm', kind: 'install', arch: 'x64', bytes: Number.NaN },
      { action: 'ollama.confirm', kind: 'install', arch: 'x64', bytes: '100' },
      { action: 'ollama.confirm', kind: 'install', arch: 'ia32', bytes: 100 },
      { action: 'ollama.confirm', kind: 'reinstall', arch: 'x64', bytes: 100 },
      { action: 'ollama.confirm', arch: 'x64', bytes: 100 },
      null,
      'x'
    ]) {
      const t = setup()
      expect(confirmOllama(bad, t.deps).ok, JSON.stringify(bad)).toBe(false)
      expect(t.shown).toEqual([])
      expect(t.audits[0]).toMatchObject({ action: 'ollama.confirm', outcome: 'denied' })
    }
  })
})

import { reapOllama, type OllamaReapDeps } from '../src/main/ollama-reap'

describe('the reap of a recorded server', () => {
  const record = { pid: 42, exe: 'C:\\data\\ollama\\program\\ollama.exe', startedAt: 1 }
  const make = (over: Partial<OllamaReapDeps>) => {
    const killed: number[] = []
    const removed: string[] = []
    const deps: OllamaReapDeps = {
      readJson: () => record,
      processPath: () => record.exe,
      killTree: async (pid) => {
        killed.push(pid)
      },
      remove: (path) => {
        removed.push(path)
      },
      ...over,
    }
    return { deps, killed, removed }
  }

  it('AC-2.4 ends a live process that is the recorded Alma exe and removes the record', async () => {
    const { deps, killed, removed } = make({})
    await reapOllama('C:\\data', deps)
    expect(killed).toEqual([42])
    expect(removed).toHaveLength(1)
  })

  it('AC-2.4 leaves a reused pid alone but removes the stale record', async () => {
    const { deps, killed, removed } = make({ processPath: () => 'C:\\Windows\\notepad.exe' })
    await reapOllama('C:\\data', deps)
    expect(killed).toEqual([])
    expect(removed).toHaveLength(1)
  })

  it('AC-2.4 a record with no live process is just removed, and no record does nothing', async () => {
    const a = make({ processPath: () => null })
    await reapOllama('C:\\data', a.deps)
    expect(a.killed).toEqual([])
    expect(a.removed).toHaveLength(1)
    const b = make({ readJson: () => null })
    await reapOllama('C:\\data', b.deps)
    expect(b.killed).toEqual([])
    expect(b.removed).toEqual([])
  })

  it('AC-2.4 a malformed record is removed and nothing is killed', async () => {
    const { deps, killed, removed } = make({ readJson: () => ({ pid: 'x' }) })
    await reapOllama('C:\\data', deps)
    expect(killed).toEqual([])
    expect(removed).toHaveLength(1)
  })
})
