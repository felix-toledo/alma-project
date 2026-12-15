import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createSkillsReader } from '../src/coordinator/skills-reader'
import type { SkillsSettings } from '../src/shared/types'

let root: string
let state: SkillsSettings
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'alma-skills-'))
  state = { enabled: {}, starters: {}, seeded: true }
})
afterEach(() => rmSync(root, { recursive: true, force: true }))

const skill = (name: string, body = 'Steps.', extra: Record<string, string> = {}): void => {
  mkdirSync(join(root, name), { recursive: true })
  writeFileSync(join(root, name, 'SKILL.md'), `---\nname: ${name}\ndescription: Does ${name}.\n---\n${body}`)
  for (const [path, content] of Object.entries(extra)) {
    mkdirSync(join(root, name, path, '..'), { recursive: true })
    writeFileSync(join(root, name, path), content)
  }
}
const link = (target: string, at: string): boolean => {
  try {
    symlinkSync(target, at, 'junction')
    return true
  } catch {
    return false
  }
}

describe('SkillsReader', () => {
  it('lists every folder with its problems', async () => {
    skill('good', 'Steps.', { 'notes/a.md': 'a', 'run.ps1': 'x' })
    mkdirSync(join(root, 'no-file'))
    mkdirSync(join(root, 'bad-name'))
    writeFileSync(join(root, 'bad-name', 'SKILL.md'), '---\nname: other\ndescription: x\n---\nbody')
    state.enabled = { good: true }
    const entries = await createSkillsReader(root, () => state).list()
    expect(entries.map((e) => e.name)).toEqual(['bad-name', 'good', 'no-file'])
    const good = entries.find((e) => e.name === 'good')!
    expect(good).toMatchObject({ enabled: true, origin: 'own', description: 'Does good.', problems: [], scripts: ['run.ps1'] })
    expect(good.files.sort()).toEqual(['notes/a.md', 'run.ps1'])
    expect(entries.find((e) => e.name === 'bad-name')!.problems).toEqual([{ code: 'name.mismatch' }])
    expect(entries.find((e) => e.name === 'bad-name')!).toMatchObject({ enabled: false, origin: 'found' })
    expect(entries.find((e) => e.name === 'no-file')!.problems).toEqual([{ code: 'frontmatter.missing' }])
  })

  it('refuses a reparse point', async () => {
    skill('real', 'Steps.', { 'a.md': 'a' })
    const outside = mkdtempSync(join(tmpdir(), 'alma-outside-'))
    writeFileSync(join(outside, 'secret.txt'), 'secret')
    try {
      const linked = link(outside, join(root, 'real', 'out'))
      const asSkill = link(join(root, 'real'), join(root, 'alias'))
      const reader = createSkillsReader(root, () => state)
      if (linked) await expect(reader.readFile('real', 'out/secret.txt')).rejects.toThrow(/not a file inside the skill folder/)
      if (asSkill) {
        const alias = (await reader.list()).find((e) => e.name === 'alias')!
        expect(alias.problems).toEqual([{ code: 'path.unsafe', path: 'alias' }])
        expect(await reader.load('alias')).toBeUndefined()
      }
      expect(await reader.readFile('real', 'a.md')).toBe('a')
    } finally {
      rmSync(outside, { recursive: true, force: true })
    }
  })

  it('AC-2.4 reader stays inside the folder and under the size limit', async () => {
    skill('real', 'Steps.', { 'a.md': 'a', 'big.md': 'x'.repeat(204_801) })
    const reader = createSkillsReader(root, () => state)
    for (const bad of ['../other/SKILL.md', 'C:\\Windows\\win.ini', '\\\\server\\x', '/etc/passwd', 'a.md:stream', 'big.md']) await expect(reader.readFile('real', bad), bad).rejects.toThrow()
    await expect(reader.readFile('../real', 'a.md')).rejects.toThrow()
    await expect(reader.readFile('real', 'missing.md')).rejects.toThrow(/no file/)
  })
})
