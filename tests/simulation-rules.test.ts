import { describe, expect, it } from 'vitest'
import {
  callCount,
  clampSettings,
  cutNotes,
  factsFor,
  ideaIssue,
  interruptOnLoad,
  parsePersonas,
  parseTurn,
  reportNote,
  SIM_LIMITS,
  SIM_TOKENS,
  cutWords,
  type Simulation,
  stanceByRound,
  turnOrder
} from '../src/shared/simulation'

const sim = (over: Partial<Simulation> = {}): Simulation => ({
  id: 's1',
  companyId: 'c1',
  idea: 'Vender llaveros grabados con láser en ferias',
  notes: [],
  settings: { people: 2, rounds: 2, capUsd: 0.2, model: { provider: 'anthropic', model: 'claude-haiku-5-5' } },
  personas: [
    { id: 'a', name: 'Ana', profile: 'Clienta joven', stance: 'undecided' },
    { id: 'b', name: 'Beto', profile: 'Competidor', stance: 'against' }
  ],
  posts: [],
  facts: [],
  skipped: [],
  status: 'done',
  round: 2,
  spentUsd: 0.0123,
  startedAt: new Date(2026, 11, 18, 20, 0).getTime(),
  ...over
})

describe('067 idea simulation rules', () => {
  it('BR-3 AC-3.1 defaults are 5 people, 3 rounds and USD 0.20, and values are kept inside their limits', () => {
    expect(clampSettings({})).toEqual({ people: 5, rounds: 3, capUsd: 0.2 })
    expect(clampSettings({ people: 1, rounds: 0, capUsd: 0 })).toEqual({ people: 3, rounds: 1, capUsd: 0.05 })
    expect(clampSettings({ people: 99, rounds: 99, capUsd: 99 })).toEqual({ people: 15, rounds: 10, capUsd: 2 })
    expect(clampSettings({ people: 7.6, rounds: Number.NaN, capUsd: Number.POSITIVE_INFINITY })).toEqual({ people: 8, rounds: 3, capUsd: 0.2 })
    expect(SIM_LIMITS.people).toEqual({ min: 3, max: 15, default: 5 })
  })

  it('AC-3.1 the estimate is one call for the personas, one per turn and one for the report', () => {
    expect(callCount(5, 3)).toBe(17)
    expect(callCount(3, 1)).toBe(5)
  })

  it('AC-1.2 an idea shorter than 10 characters is refused, spaces do not count', () => {
    expect(ideaIssue('   corto   ')).toBe('short')
    expect(ideaIssue('')).toBe('short')
    expect(ideaIssue('Una idea de prueba')).toBeNull()
  })

  it('BR-9 AC-1.3 at most 3 notes, each cut at 4,000 characters', () => {
    const notes = [1, 2, 3, 4].map((n) => ({ path: `n${n}.md`, text: 'x'.repeat(5000) }))
    const cut = cutNotes(notes)
    expect(cut.map((n) => n.path)).toEqual(['n1.md', 'n2.md', 'n3.md'])
    expect(cut.every((n) => n.text.length === 4000)).toBe(true)
  })

  it('AC-1.1 personas are read from a JSON list, even inside a code fence, with exactly the count asked', () => {
    const text = 'Acá van:\n```json\n[{"name":"Ana","profile":"Clienta","stance":"for"},{"name":"Beto","profile":"Rival","stance":"nope"},{"name":"Cami","profile":"Experta","stance":"against"}]\n```'
    expect(parsePersonas(text, 3)).toEqual([
      { name: 'Ana', profile: 'Clienta', stance: 'for' },
      { name: 'Beto', profile: 'Rival', stance: 'undecided' },
      { name: 'Cami', profile: 'Experta', stance: 'against' }
    ])
  })

  it('AC-1.4 a list of another size, broken JSON or personas without a name are refused', () => {
    expect(parsePersonas('[{"name":"Ana","profile":"x","stance":"for"}]', 2)).toBeNull()
    expect(parsePersonas('no es json', 2)).toBeNull()
    expect(parsePersonas('[{"name":"","profile":"x"},{"name":"B","profile":"y"}]', 2)).toBeNull()
    expect(parsePersonas('{"name":"Ana"}', 1)).toBeNull()
  })

  it('AC-2.1 a turn is a post with its stance and the post it answers', () => {
    expect(parseTurn('{"post":"Me encanta","stance":"for","replyTo":"p1"}', ['p1'])).toEqual({ text: 'Me encanta', stance: 'for', replyTo: 'p1' })
  })

  it('AC-2.2 a reply to a post that does not exist becomes a new post', () => {
    expect(parseTurn('{"post":"Hola","stance":"against","replyTo":"p9"}', ['p1'])).toEqual({ text: 'Hola', stance: 'against' })
  })

  it('BR-4 a post is cut at 80 words, an empty or broken answer is not a turn', () => {
    const long = Array.from({ length: 100 }, (_, i) => `w${i}`).join(' ')
    expect(parseTurn(JSON.stringify({ post: long, stance: 'for' }), [])?.text.split(' ')).toHaveLength(80)
    expect(parseTurn('{"post":"  ","stance":"for"}', [])).toBeNull()
    expect(parseTurn('sin json', [])).toBeNull()
    expect(parseTurn('{"post":"Ok","stance":"maybe"}', [])).toEqual({ text: 'Ok', stance: 'undecided' })
  })

  it('AC-2.5 every round each persona speaks once, in the same order', () => {
    const s = sim()
    expect(turnOrder(s, 1)).toEqual(['a', 'b'])
    expect(turnOrder(s, 2)).toEqual(['a', 'b'])
  })

  it('AC-2.3 a fact counts from the round it was given for, not before', () => {
    const facts = [
      { round: 2, text: 'El precio sube 20 %' },
      { round: 3, text: 'Abre un competidor' }
    ]
    expect(factsFor(facts, 1)).toEqual([])
    expect(factsFor(facts, 2)).toEqual(['El precio sube 20 %'])
    expect(factsFor(facts, 3)).toEqual(['El precio sube 20 %', 'Abre un competidor'])
  })

  it('BR-10 stances are counted round by round, starting from the personas', () => {
    const s = sim({ posts: [{ id: 'p1', round: 1, personaId: 'a', text: 'Sí', stance: 'for' }, { id: 'p2', round: 2, personaId: 'b', text: 'Bueno', stance: 'for' }] })
    expect(stanceByRound(s)).toEqual([
      { round: 0, for: 0, against: 1, undecided: 1 },
      { round: 1, for: 1, against: 1, undecided: 0 },
      { round: 2, for: 2, against: 0, undecided: 0 }
    ])
  })

  it('BR-10 the report holds the idea, settings, personas, stances, facts, spend, the summary and says it is a simulation', () => {
    const s = sim({ facts: [{ round: 2, text: 'El precio sube 20 %' }], notes: ['Plan.md'], posts: [{ id: 'p1', round: 1, personaId: 'a', text: 'Sí', stance: 'for' }] })
    const note = reportNote(s, '## Argumentos\n- barato', 'es')
    for (const part of ['Vender llaveros', '[[Plan]]', 'Ana', 'Beto', 'El precio sube 20 %', '0.0123', 'claude-haiku-5-5', '## Argumentos', 'simulación']) expect(note).toContain(part)
  })

  it('AC-4.3 without a summary the report still has the timeline and says the summary could not be made', () => {
    const s = sim({ posts: [{ id: 'p1', round: 1, personaId: 'a', text: 'Me gusta la idea', stance: 'for' }] })
    const note = reportNote(s, null, 'en')
    expect(note).toContain('Me gusta la idea')
    expect(note).toMatch(/could not/i)
  })

  it('BR-12 AC-4.5 a simulation that was running when Alma closed loads as interrupted', () => {
    const loaded = interruptOnLoad([sim({ status: 'running' }), sim({ id: 's2', status: 'done' })])
    expect(loaded.map((s) => s.status)).toEqual(['interrupted', 'done'])
  })

  it('AC-2.6 a turn cut off by the output limit still yields its post, cut at a word, and keeps the last stance', () => {
    expect(parseTurn('{"post": "Me gusta la idea pero el precio me parece alt', [], 'against')).toEqual({ text: 'Me gusta la idea pero el precio me parece…', stance: 'against' })
  })

  it('AC-2.6 unescaped quotes inside the post do not lose the turn', () => {
    expect(parseTurn('{"post": "Para el "Día del Maestro" lo compraría", "stance": "for", "replyTo": "p1"}', ['p1'])).toEqual({ text: 'Para el "Día del Maestro" lo compraría', stance: 'for', replyTo: 'p1' })
  })

  it('AC-2.6 an answer with no post at all is still a failed turn', () => {
    expect(parseTurn('{"stance": "for"}', [])).toBeNull()
    expect(parseTurn('Lo siento, no puedo.', [])).toBeNull()
  })

  it('BR-14 every call leaves room for the model thinking before it writes', () => {
    expect(SIM_TOKENS.turn).toBeGreaterThanOrEqual(1500)
    expect(SIM_TOKENS.personas).toBeGreaterThanOrEqual(4000)
    expect(SIM_TOKENS.report).toBeGreaterThanOrEqual(4000)
  })

  it('AC-4.6 long texts are cut at a word with an ellipsis', () => {
    expect(cutWords('uno dos tres cuatro', 12)).toBe('uno dos…')
    expect(cutWords('corto', 12)).toBe('corto')
    expect(cutWords('palabralarguisima', 5)).toBe('palab…')
    const long = Array.from({ length: 120 }, (_, i) => `p${i}`).join(' ')
    const [persona] = parsePersonas(JSON.stringify([{ name: 'Ana', profile: long, stance: 'for' }]), 1) ?? []
    expect(persona.profile.endsWith('…')).toBe(true)
    expect(persona.profile.slice(0, -1).split(' ').every((w) => /^p\d+$/.test(w))).toBe(true)
  })

  it('AC-4.6 the report title is cut at a word and the stances read as one line per round', () => {
    const note = reportNote(sim({ idea: 'Vender mates de algarrobo grabados con láser con el nombre o un dibujo a elección para regalar' }), null, 'es')
    const title = note.split('\n')[0]
    expect(title.endsWith('…')).toBe(true)
    expect(title).not.toMatch(/elecció…|elecci…/)
    expect(note).not.toContain('|---|')
    expect(note).toContain('Ronda 0: 0 a favor · 1 en contra · 1 indecisos')
  })
})
