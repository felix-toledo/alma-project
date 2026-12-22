// The «Simulaciones» tab (spec 076): past runs on the left, the live feed of the chosen one on the right.
import { FileText, Lightbulb, Play, Plus, Repeat, Square, Trash2, Users, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { formatDateTime } from '../../../shared/i18n/format'
import { callCount, canTakeToMeeting, clampSettings, type IdeaProposal, ideaFromProposal, ideaIssue, type SimModel, SIM_LIMITS, SIM_NOTES, type Simulation, type Stance } from '../../../shared/simulation'
import type { Company, Meeting } from '../../../shared/types'
import { useLanguage, useT } from '../i18n/useT'
import { onEvent, request } from '../lib/coordinator'
import { Icon } from '../umbra/Icon'
import { initials } from './OrgChart'

function useSimulations(companyId: string): { list: Simulation[]; reload(): void } {
  const [list, setList] = useState<Simulation[]>([])
  const reload = useCallback(() => {
    void request<Simulation[]>({ method: 'company.simulation.list', companyId })
      .then(setList)
      .catch(() => setList([]))
  }, [companyId])
  useEffect(() => {
    reload()
    return onEvent((event) => {
      if (event.type !== 'company.simulation' || event.companyId !== companyId) return
      const sim = event.simulation
      setList((prev) => (prev.some((s) => s.id === sim.id) ? prev.map((s) => (s.id === sim.id ? sim : s)) : [sim, ...prev]))
    })
  }, [companyId, reload])
  return { list, reload }
}

export function Simulations({ company, meetings, onOpenReport, onOpenMeetings }: { company: Company; meetings: Meeting[]; onOpenReport(path: string): void; onOpenMeetings(id: string): void }): React.JSX.Element {
  const tr = useT()
  const language = useLanguage()
  const { list, reload } = useSimulations(company.id)
  const [open, setOpen] = useState<string | null>(null)
  const [creating, setCreating] = useState<{ idea: string } | null>(null)
  const sim = list.find((s) => s.id === open) ?? list.find((s) => s.status === 'running') ?? list[0]

  return (
    <div className="meetings simulations">
      <div className="meeting-list">
        <button type="button" className="primary small" onClick={() => setCreating({ idea: '' })}>
          <Icon icon={Plus} size={14} /> {tr('simulation.new')}
        </button>
        {list.length === 0 && <p className="small muted">{tr('simulation.empty')}</p>}
        {list.map((s) => (
          <button key={s.id} className={`meeting-item${sim?.id === s.id ? ' active' : ''}`} onClick={() => setOpen(s.id)}>
            <strong className="ellipsis">{s.idea}</strong>
            <span className="small muted">
              {formatDateTime(language, s.startedAt, 'short')} · {tr(`simulation.status.${s.status}`)}
            </span>
          </button>
        ))}
      </div>
      {sim ? (
        <SimRoom
          sim={sim}
          meeting={[...meetings].reverse().find((m) => m.simulationId === sim.id)}
          onOpenReport={onOpenReport}
          onOpenMeetings={onOpenMeetings}
          onSimulate={(idea) => setCreating({ idea })}
          onDelete={() => {
            if (!confirm(tr('simulation.deleteConfirm'))) return
            void request({ method: 'company.simulation.delete', companyId: company.id, simulationId: sim.id }).then(() => {
              setOpen(null)
              reload()
            })
          }}
        />
      ) : (
        <div className="vault-empty muted">
          <p>{tr('simulation.intro')}</p>
        </div>
      )}
      {creating && <NewSimulation company={company} initialIdea={creating.idea} onClose={() => setCreating(null)} onCreated={(id) => setOpen(id)} />}
    </div>
  )
}

const STANCE_CLASS: Record<Stance, string> = { for: 'for', against: 'against', undecided: 'undecided' }

function SimRoom({
  sim,
  meeting,
  onOpenReport,
  onOpenMeetings,
  onSimulate,
  onDelete
}: {
  sim: Simulation
  meeting?: Meeting
  onOpenReport(path: string): void
  onOpenMeetings(id: string): void
  onSimulate(idea: string): void
  onDelete(): void
}): React.JSX.Element {
  const tr = useT()
  const [fact, setFact] = useState('')
  const [meetingError, setMeetingError] = useState('')
  const [asking, setAsking] = useState(false)
  // US-6: the whole company meets about this run; refused while a meeting about it is still on.
  const meetingOn = !!meeting && meeting.status !== 'done' && meeting.status !== 'cancelled'
  const toMeeting = (): void => {
    setMeetingError('')
    setAsking(true)
    request<string>({ method: 'company.simulation.meeting', companyId: sim.companyId, simulationId: sim.id })
      .catch((e: Error) => setMeetingError(e.message))
      .finally(() => setAsking(false))
  }
  const running = sim.status === 'running'
  const name = (id: string): string => sim.personas.find((p) => p.id === id)?.name ?? '?'
  // The latest stance of each persona, for the chips and the counts.
  const stances = useMemo(() => {
    const now = new Map(sim.personas.map((p) => [p.id, p.stance]))
    for (const post of sim.posts) now.set(post.personaId, post.stance)
    return now
  }, [sim.personas, sim.posts])
  const counts = { for: 0, against: 0, undecided: 0 }
  for (const stance of stances.values()) counts[stance]++
  const addFact = (): void => {
    if (!fact.trim()) return
    void request({ method: 'company.simulation.fact', companyId: sim.companyId, simulationId: sim.id, text: fact.trim() }).then(() => setFact(''))
  }
  // Posts, failed turns and new facts, in the order they happened.
  const rounds = Array.from({ length: Math.max(sim.round, 0) }, (_, i) => i + 1)

  return (
    <div className="meeting-room sim-room">
      <div className="row space">
        <div className="grow min0">
          <h3 className="ellipsis">{sim.idea}</h3>
          <p className="small muted">
            {tr('simulation.roundOf', { round: sim.round, rounds: sim.settings.rounds })} · {tr(`simulation.status.${sim.status}`)} · {sim.settings.model.model} ·{' '}
            {tr('simulation.spent', { amount: sim.spentUsd.toFixed(4) })} / {sim.settings.capUsd.toFixed(2)}
          </p>
        </div>
        <div className="row">
          {running && (
            <button type="button" className="ghost small" onClick={() => void request({ method: 'company.simulation.stop', companyId: sim.companyId, simulationId: sim.id })}>
              <Icon icon={Square} size={14} /> {tr('simulation.stop')}
            </button>
          )}
          {sim.reportPath && (
            <button type="button" className="primary small" onClick={() => onOpenReport(sim.reportPath as string)}>
              <Icon icon={FileText} size={14} /> {tr('simulation.openReport')}
            </button>
          )}
          {canTakeToMeeting(sim) && !meetingOn && (
            <button type="button" className="ghost small" onClick={toMeeting} disabled={asking} aria-busy={asking}>
              <Icon icon={Users} size={14} /> {tr('simulation.toMeeting')}
            </button>
          )}
          {!running && (
            <button type="button" className="icon-button" onClick={onDelete} title={tr('simulation.delete')} aria-label={tr('simulation.delete')}>
              <Icon icon={Trash2} size="sm" />
            </button>
          )}
        </div>
      </div>
      {meetingError && <p className="small error">{meetingError}</p>}
      {meeting && (
        <div className="sim-meeting">
          <p className="sim-meeting-text small">
            {meetingOn ? tr('simulation.meeting.running') : tr('simulation.meeting.done')}{' '}
            <button type="button" className="link small" onClick={() => onOpenMeetings(meeting.id)}>
              {meeting.topic}
            </button>
          </p>
          {meeting.revisedIdea && (
            <>
              <strong className="small">{tr('simulation.revised.title')}</strong>
              <p className="sim-meeting-text">{meeting.revisedIdea}</p>
              <button type="button" className="primary small" onClick={() => onSimulate(meeting.revisedIdea as string)}>
                <Icon icon={Repeat} size={14} /> {tr('simulation.revised.simulate')}
              </button>
            </>
          )}
        </div>
      )}
      {sim.personas.length > 0 && (
        <>
          <div className="meeting-people">
            {sim.personas.map((p) => (
              <span key={p.id} className={`person stance-${STANCE_CLASS[stances.get(p.id) ?? p.stance]}`} title={p.profile}>
                <span className="mini-avatar" aria-hidden>
                  {initials(p.name)}
                </span>
                {p.name}
              </span>
            ))}
          </div>
          <div className="sim-stances small" role="status">
            <span className="stance-for">{tr('simulation.stance.for')}: {counts.for}</span>
            <span className="stance-against">{tr('simulation.stance.against')}: {counts.against}</span>
            <span className="stance-undecided">{tr('simulation.stance.undecided')}: {counts.undecided}</span>
          </div>
        </>
      )}
      <div className="transcript sim-feed">
        {running && sim.personas.length === 0 && <p className="muted small typing">{tr('simulation.preparing')}</p>}
        {rounds.map((round) => (
          <div key={round} className="sim-round">
            <p className="small muted sim-round-title">{tr('simulation.roundOf', { round, rounds: sim.settings.rounds })}</p>
            {sim.facts
              .filter((f) => f.round === round)
              .map((f) => (
                <p key={`${f.round}-${f.text}`} className="sim-fact small">
                  <strong>{tr('simulation.fact.label', { round: f.round })}:</strong> {f.text}
                </p>
              ))}
            {sim.posts
              .filter((p) => p.round === round)
              .map((p) => (
                <div key={p.id} className={`turn sim-post${p.replyTo ? ' reply' : ''}`}>
                  <span className="mini-avatar" aria-hidden>
                    {initials(name(p.personaId))}
                  </span>
                  <div>
                    <strong>{name(p.personaId)}</strong> <span className={`sim-chip stance-${STANCE_CLASS[p.stance]}`}>{tr(`simulation.stance.${p.stance}`)}</span>
                    {p.replyTo && <span className="small muted"> · {tr('simulation.replyTo', { name: name(sim.posts.find((x) => x.id === p.replyTo)?.personaId ?? '') })}</span>}
                    <p>{p.text}</p>
                  </div>
                </div>
              ))}
            {sim.skipped
              .filter((s) => s.round === round)
              .map((s) => (
                <p key={`${s.round}-${s.personaId}`} className="small muted">
                  {tr('simulation.turnFailed', { name: name(s.personaId), round })}
                </p>
              ))}
          </div>
        ))}
        {sim.facts
          .filter((f) => f.round > sim.round)
          .map((f) => (
            <p key={`${f.round}-${f.text}`} className="sim-fact small">
              <strong>{tr('simulation.fact.label', { round: f.round })}:</strong> {f.text}
            </p>
          ))}
      </div>
      {running && (
        <div className="row">
          <input className="grow" value={fact} onChange={(e) => setFact(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addFact()} placeholder={tr('simulation.fact.placeholder')} />
          <button type="button" className="primary" onClick={addFact} disabled={!fact.trim()}>
            {tr('simulation.fact.add')}
          </button>
        </div>
      )}
    </div>
  )
}

function NewSimulation({ company, initialIdea, onClose, onCreated }: { company: Company; initialIdea: string; onClose(): void; onCreated(id: string): void }): React.JSX.Element {
  const tr = useT()
  const [idea, setIdea] = useState(initialIdea)
  const [notes, setNotes] = useState<string[]>([])
  const [chosen, setChosen] = useState<string[]>([])
  const [settings, setSettings] = useState(clampSettings({}))
  const [models, setModels] = useState<SimModel[] | null>(null)
  const [model, setModel] = useState('')
  const [error, setError] = useState('')
  const language = useLanguage()
  const [proposals, setProposals] = useState<IdeaProposal[] | null>(null)
  const [proposing, setProposing] = useState(false)
  const head = company.members.find((m) => m.reportsTo === null) ?? company.members[0]
  // US-5: the head proposes three things to simulate; picking one only fills the idea (BR-16).
  const propose = (): void => {
    setError('')
    setProposing(true)
    request<IdeaProposal[]>({ method: 'company.simulation.propose', companyId: company.id })
      .then(setProposals)
      .catch((e: Error) => setError(e.message))
      .finally(() => setProposing(false))
  }
  useEffect(() => {
    void request<string[]>({ method: 'company.simulation.notes', companyId: company.id })
      .then(setNotes)
      .catch(() => setNotes([]))
    void request<SimModel[]>({ method: 'company.simulation.models' })
      .then((rows) => {
        setModels(rows)
        if (rows[0]) setModel(`${rows[0].provider}:${rows[0].model}`)
      })
      .catch(() => setModels([]))
  }, [company.id])
  const toggle = (path: string, on: boolean): void => setChosen(on ? [...chosen, path].slice(0, SIM_NOTES.max) : chosen.filter((p) => p !== path))
  const number = (key: keyof typeof settings, value: string): void => setSettings({ ...settings, [key]: Number(value) })
  const start = (): void => {
    if (ideaIssue(idea)) {
      setError(tr('simulation.idea.short'))
      return
    }
    const pick = models?.find((m) => `${m.provider}:${m.model}` === model)
    request<Simulation>({ method: 'company.simulation.start', companyId: company.id, idea, notes: chosen, settings: clampSettings(settings), ...(pick ? { model: pick } : {}) })
      .then((sim) => {
        onCreated(sim.id)
        onClose()
      })
      .catch((e: Error) => setError(e.message))
  }
  const safe = clampSettings(settings)
  const noModel = models !== null && models.length === 0
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal small-modal" role="dialog" aria-modal="true" aria-label={tr('simulation.new')}>
        <header className="modal-header">
          <h2>{tr('simulation.new')}</h2>
          <button type="button" className="icon-button" onClick={onClose} title={tr('common.close')} aria-label={tr('common.close')}>
            <Icon icon={X} size="sm" />
          </button>
        </header>
        <div className="modal-pad">
          <label className="field">
            <span>{tr('simulation.idea.label')}</span>
            <textarea autoFocus rows={4} value={idea} onChange={(e) => setIdea(e.target.value)} placeholder={tr('simulation.idea.placeholder')} />
          </label>
          {head && (
            <div className="field">
              <button type="button" className="ghost small" onClick={propose} disabled={proposing} aria-busy={proposing}>
                <Icon icon={Lightbulb} size={14} /> {tr('simulation.propose')}
              </button>
              {proposing && <p className="small muted typing">{tr('simulation.proposing', { name: head.title })}</p>}
              {proposals && !proposing && (
                <>
                  <p className="small muted">{tr('simulation.proposeHint')}</p>
                  <div className="sim-proposals">
                    {proposals.map((p) => {
                      const text = ideaFromProposal(p, language)
                      return (
                        <button type="button" key={p.title} className={`sim-proposal${idea === text ? ' active' : ''}`} aria-pressed={idea === text} onClick={() => setIdea(text)}>
                          <strong>{p.title}</strong>
                          <span className="small">{p.product}</span>
                          <span className="small muted">
                            {p.price} · {p.audience}
                          </span>
                        </button>
                      )
                    })}
                  </div>
                </>
              )}
            </div>
          )}
          <div className="field">
            <span>{tr('simulation.notes.label')}</span>
            {notes.length === 0 ? (
              <p className="small muted">{tr('simulation.notes.none')}</p>
            ) : (
              <div className="sim-notes">
                {notes.map((path) => (
                  <label key={path} className="check small">
                    <input type="checkbox" checked={chosen.includes(path)} disabled={!chosen.includes(path) && chosen.length >= SIM_NOTES.max} onChange={(e) => toggle(path, e.target.checked)} />
                    <span className="ellipsis">{path}</span>
                  </label>
                ))}
              </div>
            )}
          </div>
          <div className="row">
            <label className="field">
              <span>{tr('simulation.people')}</span>
              <input type="number" min={SIM_LIMITS.people.min} max={SIM_LIMITS.people.max} value={settings.people} onChange={(e) => number('people', e.target.value)} />
            </label>
            <label className="field">
              <span>{tr('simulation.rounds')}</span>
              <input type="number" min={SIM_LIMITS.rounds.min} max={SIM_LIMITS.rounds.max} value={settings.rounds} onChange={(e) => number('rounds', e.target.value)} />
            </label>
            <label className="field">
              <span>{tr('simulation.cap')}</span>
              <input type="number" step={0.05} min={SIM_LIMITS.capUsd.min} max={SIM_LIMITS.capUsd.max} value={settings.capUsd} onChange={(e) => number('capUsd', e.target.value)} />
            </label>
          </div>
          <label className="field">
            <span>{tr('simulation.model')}</span>
            <select value={model} onChange={(e) => setModel(e.target.value)} disabled={!models?.length}>
              {(models ?? []).map((m) => (
                <option key={`${m.provider}:${m.model}`} value={`${m.provider}:${m.model}`}>
                  {m.model}
                </option>
              ))}
            </select>
          </label>
          <p className="small muted">{tr('simulation.estimate', { calls: callCount(safe.people, safe.rounds), cap: safe.capUsd.toFixed(2) })}</p>
          <p className="small muted">{tr('simulation.privacy')}</p>
          {noModel && <p className="text-danger small">{tr('simulation.noModel')}</p>}
          {error && <p className="text-danger small">{error}</p>}
          <div className="row end">
            <button type="button" className="ghost" onClick={onClose}>
              {tr('common.cancel')}
            </button>
            <button type="button" className="primary" onClick={start} disabled={noModel || models === null}>
              <Icon icon={Play} size={14} /> {tr('simulation.start')}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
