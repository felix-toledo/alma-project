// Idea simulation in Companies (spec 067): one call invents the personas, then each round every persona posts once,
// then one call writes the summary. Its spend is its own and never reaches the company's month (BR-6).
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { costAt } from '../../shared/company'
import { type EconomyRow, estimateCallUsd, wouldCross } from '../../shared/dream/model'
import type { Language } from '../../shared/i18n/language'
import { translate } from '../../shared/i18n/messages'
import {
  clampSettings,
  cutNotes,
  factsFor,
  ideaIssue,
  interruptOnLoad,
  parsePersonas,
  parseTurn,
  reportNote,
  reportPath,
  SIM_CONTEXT_POSTS,
  SIM_FAIL_STREAK,
  SIM_NOTES,
  SIM_TOKENS,
  type SimModel,
  type SimSettings,
  type Simulation,
  stanceByRound,
  turnOrder
} from '../../shared/simulation'
import type { Company, Usage } from '../../shared/types'
import { personasPrompt, personasSystem, reportPrompt, reportSystem, turnPrompt, turnSystem } from '../prompts/simulation'

const PERSONAS_TOKENS = SIM_TOKENS.personas
const TURN_TOKENS = SIM_TOKENS.turn
const REPORT_TOKENS = SIM_TOKENS.report
/** Characters a post adds to the report's prompt, for its reserve (BR-8). */
const POST_CHARS = 600

export interface SimulationDeps {
  /** Folder of the `<companyId>.simulations.json` files. */
  dir: string
  /** The economy rows whose provider has a key. */
  rows(): readonly EconomyRow[]
  complete(row: EconomyRow, system: string, prompt: string, maxOutputTokens: number): Promise<{ text: string; usage?: Usage }>
  readNote(company: Company, path: string): Promise<string>
  listNotes(company: Company): Promise<string[]>
  writeNote(company: Company, path: string, content: string): Promise<void>
  noteExists(company: Company, path: string): boolean
  language(): Language
  emit(simulation: Simulation): void
  now(): Date
}

export interface StartInput {
  idea: string
  notes: string[]
  settings: Partial<SimSettings>
  model?: SimModel
}

export class SimulationRunner {
  private lists = new Map<string, Simulation[]>()
  private runs = new Map<string, Promise<void>>()
  private stopping = new Set<string>()

  constructor(private readonly deps: SimulationDeps) {
    mkdirSync(deps.dir, { recursive: true })
  }

  private file(companyId: string): string {
    return join(this.deps.dir, `${companyId}.simulations.json`)
  }

