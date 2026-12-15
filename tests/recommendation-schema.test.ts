import { describe, expect, it } from 'vitest'
import { RECOMMENDATION_KINDS } from '../src/shared/recommendation/model'
import { DRAFT_LIMITS, parsePass, parseRecommendations, RecommendationDraftSchema } from '../src/shared/recommendation/schema'

const draft = { kind: 'mail', title: 'Reply to Ana', reason: 'she asked on Monday', task: 'Draft a reply to Ana about the invoice.', itemKey: 'mail:ana-invoice', sources: ['mail'] }

describe('recommendation draft', () => {
  it('AC-3.1 kinds and bounded fields', () => {
    expect(RECOMMENDATION_KINDS).toEqual(['mail', 'notes', 'conversation', 'routine', 'research', 'other'])
    for (const kind of RECOMMENDATION_KINDS) expect(RecommendationDraftSchema.safeParse({ ...draft, kind }).success).toBe(true)
    expect(RecommendationDraftSchema.safeParse({ ...draft, kind: 'spam' }).success).toBe(false)
    for (const key of ['title', 'reason', 'task', 'itemKey'] as const) {
      expect(RecommendationDraftSchema.safeParse({ ...draft, [key]: 'x'.repeat(DRAFT_LIMITS[key] + 1) }).success).toBe(false)
      expect(RecommendationDraftSchema.safeParse({ ...draft, [key]: 'x'.repeat(DRAFT_LIMITS[key]) }).success).toBe(true)
      expect(RecommendationDraftSchema.safeParse({ ...draft, [key]: '   ' }).success).toBe(false)
    }
    expect(RecommendationDraftSchema.safeParse({ ...draft, sources: ['mail', 'nope'] }).success).toBe(false)
    expect(RecommendationDraftSchema.safeParse({ ...draft, extra: 1 }).success).toBe(false)
  })
})

describe('recommendation output', () => {
  const ok = { kind: 'notes', title: 'T', reason: 'r', task: 'do it', itemKey: 'k', sources: [] }
  const raw = (o: unknown) => JSON.stringify(o)
  it('AC-2.3 strict output schema', () => {
    expect(parseRecommendations(raw({ recommendations: [] }), 'first')).toEqual([])
    expect(parseRecommendations(raw({ recommendations: [ok] }), 'second')).toEqual([ok])
    expect(parseRecommendations('```json\n' + raw({ recommendations: [ok] }) + '\n```', 'first')).toEqual([ok])
    // one invalid draft does not drop the others
    expect(parseRecommendations(raw({ recommendations: [{ ...ok, kind: 'x' }, ok, 'junk'] }), 'first')).toEqual([ok])
    // everything else is an empty pass
    for (const bad of ['not json', '', raw({}), raw({ recommendations: 'x' }), raw({ recommendations: [], extra: 1 }), raw([ok]), raw({ tool_calls: [{ name: 'x' }] }), 'I cannot help with that']) {
      expect(parseRecommendations(bad, 'first')).toBeNull()
    }
    expect(parsePass(raw({ recommendations: [ok], readNotes: ['a.md', 'b.md'] }), 'first')).toEqual({ drafts: [ok], readNotes: ['a.md', 'b.md'] })
    expect(parsePass(raw({ recommendations: [ok] }), 'first')).toEqual({ drafts: [ok], readNotes: [] })
    // readNotes belongs to the first call only
    expect(parsePass(raw({ recommendations: [ok], readNotes: ['a.md'] }), 'second')).toBeNull()
    expect(parsePass(raw({ recommendations: [], readNotes: [1] }), 'first')).toBeNull()
  })
})

describe('the evidence of a draft (spec 057 AC-6.2)', () => {
  const base = { kind: 'mail', title: 't', reason: 'r', task: 'do it', itemKey: 'k', sources: ['mail'] }
  it('AC-6.2 an evidence excerpt is optional, bounded and kept; a draft without one is as valid as before', () => {
    expect(RecommendationDraftSchema.safeParse(base).success).toBe(true)
    expect(RecommendationDraftSchema.safeParse({ ...base, evidence: 'Ana wrote: send it' }).success).toBe(true)
    expect(RecommendationDraftSchema.safeParse({ ...base, evidence: 'x'.repeat(DRAFT_LIMITS.evidence + 1) }).success).toBe(false)
    expect(RecommendationDraftSchema.safeParse({ ...base, evidence: '' }).success).toBe(false)
  })
})
