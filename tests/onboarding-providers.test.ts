import { describe, expect, it } from 'vitest'
import { CLAUDE_MODELS, defaultSettings } from '../src/shared/defaults'
import { agentsAfterProviderChoice, keyPageProblems, ONBOARDING_PROVIDERS, PROVIDER_KEY_PAGE, providerStepsKey } from '../src/shared/onboarding/providers'

describe('onboarding providers (spec 042)', () => {
  it('AC-2.4 five chat providers, Meta first, no OpenAI', () => {
    expect([...ONBOARDING_PROVIDERS]).toEqual(['meta', 'anthropic', 'xai', 'deepseek', 'vercel'])
    expect(ONBOARDING_PROVIDERS).not.toContain('openai' as never)
  })

  it('AC-6.3 every provider has an https key page and steps', () => {
    expect(keyPageProblems(PROVIDER_KEY_PAGE)).toEqual([])
    expect(keyPageProblems({ ...PROVIDER_KEY_PAGE, xai: 'http://x.ai' })).toEqual(['xai'])
    expect(keyPageProblems({ ...PROVIDER_KEY_PAGE, deepseek: '' })).toEqual(['deepseek'])
    expect(providerStepsKey('xai')).toBe('onboarding.provider.steps.xai')
  })

  it('AC-2.6 agentsAfterProviderChoice', () => {
    const s = defaultSettings('en')
    expect(agentsAfterProviderChoice(s, 'meta', true)).toBeNull()
    expect(agentsAfterProviderChoice(s, 'xai', false)).toBeNull()
    expect(agentsAfterProviderChoice({ ...s, agents: [] }, 'xai', true)).toBeNull()
    const a = agentsAfterProviderChoice(s, 'anthropic', true)!
    expect(a.agents.find((x) => x.id === s.defaultAgentId)).toMatchObject({ provider: 'anthropic', model: CLAUDE_MODELS[0] })
    expect(a.autoReview).toMatchObject({ provider: 'anthropic', model: CLAUDE_MODELS[0] })
    expect(a.agents.filter((x, i) => x !== s.agents[i] && x.id !== s.defaultAgentId)).toEqual([])
    const d = agentsAfterProviderChoice(s, 'deepseek', true)!
    expect(d.agents.find((x) => x.id === s.defaultAgentId)).toMatchObject({ provider: 'deepseek', model: '' })
    expect(d.autoReview.provider).toBe('deepseek')
    expect(d.autoReview.instructions).toBe(s.autoReview.instructions)
    const edited = { ...s, agents: s.agents.map((x) => (x.id === s.defaultAgentId ? { ...x, name: 'Mine', systemPrompt: 'p' } : x)) }
    expect(agentsAfterProviderChoice(edited, 'vercel', true)!.agents.find((x) => x.id === s.defaultAgentId)).toMatchObject({ name: 'Mine', systemPrompt: 'p', provider: 'vercel' })
  })
})
