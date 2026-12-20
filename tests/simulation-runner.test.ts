import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { SimulationRunner, type SimulationDeps } from '../src/coordinator/company/simulation'
import type { EconomyRow } from '../src/shared/dream/model'
import type { Simulation } from '../src/shared/simulation'
import type { Company } from '../src/shared/types'

const ROW: EconomyRow = { provider: 'anthropic', model: 'claude-haiku-5-5', input: 0.1, output: 0.5, cacheRead: 0.01, checked: '2026-12-14' }
const PRICEY: EconomyRow = { provider: 'xai', model: 'grok-4.3', input: 1.25, output: 2.5, cacheRead: 0.2, checked: '2026-12-14' }
const company = { id: 'c1', name: 'Láser SRL', vault: 'C:/v' } as unknown as Company

const personas = (n: number) => JSON.stringify(Array.from({ length: n }, (_, i) => ({ name: `P${i}`, profile: `perfil ${i}`, stance: 'undecided' })))
const post = (text: string, stance = 'for', replyTo = '') => JSON.stringify({ post: text, stance, replyTo })

type Answer = string | Error | ((prompt: string) => string | Promise<string>)

function setup(answers: Answer[], over: Partial<SimulationDeps> = {}, usage = { inputTokens: 1000, outputTokens: 100 }) {
  const calls: { row: EconomyRow; system: string; prompt: string }[] = []
  const notes = new Map<string, string>()
  const emitted: Simulation[] = []
  const queue = [...answers]
  const deps: SimulationDeps = {
    dir: mkdtempSync(join(tmpdir(), 'sim-')),
    rows: () => [ROW, PRICEY],
    complete: async (row, system, prompt) => {
      calls.push({ row, system, prompt })
      const next = queue.shift() ?? post('…')
      if (next instanceof Error) throw next
      const text = typeof next === 'function' ? await next(prompt) : next
      return { text, usage }
    },
    readNote: async (_c, path) => `contenido de ${path} ${'x'.repeat(5000)}`,
    listNotes: async () => ['Plan.md'],
    writeNote: async (_c, path, content) => void notes.set(path, content),
    noteExists: () => false,
    language: () => 'es',
    emit: (sim) => emitted.push(structuredClone(sim)),
    now: () => new Date(2026, 11, 18, 21, 5),
    ...over
  }
  return { runner: new SimulationRunner(deps), deps, calls, notes, emitted }
}

const start = (runner: SimulationRunner, over: Record<string, unknown> = {}) =>
  runner.start(company, { idea: 'Vender llaveros grabados en ferias', notes: [], settings: { people: 3, rounds: 2, capUsd: 0.2 }, ...over })

