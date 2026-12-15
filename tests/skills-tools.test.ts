import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createSkillsReader } from '../src/coordinator/skills-reader'
import { loadSkillTool, offersSkills, readSkillFileTool } from '../src/coordinator/tools/skills'
import type { ToolContext } from '../src/coordinator/tools/types'
import { defaultSettings } from '../src/shared/defaults'

let root: string
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'alma-skill-tools-'))
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

function skill(name: string, files: Record<string, string> = {}): void {
  mkdirSync(join(root, name), { recursive: true })
  writeFileSync(join(root, name, 'SKILL.md'), `---\nname: ${name}\ndescription: Does ${name}.\n---\nBody of ${name}.`)
  for (const [path, content] of Object.entries(files)) writeFileSync(join(root, name, path), content)
}

function ctx(enabled: Record<string, boolean>, limit?: string[]): ToolContext {
  const settings = defaultSettings('en')
  settings.skills = { enabled, starters: {}, seeded: true }
  settings.agents = settings.agents.map((a) => (a.id === 'general' ? { ...a, skills: limit } : a))
  return { workspace: '', signal: new AbortController().signal, settings, agentId: 'general', skills: createSkillsReader(root, () => settings.skills) } as unknown as ToolContext
}

describe('skill tools', () => {
  it('AC-2.2 load_skill returns the body and the file list', async () => {
    skill('plan-trip', { 'checklist.md': 'x' })
    expect(loadSkillTool.risk).toBe('read')
    expect(readSkillFileTool.risk).toBe('read')
    const out = await loadSkillTool.run({ name: 'plan-trip' }, ctx({ 'plan-trip': true }))
    expect(out).toContain('Body of plan-trip.')
    expect(out).toContain('- checklist.md')
  })

  it('AC-2.3 an unavailable skill gives one answer', async () => {
    skill('off-one')
    skill('allowed')
    skill('limited')
    mkdirSync(join(root, 'broken'))
    const c = ctx({ 'off-one': false, allowed: true, limited: true, broken: true }, ['allowed'])
    const messages = new Set<string>()
    for (const name of ['missing', 'off-one', 'broken', 'limited']) {
      const error = await loadSkillTool.run({ name }, c).catch((e: Error) => e)
      messages.add((error as Error).message.replace(name, '<n>'))
    }
    expect([...messages]).toEqual(['There is no skill "<n>" you can use.'])
  })

  it('AC-2.4 read_skill_file reads a bundled file and refuses the rest', async () => {
    skill('plan-trip', { 'checklist.md': 'items' })
    const c = ctx({ 'plan-trip': true })
    expect(await readSkillFileTool.run({ name: 'plan-trip', path: 'checklist.md' }, c)).toBe('items')
    await expect(readSkillFileTool.run({ name: 'plan-trip', path: '../plan-trip/SKILL.md' }, c)).rejects.toThrow()
    await expect(readSkillFileTool.run({ name: 'nope', path: 'a.md' }, c)).rejects.toThrow(/no skill/)
  })

  it('AC-2.12 the contact agent has no skills block and no skill tools', () => {
    expect(offersSkills({})).toBe(true)
    expect(offersSkills({ ownerTurn: true })).toBe(true)
    expect(offersSkills({ ownerTurn: false })).toBe(false)
  })
})
