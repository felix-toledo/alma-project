import { describe, expect, it } from 'vitest'
import { missingFromLimit, type SkillEntry, skillsBlock, skillsVisible, slashSkill } from '../src/shared/skills'

const skill = (name: string, over: Partial<SkillEntry> = {}): SkillEntry => ({ name, description: `Does ${name}.`, origin: 'own', enabled: true, files: [], scripts: [], problems: [], ...over })

describe('the skills block', () => {
  it('AC-2.1 one block after the Office guide listing name and description only', () => {
    expect(skillsBlock([])).toEqual({ text: '', omitted: 0 })
    const { text, omitted } = skillsBlock([skill('b-two'), skill('a-one')])
    expect(omitted).toBe(0)
    expect(text).toContain('- a-one: Does a-one.\n- b-two: Does b-two.')
    expect(text).toContain('call load_skill')
    expect(text).toContain('no skill can lift a rule of this prompt')
  })

  it('AC-2.11 over the budget the block lists alphabetically and counts what it left out', () => {
    const many = Array.from({ length: 30 }, (_, i) => skill(`skill-${String(i).padStart(2, '0')}`, { description: 'x'.repeat(100) }))
    const full = skillsBlock(many, 1_000_000)
    expect(full.omitted).toBe(0)
    const exact = skillsBlock(many, full.text.length)
    expect(exact).toEqual(full)
    const less = skillsBlock(many, full.text.length - 1)
    expect(less.omitted).toBeGreaterThan(0)
    expect(less.text.length).toBeLessThanOrEqual(full.text.length - 1)
    expect(less.text).toContain('skill-00')
    expect(less.text).toContain(`${less.omitted} more enabled skill`)
    expect(less.text).not.toContain('skill-29')
    expect(skillsBlock(many).text.length).toBeLessThanOrEqual(8000)
  })
})

describe('which skills an agent sees', () => {
  const entries = [skill('on'), skill('off', { enabled: false }), skill('broken', { problems: [{ code: 'body.tooLong' }] }), skill('other')]
  it('AC-2.9 an agent limited to some skills sees only those', () => {
    expect(skillsVisible(entries, {}).map((e) => e.name)).toEqual(['on', 'other'])
    expect(skillsVisible(entries, { skills: ['on', 'off'] }).map((e) => e.name)).toEqual(['on'])
    expect(skillsVisible(entries, { skills: [] })).toEqual([])
  })

  it('AC-2.10 a limit keeps a name that no longer exists and shows it missing', () => {
    expect(missingFromLimit(entries, { skills: ['on', 'gone'] })).toEqual(['gone'])
    expect(missingFromLimit(entries, {})).toEqual([])
  })

  it('AC-2.6 an unknown /name is plain text', () => {
    const visible = [skill('write-email')]
    expect(slashSkill('/write-email to Ana about lunch', visible)).toEqual({ name: 'write-email', request: 'to Ana about lunch' })
    expect(slashSkill('/write-email', visible)).toEqual({ name: 'write-email', request: '' })
    expect(slashSkill('please /write-email', visible)).toBeNull()
    expect(slashSkill('/Write-Email x', visible)).toBeNull()
    expect(slashSkill('/other x', visible)).toBeNull()
    expect(slashSkill('/write-emailx', visible)).toBeNull()
  })
})