  /** Newest first (BR-11); a run cut by closing Alma loads as interrupted (BR-12). */
  list(companyId: string): Simulation[] {
    let list = this.lists.get(companyId)
    if (!list) {
      let raw: Simulation[] = []
      try {
        const file = this.file(companyId)
        raw = existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as Simulation[]) : []
      } catch {
        raw = []
      }
      list = interruptOnLoad(Array.isArray(raw) ? raw : [])
      this.lists.set(companyId, list)
      if (list.some((s, i) => s.status !== raw[i]?.status)) this.save(companyId)
    }
    return list
  }

  private save(companyId: string): void {
    const file = this.file(companyId)
    writeFileSync(`${file}.tmp`, JSON.stringify(this.list(companyId), null, 1), 'utf8')
    renameSync(`${file}.tmp`, file)
  }

  /** One simulation, for a meeting about it (spec 067 US-6). */
  get(companyId: string, id: string): Simulation {
    return this.find(companyId, id)
  }

  private find(companyId: string, id: string): Simulation {
    const sim = this.list(companyId).find((s) => s.id === id)
    if (!sim) throw new Error(translate(this.deps.language(), 'error.simulationUnknown'))
    return sim
  }

  /** The economy rows the person may pick, cheapest first. */
  models(): EconomyRow[] {
    return [...this.deps.rows()].sort((a, b) => a.input - b.input)
  }

  /** Markdown notes of the company's vault, for the background picker. */
  notes(company: Company): Promise<string[]> {
    return this.deps.listNotes(company)
  }

  /** AC-1.2 and AC-3.4 are checked here, before anything runs; the run itself goes on in the background. */
  start(company: Company, input: StartInput): Simulation {
    const language = this.deps.language()
    if (ideaIssue(input.idea)) throw new Error(translate(language, 'error.simulationShort'))
    const models = this.models()
    const row = models.find((r) => r.provider === input.model?.provider && r.model === input.model?.model) ?? models[0]
    if (!row) throw new Error(translate(language, 'error.simulationNoModel'))
    const sim: Simulation = {
      id: `sim-${this.deps.now().getTime().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
      companyId: company.id,
      idea: input.idea.trim(),
      notes: [...new Set(input.notes)].slice(0, SIM_NOTES.max),
      settings: { ...clampSettings(input.settings), model: { provider: row.provider, model: row.model } },
      personas: [],
      posts: [],
      facts: [],
      skipped: [],
      status: 'running',
      round: 0,
      spentUsd: 0,
      startedAt: this.deps.now().getTime()
    }
    this.list(company.id).unshift(sim)
    this.changed(sim)
    const run = this.run(company, sim, row)
      .catch(() => {
        if (sim.status === 'running') sim.status = 'failed'
      })
      .finally(() => {
        sim.endedAt = this.deps.now().getTime()
        this.stopping.delete(sim.id)
        this.runs.delete(sim.id)
        this.changed(sim)
      })
    this.runs.set(sim.id, run)
    return sim
  }

  /** Resolves when the run has ended (tests and shutdown). */
  done(id: string): Promise<void> {
    return this.runs.get(id) ?? Promise.resolve()
  }

  /** AC-2.3: a new fact counts from the round after the one in progress. */
  addFact(companyId: string, id: string, text: string): void {
    const sim = this.find(companyId, id)
    const clean = text.trim()
    if (sim.status !== 'running' || !clean) return
    sim.facts.push({ round: sim.round + 1, text: clean.slice(0, 500) })
    this.changed(sim)
  }

  /** AC-2.4: no new turn starts; the report is written from what there is. */
  stop(companyId: string, id: string): void {
    if (this.find(companyId, id).status === 'running') this.stopping.add(id)
  }

  /** AC-4.4: off the list; the report note stays where it is. */
  delete(companyId: string, id: string): void {
    this.stopping.add(id)
    const list = this.list(companyId)
    const index = list.findIndex((s) => s.id === id)
    if (index >= 0) list.splice(index, 1)
    this.save(companyId)
  }

  private changed(sim: Simulation): void {
    if (this.list(sim.companyId).includes(sim)) this.save(sim.companyId)
    this.deps.emit(sim)
  }

  /** BR-8: a call starts only if it and the report's reserve fit under the cap. */
  private fits(sim: Simulation, row: EconomyRow, chars: number, maxTokens: number, reserve: number): boolean {
    return !wouldCross(sim.spentUsd, estimateCallUsd(row, chars, maxTokens), reserve, sim.settings.capUsd)
  }

  private async call(sim: Simulation, row: EconomyRow, system: string, prompt: string, maxTokens: number): Promise<string> {
    const { text, usage } = await this.deps.complete(row, system, prompt, maxTokens)
    if (usage) sim.spentUsd += costAt(row, usage)
    return text
  }

  private async run(company: Company, sim: Simulation, row: EconomyRow): Promise<void> {
    const language = this.deps.language()
    const notes = cutNotes(
      (await Promise.all(sim.notes.map(async (path) => ({ path, text: await this.deps.readNote(company, path).catch(() => '') })))).filter((n) => n.text)
    )
    const backgroundChars = sim.idea.length + notes.reduce((n, note) => n + note.text.length, 0)
    const reserve = estimateCallUsd(row, backgroundChars + sim.settings.people * sim.settings.rounds * POST_CHARS, REPORT_TOKENS)
    const stopped = () => this.stopping.has(sim.id) || !this.list(sim.companyId).includes(sim)

    // AC-1.1, AC-1.4: the personas, retried once.
    const system = personasSystem(language)
    const prompt = personasPrompt({ company: company.name, idea: sim.idea, notes, count: sim.settings.people })
    for (let attempt = 0; attempt < 2 && sim.personas.length === 0; attempt++) {
      if (stopped()) {
        sim.status = 'stopped'
        return
      }
      if (!this.fits(sim, row, system.length + prompt.length, PERSONAS_TOKENS, reserve)) {
        sim.status = 'capped'
        return
      }
      const parsed = parsePersonas(await this.call(sim, row, system, prompt, PERSONAS_TOKENS).catch(() => ''), sim.settings.people)
      if (parsed) sim.personas = parsed.map((p, i) => ({ ...p, id: `per${i + 1}` }))
    }
    if (sim.personas.length === 0) {
      sim.status = 'failed'
      return
    }
    this.changed(sim)

    // AC-2.1, AC-2.5, AC-3.2, AC-4.2: the rounds.
    let streak = 0
    rounds: for (let round = 1; round <= sim.settings.rounds; round++) {
      sim.round = round
      this.changed(sim)
      for (const personaId of turnOrder(sim, round)) {
        if (stopped()) {
          sim.status = 'stopped'
          break rounds
        }
        const persona = sim.personas.find((p) => p.id === personaId)
        if (!persona) continue
        const feed = sim.posts
          .slice(-SIM_CONTEXT_POSTS)
          .map((p) => `${p.id} · ${sim.personas.find((x) => x.id === p.personaId)?.name ?? ''} · ${p.stance}: ${p.text}`)
          .join('\n')
        const turnSys = turnSystem(persona, language)
        const turn = turnPrompt({ idea: sim.idea, notes, facts: factsFor(sim.facts, round), round, rounds: sim.settings.rounds, feed })
        if (!this.fits(sim, row, turnSys.length + turn.length, TURN_TOKENS, reserve)) {
          sim.status = 'capped'
          break rounds
        }
        const last = [...sim.posts].reverse().find((p) => p.personaId === personaId)?.stance ?? persona.stance
        const ask = async () => {
          const answer = await this.call(sim, row, turnSys, turn, TURN_TOKENS).catch(() => null)
          return answer === null ? null : parseTurn(answer, sim.posts.map((p) => p.id), last)
        }
        // AC-2.6, BR-4: an answer cut off is asked again once; cut off twice, the turn fails rather than show a cut post.
        let parsed = await ask()
        if (parsed?.cut && this.fits(sim, row, turnSys.length + turn.length, TURN_TOKENS, reserve)) parsed = await ask()
        if (parsed?.cut) parsed = null
        if (!parsed) {
          sim.skipped.push({ round, personaId })
          this.changed(sim)
          if (++streak >= SIM_FAIL_STREAK) {
            sim.status = 'failed'
            break rounds
          }
          continue
        }
        streak = 0
        sim.posts.push({ id: `p${sim.posts.length + 1}`, round, personaId, text: parsed.text, stance: parsed.stance, ...(parsed.replyTo ? { replyTo: parsed.replyTo } : {}) })
        this.changed(sim)
      }
    }
    if (sim.status === 'running') sim.status = 'done'

    // AC-4.1, AC-4.3: the report, written whenever there is at least one post.
    if (sim.posts.length === 0) return
    const name = (id: string) => sim.personas.find((p) => p.id === id)?.name ?? id
    const summary = await this.call(
      sim,
      row,
      reportSystem(language),
      reportPrompt({
        idea: sim.idea,
        facts: sim.facts.map((f) => `(round ${f.round}) ${f.text}`),
        stances: stanceByRound(sim).map((r) => `round ${r.round}: ${r.for} / ${r.against} / ${r.undecided}`).join('\n'),
        timeline: sim.posts.map((p) => `[${p.id}, round ${p.round}] ${name(p.personaId)} (${p.stance})${p.replyTo ? ` replying to ${p.replyTo}` : ''}: ${p.text}`).join('\n')
      }),
      REPORT_TOKENS
    ).catch(() => null)
    const path = reportPath(language, this.deps.now(), sim.idea, (folder) => this.deps.noteExists(company, folder))
    try {
      await this.deps.writeNote(company, path, reportNote(sim, summary, language))
      sim.reportPath = path
    } catch {
      // The run stays listed with its timeline; only the note is missing.
    }
  }
}