describe('076 idea simulation runner', () => {
  it('AC-1.1 AC-2.1 AC-2.5 one call makes the personas, then each round every persona posts once in order, then the report', async () => {
    const { runner, calls, emitted } = setup([personas(3), post('a1'), post('b1', 'against', 'p1'), post('c1'), post('a2'), post('b2'), post('c2'), '### Resumen'])
    const sim = start(runner)
    await runner.done(sim.id)
    const final = runner.list('c1')[0]
    expect(final.personas.map((p) => p.name)).toEqual(['P0', 'P1', 'P2'])
    expect(final.posts.map((p) => [p.round, final.personas.find((x) => x.id === p.personaId)?.name, p.text])).toEqual([
      [1, 'P0', 'a1'], [1, 'P1', 'b1'], [1, 'P2', 'c1'], [2, 'P0', 'a2'], [2, 'P1', 'b2'], [2, 'P2', 'c2']
    ])
    expect(final.posts[1]).toMatchObject({ replyTo: 'p1', stance: 'against' })
    expect(final.status).toBe('done')
    expect(calls).toHaveLength(8)
    // Each post is shown as it lands: an emit carries one post more than the one before.
    expect(emitted.some((s) => s.posts.length === 1) && emitted.some((s) => s.posts.length === 2)).toBe(true)
  })

  it('AC-1.2 a short idea or no keyed model refuses to start and makes no call', () => {
    const { runner, calls } = setup([])
    expect(() => start(runner, { idea: 'corto' })).toThrow(/corta/)
    const empty = setup([], { rows: () => [] })
    expect(() => start(empty.runner)).toThrow(/modelo/)
    expect(calls).toHaveLength(0)
    expect(empty.calls).toHaveLength(0)
  })

  it('AC-3.4 the cheapest keyed model is the default; another keyed one can be chosen, an unkeyed one cannot', async () => {
    const first = setup([personas(3)])
    expect(start(first.runner).settings.model).toEqual({ provider: 'anthropic', model: 'claude-haiku-5-5' })
    const chosen = setup([personas(3)])
    expect(start(chosen.runner, { model: { provider: 'xai', model: 'grok-4.3' } }).settings.model.provider).toBe('xai')
    const wrong = setup([personas(3)], { rows: () => [ROW] })
    expect(start(wrong.runner, { model: { provider: 'xai', model: 'grok-4.3' } }).settings.model.provider).toBe('anthropic')
  })

  it('AC-1.3 BR-9 the chosen notes, cut, go to the persona call and to every turn', async () => {
    const { runner, calls } = setup([personas(3), post('a'), post('b'), post('c'), 'r'])
    const sim = start(runner, { notes: ['Plan.md', 'A.md', 'B.md', 'C.md'], settings: { people: 3, rounds: 1, capUsd: 0.2 } })
    await runner.done(sim.id)
    expect(runner.list('c1')[0].notes).toEqual(['Plan.md', 'A.md', 'B.md'])
    for (const call of calls.slice(0, 4)) expect(call.prompt).toContain('contenido de Plan.md')
    expect(calls[0].prompt).not.toContain('x'.repeat(4100))
  })

  it('AC-1.4 a bad persona list is retried once, then the run fails with no rounds and no report', async () => {
    const { runner, calls, notes } = setup(['nada', '[]'])
    const sim = start(runner)
    await runner.done(sim.id)
    expect(runner.list('c1')[0].status).toBe('failed')
    expect(calls).toHaveLength(2)
    expect(notes.size).toBe(0)
  })

  it('AC-2.3 a fact added during a round reaches the turns of the next round, not the current one', async () => {
    let runnerRef: SimulationRunner | undefined
    let simId = ''
    const { runner, calls } = setup([
      personas(3),
      () => {
        runnerRef?.addFact('c1', simId, 'El precio sube 20 %')
        return post('a1')
      },
      post('b1'),
      post('c1'),
      post('a2'),
      post('b2'),
      post('c2'),
      'r'
    ])
    runnerRef = runner
    simId = start(runner).id
    await runner.done(simId)
    expect(runner.list('c1')[0].facts).toEqual([{ round: 2, text: 'El precio sube 20 %' }])
    expect(calls.slice(1, 4).some((c) => c.prompt.includes('El precio sube'))).toBe(false)
    expect(calls.slice(4, 7).every((c) => c.prompt.includes('El precio sube'))).toBe(true)
  })

  it('AC-2.4 Stop ends it: no new turn starts, the posts stay and the report is written', async () => {
    let runnerRef: SimulationRunner | undefined
    let simId = ''
    const { runner, calls, notes } = setup([
      personas(3),
      post('a1'),
      () => {
        runnerRef?.stop('c1', simId)
        return post('b1')
      },
      'resumen'
    ])
    runnerRef = runner
    simId = start(runner).id
    await runner.done(simId)
    const final = runner.list('c1')[0]
    expect(final.status).toBe('stopped')
    expect(final.posts.map((p) => p.text)).toEqual(['a1', 'b1'])
    expect(calls).toHaveLength(4)
    expect(notes.size).toBe(1)
  })

  it('AC-3.2 BR-8 when the next turn plus the report reserve would pass the cap, no turn starts, it ends as capped and the report is written', async () => {
    // Each call really costs 100,000 × 0.1 + 10,000 × 0.5 per million = USD 0.015; the estimates are far smaller,
    // so turns start while spent + estimate + reserve fits under USD 0.05: after the personas and three turns it no longer does.
    const { runner, notes, calls } = setup([personas(3), post('a1'), post('b1'), post('c1'), post('a2'), post('b2'), post('c2'), 'resumen'], {}, { inputTokens: 100_000, outputTokens: 10_000 })
    const sim = start(runner, { settings: { people: 3, rounds: 2, capUsd: 0.05 } })
    await runner.done(sim.id)
    const final = runner.list('c1')[0]
    expect(final.status).toBe('capped')
    expect(final.posts.map((p) => p.text)).toEqual(['a1', 'b1', 'c1'])
    expect(calls).toHaveLength(5)
    expect(notes.size).toBe(1)
  })

  it('AC-3.3 BR-6 each call is priced on the chosen row and added to the simulation only', async () => {
    const { runner } = setup([personas(3), post('a'), post('b'), post('c'), 'r'])
    const sim = start(runner, { settings: { people: 3, rounds: 1, capUsd: 0.2 } })
    await runner.done(sim.id)
    // 5 calls × USD 0.00015.
    expect(runner.list('c1')[0].spentUsd).toBeCloseTo(0.00075, 8)
  })

  it('AC-4.1 the report note goes to Simulaciones/ in the company vault and is linked from the run', async () => {
    const { runner, notes } = setup([personas(3), post('a'), post('b'), post('c'), '### Argumentos'])
    const sim = start(runner, { settings: { people: 3, rounds: 1, capUsd: 0.2 } })
    await runner.done(sim.id)
    const final = runner.list('c1')[0]
    expect(final.reportPath).toBe('Simulaciones/2026-12-18 2105 Vender llaveros grabados en ferias.md')
    expect(notes.get(final.reportPath as string)).toContain('### Argumentos')
  })

  it('AC-4.2 a failed turn is skipped and noted; three in a row stop the run, and the report is still written', async () => {
    const boom = new Error('500')
    const { runner, notes } = setup([personas(3), post('a1'), boom, post('c1'), boom, boom, boom, 'r'])
    const sim = start(runner, { settings: { people: 3, rounds: 3, capUsd: 0.2 } })
    await runner.done(sim.id)
    const final = runner.list('c1')[0]
    expect(final.skipped.map((s) => s.round)).toEqual([1, 2, 2, 2])
    expect(final.status).toBe('failed')
    expect(final.posts.map((p) => p.text)).toEqual(['a1', 'c1'])
    expect(notes.size).toBe(1)
  })

  it('AC-4.3 when the report call fails the note is still written, without a summary', async () => {
    const { runner, notes } = setup([personas(3), post('a'), post('b'), post('c'), new Error('down')])
    const sim = start(runner, { settings: { people: 3, rounds: 1, capUsd: 0.2 } })
    await runner.done(sim.id)
    const note = [...notes.values()][0]
    expect(note).toContain('No se pudo hacer el resumen')
    expect(note).toContain('a')
  })

  it('AC-4.4 BR-11 deleting a run removes it from the list and never touches its note', async () => {
    const { runner, notes } = setup([personas(3), post('a'), post('b'), post('c'), 'r'])
    const sim = start(runner, { settings: { people: 3, rounds: 1, capUsd: 0.2 } })
    await runner.done(sim.id)
    runner.delete('c1', sim.id)
    expect(runner.list('c1')).toEqual([])
    expect(notes.size).toBe(1)
  })

  it('AC-4.5 BR-12 a run saved as running loads as interrupted, and no call is made', async () => {
    const first = setup([personas(3), () => new Promise<string>(() => {})])
    start(first.runner)
    await new Promise((r) => setTimeout(r, 20))
    const again = setup([], { dir: first.deps.dir })
    const loaded = again.runner.list('c1')
    expect(loaded[0].status).toBe('interrupted')
    expect(loaded[0].reportPath).toBeUndefined()
    expect(again.calls).toHaveLength(0)
  })

  it('BR-11 runs are listed newest first and survive a restart', async () => {
    const { runner, deps } = setup([personas(3), post('a'), post('b'), post('c'), 'r', personas(3), post('a'), post('b'), post('c'), 'r'])
    const one = start(runner, { settings: { people: 3, rounds: 1, capUsd: 0.2 } })
    await runner.done(one.id)
    const two = start(runner, { idea: 'Otra idea de prueba', settings: { people: 3, rounds: 1, capUsd: 0.2 } })
    await runner.done(two.id)
    const again = setup([], { dir: deps.dir })
    expect(again.runner.list('c1').map((s) => s.id)).toEqual([two.id, one.id])
  })

  it('AC-2.6 a turn answer cut off mid-way is asked again once and the whole post is kept', async () => {
    const { runner, calls } = setup([personas(3), post('a'), '{"post": "Me interesa pero no s', post('Me interesa, pero no sé cuánto tarda.'), post('c'), 'r'])
    const sim = start(runner, { settings: { people: 3, rounds: 1, capUsd: 0.2 } })
    await runner.done(sim.id)
    const final = runner.list('c1')[0]
    expect(final.skipped).toEqual([])
    expect(final.posts.map((p) => p.text)).toEqual(['a', 'Me interesa, pero no sé cuánto tarda.', 'c'])
    expect(calls).toHaveLength(6)
  })

  it('AC-2.6 BR-4 cut off twice is a failed turn: nothing cut is ever shown', async () => {
    const { runner } = setup([personas(3), post('a'), '{"post": "Me interesa pero no s', '{"post": "Me interesa pero', post('c'), 'r'])
    const sim = start(runner, { settings: { people: 3, rounds: 1, capUsd: 0.2 } })
    await runner.done(sim.id)
    const final = runner.list('c1')[0]
    expect(final.skipped).toEqual([{ round: 1, personaId: 'per2' }])
    expect(final.posts.map((p) => p.text)).toEqual(['a', 'c'])
  })
})
