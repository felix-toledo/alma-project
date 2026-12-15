import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { en } from '../src/shared/i18n/en'
import { parseSkillMd, SKILL_LIMITS, type StarterManifestEntry } from '../src/shared/skills'
import { isSpanish } from './support/i18n'

const root = join(__dirname, '../resources/skills')
const manifest = JSON.parse(readFileSync(join(root, 'manifest.json'), 'utf8')) as StarterManifestEntry[]

/** Every tool name the app registers, read from the sources: a starter naming a tool that does not exist fails here. */
function toolNames(): Set<string> {
  const names = new Set<string>()
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name)
      if (entry.isDirectory()) walk(full)
      else if (full.endsWith('.ts')) for (const m of readFileSync(full, 'utf8').matchAll(/^\s+name: '([a-z_]+)'/gm)) names.add(m[1])
    }
  }
  walk(join(__dirname, '../src/coordinator/tools'))
  walk(join(__dirname, '../src/coordinator/knowledge'))
  return names
}
const tools = toolNames()
const tabs = new Set(Object.entries(en).filter(([k]) => k.startsWith('settings.tab.')).map(([, v]) => String(v)))

const GROUPS = { office: 6, research: 6, writing: 6, alma: 8 } as const
const BASIC = ['using-alma', 'web-research', 'write-email', 'summarize-document', 'proofread', 'translate-es-en', 'routines-and-reminders', 'write-a-skill']

describe('the starter library', () => {
  it('AC-4.6 the manifest groups the 26 skills in the four groups and names what each needs', () => {
    expect(manifest).toHaveLength(26)
    for (const [group, count] of Object.entries(GROUPS)) expect(manifest.filter((e) => e.group === group), group).toHaveLength(count)
    expect(manifest.filter((e) => e.basic).map((e) => e.name).sort()).toEqual([...BASIC].sort())
    expect(new Set(manifest.map((e) => e.name)).size).toBe(26)
    expect(readdirSync(root).filter((f) => f !== 'manifest.json').sort()).toEqual(manifest.map((e) => e.name).sort())
  })

  describe.each(Object.keys(GROUPS))('%s', (group) => {
    it.each(manifest.filter((e) => e.group === group).map((e) => e.name))('AC-4.4 %s is valid, English, under the limit, script-free, and names only real tools', (name) => {
      const dir = join(root, name)
      expect(readdirSync(dir)).toEqual(['SKILL.md'])
      const text = readFileSync(join(dir, 'SKILL.md'), 'utf8')
      const parsed = parseSkillMd(text, name)
      if (!parsed.ok) throw new Error(`${name}: ${JSON.stringify(parsed.problems)}`)
      expect(parsed.body.length).toBeLessThan(SKILL_LIMITS.bodyMax)
      expect(parsed.meta.description.length).toBeLessThanOrEqual(SKILL_LIMITS.descriptionMax)
      expect(isSpanish(text.replace(/^name:.*$/m, '').replace(/rioplatense[\s\S]*?"contame"\)/, '')), `${name} is not English`).toBe(false)
      for (const m of parsed.body.matchAll(/`([a-z]+(?:_[a-z]+)+)`/g)) expect(tools.has(m[1]), `${name} names \`${m[1]}\` which is not a tool`).toBe(true)
    })
  })

  it('AC-4.5 a starter that needs a service says what to tell the person when it is off', () => {
    const needing = manifest.filter((e) => e.needs.length)
    expect(needing.length).toBeGreaterThan(0)
    for (const e of needing) {
      const body = readFileSync(join(root, e.name, 'SKILL.md'), 'utf8')
      expect(body, e.name).toContain('## When it is off')
      for (const tab of e.needs) {
        expect(tabs.has(tab) || ['Skills', 'Instructions'].includes(tab), `${e.name}: unknown tab ${tab}`).toBe(true)
        expect(body, e.name).toContain(`Settings > ${tab}`)
      }
    }
    expect(existsSync(join(root, 'manifest.json'))).toBe(true)
  })
})
