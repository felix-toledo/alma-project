import { describe, expect, it } from 'vitest'
import { ASK_PLACES, askSuggestions } from '../src/shared/ask-alma'

describe('ask Alma suggestions', () => {
  it('offers house questions in Casa', () => {
    expect(askSuggestions('home', {}).map((s) => s.key)).toEqual(['ask.home.s1', 'ask.home.s2', 'ask.home.s3'])
  })
  it('asks about the company on screen, by name, in Empresas', () => {
    const list = askSuggestions('companies', { company: 'Taller Láser' })
    expect(list).toHaveLength(3)
    for (const s of list) expect(s.params).toEqual({ name: 'Taller Láser' })
  })
  it('falls back to the list of companies when none exists yet', () => {
    expect(askSuggestions('companies', {}).map((s) => s.key)).toEqual(['ask.companies.none'])
  })
  it('asks about the open note in the Vault, and about the vault when no note is open', () => {
    const open = askSuggestions('vault', { note: 'Proyectos/Alma.md' })
    expect(open.map((s) => s.key)).toEqual(['ask.vault.summary', 'ask.vault.related', 'ask.vault.recent'])
    expect(open[0].params).toEqual({ note: 'Alma' })
    expect(askSuggestions('vault', {}).map((s) => s.key)).toEqual(['ask.vault.recent', 'ask.vault.topics'])
  })
  it('every place has at least one suggestion', () => {
    for (const place of ASK_PLACES) expect(askSuggestions(place, {}).length).toBeGreaterThan(0)
  })
})
