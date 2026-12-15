import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { editFileTool, writeFileTool } from '../src/coordinator/tools/fs'
import { protectFolder, protectedFolders } from '../src/coordinator/tools/paths'
import { runCommandTool } from '../src/coordinator/tools/shell'
import type { ToolContext } from '../src/coordinator/tools/types'
import { judgeCommand } from '../src/shared/skills-guard'

let root: string
let skills: string
let work: string
const ctx = (workspace: string): ToolContext => ({ workspace, signal: new AbortController().signal, settings: {} }) as unknown as ToolContext

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'alma-guard-')))
  skills = join(root, 'AppData', 'Alma', 'skills')
  work = join(root, 'work')
  mkdirSync(join(skills, 'plan-trip'), { recursive: true })
  mkdirSync(work)
  protectedFolders().length = 0
  protectFolder(skills)
})
afterEach(() => {
  protectedFolders().length = 0
  rmSync(root, { recursive: true, force: true })
})

describe('the skills folder is not reachable by the other tools', () => {
  it('AC-2.14 file tools and run_command refuse the skills folder', async () => {
    // a workspace that contains it
    const parent = ctx(join(root, 'AppData', 'Alma'))
    await expect(writeFileTool.run({ path: 'skills/plan-trip/SKILL.md', content: 'x' }, parent)).rejects.toThrow(/skills live/)
    await expect(editFileTool.run({ path: 'skills/plan-trip/SKILL.md', old_string: 'a', new_string: 'b' }, parent)).rejects.toThrow(/skills live/)
    // a workspace that IS it, and a command with the folder as cwd
    await expect((async () => runCommandTool.run({ command: 'dir' }, ctx(skills)))()).rejects.toThrow(/skills live/)
    // a symlink (junction) in the workspace pointing at it
    try {
      symlinkSync(skills, join(work, 'link'), 'junction')
      await expect(writeFileTool.run({ path: 'link/plan-trip/x.md', content: 'x' }, ctx(work))).rejects.toThrow(/skills live/)
    } catch (error) {
      if (!/skills live/.test(String(error))) console.warn('junction not available here:', (error as Error).message)
    }
    // ordinary writes elsewhere still work
    writeFileSync(join(work, 'a.txt'), '')
    await expect(writeFileTool.run({ path: 'b.txt', content: 'ok' }, ctx(work))).resolves.toContain('b.txt')
    // text forms
    const appData = join(root, 'AppData')
    const bad = [skills, skills.replaceAll('\\', '/'), skills.toUpperCase(), '%APPDATA%\\Alma\\skills', '$env:APPDATA\\Alma\\skills', '%appdata%/alma/skills/plan-trip/SKILL.md', `del "${skills}\\plan-trip"`]
    for (const text of bad) expect(judgeCommand(`Remove-Item ${text}`, skills, appData).refused, text).toBe(true)
    expect(judgeCommand('git status', skills, appData)).toEqual({ refused: false })
    await expect((async () => runCommandTool.run({ command: `Remove-Item ${skills}\\plan-trip`, timeout_seconds: 5 }, ctx(work)))()).rejects.toThrow(/names the skills folder/)
  })

  it('AC-3.13 a script runs only as an ordinary run_command with its card', async () => {
    const appData = join(root, 'AppData')
    const run = `powershell -File ${skills}\\plan-trip\\run.ps1`
    expect(judgeCommand(run, skills, appData)).toEqual({ refused: false, fromSkill: 'plan-trip' })
    expect(judgeCommand(`& "%APPDATA%\\Alma\\skills\\plan-trip\\scripts\\go.py"`, skills, appData)).toEqual({ refused: false, fromSkill: 'plan-trip' })
    // not a script, a way out, or two skills: refused
    expect(judgeCommand(`type ${skills}\\plan-trip\\notes.md`, skills, appData).refused).toBe(true)
    expect(judgeCommand(`${skills}\\plan-trip\\..\\other\\x.ps1`, skills, appData).refused).toBe(true)
    expect(runCommandTool.alwaysAsk?.({ command: run }, ctx(work))).toBe(true)
    expect(runCommandTool.alwaysAsk?.({ command: 'git status' }, ctx(work))).toBe(false)
    expect(await runCommandTool.preview?.({ command: run }, ctx(work))).toEqual({ commandFromSkill: { name: 'plan-trip' } })
    expect(await runCommandTool.preview?.({ command: 'git status' }, ctx(work))).toBeUndefined()
  })
})
