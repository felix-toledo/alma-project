import { describe, expect, it, vi } from 'vitest'
import { defaultSettings } from '../src/shared/defaults'

vi.mock('../src/coordinator/providers', () => ({ getProvider: () => ({}) }))
const { previewPrompt } = await import('../src/coordinator/prompt-preview')
const { assembleSections } = await import('../src/coordinator/prompts/layers')
const { promptInputs } = await import('../src/coordinator/agent')
const { isSpanish } = await import('./support/i18n')

describe('the "What Alma is told" viewer (spec 056)', () => {
  it('AC-1.7 the viewer shows what the assembler returns', async () => {
    const settings = defaultSettings('en')
    settings.instructions = { aboutMe: 'A nurse.', howToAnswer: '' }
    const { sections } = await previewPrompt(settings, { agentId: 'general' })
    expect(sections.map((s) => s.kind)).toEqual(expect.arrayContaining(['profile', 'global', 'core']))
    expect(sections.find((s) => s.kind === 'global')?.text).toContain('A nurse.')
    const telegram = (await previewPrompt(settings, { agentId: 'general', channel: 'telegram' })).sections
    expect(telegram.some((s) => s.text.includes('on Telegram'))).toBe(true)
    expect(sections.some((s) => s.text.includes('on Telegram'))).toBe(false)
    // no retrieved memories or vault fragments: they are per message
    expect(sections.some((s) => s.text.includes('<vault>') || s.text.startsWith('What you know about the user'))).toBe(false)
    expect(assembleSections).toBeTypeOf('function')
    expect(promptInputs).toBeTypeOf('function')
  })

  it('AC-1.8 the core stays English in a Spanish app', async () => {
    const es = (await previewPrompt(defaultSettings('es'), { agentId: 'general' })).sections.filter((s) => s.kind === 'core')
    const en = (await previewPrompt(defaultSettings('en'), { agentId: 'general' })).sections.filter((s) => s.kind === 'core')
    const noDate = (t: string): string => t.replace(/Local date and time: .*/, '')
    expect(es.map((s) => noDate(s.text))).toEqual(en.map((s) => noDate(s.text)))
    expect(es.some((s) => isSpanish(s.text))).toBe(false)
  })

  it('AC-3.7 prompt rule: list_routines first', async () => {
    for (const language of ['es', 'en'] as const) {
      const sections = (await previewPrompt(defaultSettings(language), { agentId: 'general' })).sections
      const rule = sections.find((s) => s.text.includes('list_routines'))
      expect(rule?.kind).toBe('core')
      expect(rule?.text).toMatch(/before (creating|you create)/i)
      expect(rule?.text).toContain('confirmed_new')
      expect(isSpanish(rule?.text ?? '')).toBe(false)
    }
  })
})
