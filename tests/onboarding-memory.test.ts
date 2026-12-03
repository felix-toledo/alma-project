import { describe, expect, it } from 'vitest'
import { applyProfile, type ProfileDeps, type ProfileMemory } from '../src/coordinator/onboarding'
import { ToolError } from '../src/coordinator/tools/types'
import type { AuditEvent } from '../src/shared/audit'
import { defaultOnboardingSettings, type OnboardingSettings } from '../src/shared/onboarding/settings'

/** An in-memory Recuerdos.md with the same answers as the KnowledgeBase for the three cases the onboarding meets. */
function fakeMemory(lines: string[] = [], max = 4000): ProfileMemory & { lines: string[]; calls: string[] } {
  const memory = {
    lines,
    calls: [] as string[],
    async remember(text: string) {
      memory.calls.push(`remember ${text}`)
      if (memory.lines.includes(text)) return 'already'
      if (memory.lines.join('').length + text.length > max) throw new ToolError('tool.kb.memoryFull', { max })
      memory.lines.push(text)
      return 'ok'
    },
    async forget(text: string) {
      memory.calls.push(`forget ${text}`)
      const at = memory.lines.indexOf(text)
      if (at < 0) throw new ToolError('tool.kb.noMemoryMatch', { text })
      memory.lines.splice(at, 1)
      return 'ok'
    }
  }
  return memory
}

function setup(over: Partial<OnboardingSettings> = {}, memory: ProfileMemory | null = fakeMemory(), language: 'es' | 'en' = 'es') {
  let onboarding: OnboardingSettings = { ...defaultOnboardingSettings(), profile: { name: 'Ana', purposes: ['work'], purposeText: '' }, ...over }
  const audits: AuditEvent[] = []
  const deps: ProfileDeps = {
    onboarding: () => onboarding,
    language: () => language,
    knowledge: () => memory,
    patch: (written) => {
      onboarding = { ...onboarding, written }
    },
    audit: (event) => audits.push(event)
  }
  return { deps, audits, current: () => onboarding }
}

describe('onboarding profile in memory (spec 042)', () => {
  it('AC-2.8 profile kept without a vault', async () => {
    const t = setup({}, null)
    expect(await applyProfile(t.deps)).toEqual({ written: { name: '', purpose: '' }, failed: [] })
    expect(t.current().profile.name).toBe('Ana')
    expect(t.audits).toEqual([])
  })

  it('AC-2.8 written when a vault first opens', async () => {
    const memory = fakeMemory()
    const t = setup({ profile: { name: 'Ana', purposes: [], purposeText: '' } }, memory)
    await applyProfile(t.deps)
    expect(memory.lines).toEqual(['Se llama Ana.'])
    expect(t.current().written).toEqual({ name: 'Se llama Ana.', purpose: '' })
    // Nothing pending: the next run touches nothing.
    memory.calls.length = 0
    await applyProfile(t.deps)
    expect(memory.calls).toEqual([])
    // Nothing given at all writes nothing.
    const empty = fakeMemory()
    await applyProfile(setup({ profile: { name: '', purposes: [], purposeText: '' } }, empty).deps)
    expect(empty.calls).toEqual([])
  })

  it('AC-2.9 the line is written through the memory, an edited line is tolerated, a full file does not block', async () => {
    const memory = fakeMemory(['otra cosa'])
    const t = setup({}, memory)
    await applyProfile(t.deps)
    expect(memory.lines).toEqual(['otra cosa', 'Se llama Ana.', 'Quiere usar Alma para trabajo y documentos.'])
    // The person changes the answer: the previous line goes, the new one comes.
    const changed = setup({ profile: { name: 'Bea', purposes: ['work'], purposeText: '' }, written: t.current().written }, memory)
    await applyProfile(changed.deps)
    expect(memory.lines).toEqual(['otra cosa', 'Quiere usar Alma para trabajo y documentos.', 'Se llama Bea.'])
    // The person edited the line meanwhile: forget finds nothing, nothing else is touched, the new one is added.
    memory.lines.splice(memory.lines.indexOf('Se llama Bea.'), 1, 'Mi nombre es Bea')
    const again = setup({ profile: { name: 'Cris', purposes: ['work'], purposeText: '' }, written: changed.current().written }, memory)
    await applyProfile(again.deps)
    expect(memory.lines).toEqual(['otra cosa', 'Quiere usar Alma para trabajo y documentos.', 'Mi nombre es Bea', 'Se llama Cris.'])
    // A full file: not written, reported, the rest goes on.
    const full = fakeMemory(['x'.repeat(3990)], 4000)
    const lost = setup({}, full)
    const result = await applyProfile(lost.deps)
    expect(result.failed).toEqual(['name', 'purpose'])
    expect(lost.current().written).toEqual({ name: '', purpose: '' })
  })

  it('AC-5.2 the audit holds counts only', async () => {
    const t = setup({}, fakeMemory())
    await applyProfile(t.deps)
    expect(t.audits).toEqual([{ action: 'onboarding.profile', actor: 'system', outcome: 'ok', detail: { added: 2, forgotten: 0, failed: 0 } }])
    expect(JSON.stringify(t.audits)).not.toContain('Ana')
  })
})
