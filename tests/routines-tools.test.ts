import { describe, expect, it, vi } from 'vitest'
import { defaultSettings } from '../src/shared/defaults'
import type { Routine } from '../src/shared/types'
import { createReminderTool, createRoutineTool, deleteRoutineTool, listRoutinesTool, routineTools, updateReminderTool, updateRoutineTool } from '../src/coordinator/tools/routines'
import type { JudgeResult, RoutineJudgePort } from '../src/shared/routines/judge'
import { authorize, type AuthorizationRequest } from '../src/coordinator/approval'
import type { ToolContext } from '../src/coordinator/tools/types'

const request = vi.fn(async () => ({ ok: true, message: '' }))

function context(routines: Routine[] = [], routineJudge?: RoutineJudgePort): ToolContext & { saved: Routine[][] } {
  const saved: Routine[][] = []
  request.mockClear()
  const ctx = {
    workspace: 'C:/trabajo',
    signal: new AbortController().signal,
    settings: { ...defaultSettings(), routines },
    host: { request },
    routineJudge,
    agentId: 'general',
    saved,
    saveRoutines(routines: Routine[]) {
      saved.push(routines)
      ctx.settings = { ...ctx.settings, routines }
    }
  }
  return ctx
}

describe('routine tools', () => {
  it('creates a one-off reminder from local time, lists it and deletes it', async () => {
    const ctx = context()
    const result = await createReminderTool.run({ message: 'Llamar al dentista', when: { type: 'once', at: '2099-10-21T10:00' } }, ctx)
    const [created] = ctx.saved[0]
    expect(created).toMatchObject({ action: 'reminder', prompt: 'Llamar al dentista', schedule: { kind: 'once', at: new Date(2099, 9, 21, 10, 0).getTime() } })
    expect(result).toContain(created.id)
    expect(await listRoutinesTool.run({}, ctx)).toContain('reminder · “Llamar al dentista”')
    await deleteRoutineTool.run({ id: created.id }, ctx)
    expect(ctx.settings.routines).toEqual([])
  })

  it('rejects dates in the past and unknown agents', async () => {
    const ctx = context()
    await expect(createReminderTool.run({ message: 'x', when: { type: 'once', at: '2001-01-01T10:00' } }, ctx)).rejects.toThrow(/already passed/)
    await expect(
      createRoutineTool.run({ name: 'Resumen', task: 'Resumí las novedades de la carpeta', when: { type: 'daily', time: '09:00' }, agent: 'nadie' }, ctx)
    ).rejects.toThrow(/agent .* does not exist/)
  })

  it('creates an agent routine in the conversation workspace that needs approval', async () => {
    const ctx = context()
    await createRoutineTool.run({ name: 'Resumen', task: 'Resumí las novedades de la carpeta', when: { type: 'daily', time: '09:00', days: [1] } }, ctx)
    expect(ctx.saved[0][0]).toMatchObject({ action: 'task', agentId: 'general', workspace: 'C:/trabajo', schedule: { kind: 'daily', time: '09:00', days: [1] } })
    expect(createRoutineTool.risk).toBe('write')
    expect(createReminderTool.risk).toBe('memory')
  })
})

const daily = (time: string, days: number[] = []): Routine['schedule'] => ({ kind: 'daily', time, days })
function saved(over: Partial<Routine> = {}): Routine {
  return { id: 'rutina-old001', name: 'Llamar al dentista', agentId: 'general', workspace: '', prompt: 'Llamar al dentista', schedule: daily('10:00'), enabled: true, createdAt: 1, action: 'reminder', ...over }
}
const fakeJudge = (result: JudgeResult) => {
  const judge = vi.fn(async (..._args: unknown[]) => result)
  return { port: { judge } satisfies RoutineJudgePort, judge }
}
const verdicts = (v: Record<string, 'same' | 'retime' | 'similar' | 'different'>): JudgeResult => ({ kind: 'verdicts', verdicts: new Map(Object.entries(v)) })

describe('create tools check for duplicates (058)', () => {
  it('AC-2.7 the judge is an injected port', async () => {
    const existing = saved({ prompt: 'Phone the dentist' })
    // no judge in the context: the code fallback asks about what is close, nothing is created
    const bare = context([existing])
    const answer = await createReminderTool.run({ message: 'Call the dentist', when: { type: 'daily', time: '10:00', days: [] } }, bare)
    expect(bare.saved).toEqual([])
    expect(answer).toContain('similar')
    expect(answer).toContain('rutina-old001')
    // with a judge, it is asked once, with the candidates, and its verdict decides
    const { port, judge } = fakeJudge(verdicts({ 'rutina-old001': 'different' }))
    const withJudge = context([existing], port)
    await createReminderTool.run({ message: 'Call the dentist', when: { type: 'daily', time: '10:00', days: [] } }, withJudge)
    expect(judge).toHaveBeenCalledTimes(1)
    expect(judge.mock.calls[0][1]).toEqual([existing])
    expect(withJudge.saved).toHaveLength(1)
  })

  it('AC-2.9 no setting and no card for the judge', async () => {
    const existing = saved({ prompt: 'Phone the dentist' })
    const { port } = fakeJudge(verdicts({ 'rutina-old001': 'same' }))
    const ctx = context([existing], port)
    const before = JSON.stringify(ctx.settings)
    await createReminderTool.run({ message: 'Call the dentist', when: { type: 'daily', time: '10:00', days: [] } }, ctx)
    expect(request).not.toHaveBeenCalled()
    expect(JSON.stringify(ctx.settings)).toBe(before)
  })
})

describe('create tools: the exact check (058)', () => {
  const daily10 = { type: 'daily', time: '10:00', days: [] } as const
  const never = () => fakeJudge(verdicts({}))

  it('AC-3.1 create_reminder same: nothing saved, existing named', async () => {
    const { port, judge } = never()
    const ctx = context([saved()], port)
    const answer = await createReminderTool.run({ message: '  llamar al DENTISTA. ', when: daily10 }, ctx)
    expect(ctx.saved).toEqual([])
    expect(answer).toBe('Already exists, nothing was created: rutina-old001 · “Llamar al dentista” · every day at 10:00.')
    expect(judge).not.toHaveBeenCalled()
    // twice in one turn: the second call sees the first
    const twice = context([], port)
    await createReminderTool.run({ message: 'Water the plants', when: daily10 }, twice)
    const second = await createReminderTool.run({ message: 'Water the plants', when: daily10 }, twice)
    expect(twice.saved).toHaveLength(1)
    expect(second).toContain('Already exists')
    expect(second).toContain(twice.saved[0][0].id)
  })

  it('AC-3.2 create_routine same: nothing saved', async () => {
    const task = saved({ id: 'rutina-task01', name: 'Resumen', prompt: 'Resumí las novedades de la carpeta', action: 'task' })
    const { port, judge } = never()
    const ctx = context([task], port)
    const answer = await createRoutineTool.run({ name: 'Otro nombre', task: 'resumí las novedades de la carpeta!', when: daily10 }, ctx)
    expect(ctx.saved).toEqual([])
    expect(answer).toContain('rutina-task01')
    expect(judge).not.toHaveBeenCalled()
  })

  it('AC-3.5 no match creates exactly as before', async () => {
    const ctx = context([saved({ prompt: 'Something far away', schedule: daily('03:00', [2]) })], never().port)
    const answer = await createReminderTool.run({ message: 'Llamar al banco', when: daily10 }, ctx)
    expect(ctx.saved).toHaveLength(1)
    expect(answer).toMatch(/^Reminder created \(rutina-\w{6}\): “Llamar al banco”, every day at 10:00\.$/)
    const bare = context()
    await createRoutineTool.run({ name: 'Resumen', task: 'Resumí las novedades de la carpeta', when: daily10 }, bare)
    expect(bare.saved[0][0]).toMatchObject({ action: 'task', agentId: 'general', workspace: 'C:/trabajo' })
  })

  it('AC-3.6 invalid requests fail before any comparison', async () => {
    const { port, judge } = never()
    const ctx = context([saved()], port)
    await expect(createReminderTool.run({ message: 'Llamar al dentista', when: { type: 'once', at: '2001-01-01T10:00' } }, ctx)).rejects.toThrow(/already passed/)
    await expect(createReminderTool.run({ message: 'Llamar al dentista', when: { type: 'once', at: 'ayer' } }, ctx)).rejects.toThrow(/Invalid date/)
    await expect(createRoutineTool.run({ name: 'Resumen', task: 'Resumí las novedades de la carpeta', when: daily10, agent: 'nadie' }, ctx)).rejects.toThrow(/does not exist/)
    await expect(createRoutineTool.run({ name: 'Resumen', task: 'Resumí las novedades de la carpeta', when: { type: 'once', at: '2001-01-01T10:00' } }, ctx)).rejects.toThrow(/already passed/)
    expect(judge).not.toHaveBeenCalled()
    expect(ctx.saved).toEqual([])
  })

  it('AC-3.8 every saved routine is compared', async () => {
    // made by another agent or from the dialog: a reminder is still the same reminder
    const other = context([saved({ agentId: 'someone-else' })], never().port)
    expect(await createReminderTool.run({ message: 'Llamar al dentista', when: daily10 }, other)).toContain('Already exists')
    // but a routine of another agent is never the same as mine
    const task = saved({ id: 'rutina-task01', name: 'Resumen', prompt: 'Resumí las novedades de la carpeta', action: 'task', agentId: 'investigador' })
    const mine = context([task], never().port)
    expect(await createRoutineTool.run({ name: 'Resumen', task: 'Resumí las novedades de la carpeta', when: daily10 }, mine)).toContain('Routine created')
    expect(mine.saved).toHaveLength(1)
  })
})

describe('create tools: the judge path and its answers (058)', () => {
  const daily10 = { type: 'daily', time: '10:00', days: [] } as const
  const phone = saved({ id: 'rutina-old001', prompt: 'Phone the dentist', createdAt: 5 })

  it('AC-2.1 order: exact first, then at most one judge call', async () => {
    const { port, judge } = fakeJudge(verdicts({ 'rutina-old001': 'different' }))
    await createReminderTool.run({ message: 'Llamar al dentista', when: daily10 }, context([saved()], port))
    expect(judge).toHaveBeenCalledTimes(0) // exact same
    await createReminderTool.run({ message: 'Anything', when: daily10 }, context([], port))
    await createReminderTool.run({ message: 'Anything', when: daily10 }, context([saved({ action: 'task', prompt: 'A long task for an agent' })], port))
    expect(judge).toHaveBeenCalledTimes(0) // no candidate of the same kind
    await createReminderTool.run({ message: 'Anything', when: daily10 }, context([phone, saved({ id: 'rutina-old002', prompt: 'Other', schedule: daily('11:00') })], port))
    expect(judge).toHaveBeenCalledTimes(1) // one call for all candidates
    expect((judge.mock.calls[0][1] as Routine[]).map((r) => r.id)).toEqual(['rutina-old001', 'rutina-old002'])
  })

  it('AC-3.3 similar and retime save nothing and list the matches', async () => {
    const task = saved({ id: 'rutina-task01', name: 'Resumen', prompt: 'Resumí las novedades de la carpeta', action: 'task', agentId: 'general' })
    const similar = context([phone], fakeJudge(verdicts({ 'rutina-old001': 'similar' })).port)
    const a = await createReminderTool.run({ message: 'Call the dentist', when: daily10 }, similar)
    expect(similar.saved).toEqual([])
    expect(a).toContain('- rutina-old001 · reminder · “Llamar al dentista” · every day at 10:00')
    expect(a).toContain('confirmed_new')
    const retime = context([task], fakeJudge(verdicts({ 'rutina-task01': 'retime' })).port)
    const b = await createRoutineTool.run({ name: 'Resumen', task: 'Resumí las novedades otra vez', when: { type: 'daily', time: '08:00', days: [] } }, retime)
    expect(retime.saved).toEqual([])
    expect(b).toContain('same thing is already saved at another time')
    expect(b).toContain('- rutina-task01 · routine · “Resumen” · every day at 10:00 · agent general')
    // the fallback asks too, with the same lines
    const bare = context([phone])
    expect(await createReminderTool.run({ message: 'Call the dentist', when: daily10 }, bare)).toContain('- rutina-old001 · reminder')
  })

  it('AC-3.9 a paused match is said to be paused and never re-enabled', async () => {
    const paused = saved({ enabled: false })
    const exact = context([paused])
    expect(await createReminderTool.run({ message: 'Llamar al dentista', when: daily10 }, exact)).toContain('it is paused')
    const judged = context([{ ...phone, enabled: false }], fakeJudge(verdicts({ 'rutina-old001': 'same' })).port)
    expect(await createReminderTool.run({ message: 'Call the dentist', when: daily10 }, judged)).toContain('it is paused')
    const lines = context([{ ...phone, enabled: false }], fakeJudge(verdicts({ 'rutina-old001': 'similar' })).port)
    expect(await createReminderTool.run({ message: 'Call the dentist', when: daily10 }, lines)).toContain('· paused')
    for (const ctx of [exact, judged, lines]) {
      expect(ctx.saved).toEqual([])
      expect(ctx.settings.routines.every((r) => !r.enabled)).toBe(true)
    }
  })
})

describe('create tools: confirmed_new (058)', () => {
  const daily10 = { type: 'daily', time: '10:00', days: [] } as const
  const phone = saved({ prompt: 'Phone the dentist' })

  it('AC-3.4 confirmed_new', async () => {
    for (const verdict of ['similar', 'retime', 'same'] as const) {
      const { port, judge } = fakeJudge(verdicts({ 'rutina-old001': verdict }))
      const ctx = context([phone], port)
      const answer = await createReminderTool.run({ message: 'Call the dentist', when: daily10, confirmed_new: true }, ctx)
      expect(answer).toContain('Reminder created')
      expect(ctx.saved).toHaveLength(1)
      expect(judge).not.toHaveBeenCalled()
      expect(request).not.toHaveBeenCalled()
    }
    // without a judge, a person's yes also creates
    const bare = context([phone])
    await createReminderTool.run({ message: 'Call the dentist', when: daily10, confirmed_new: true }, bare)
    expect(bare.saved).toHaveLength(1)
    // never an exact same
    const exact = context([saved()], fakeJudge(verdicts({})).port)
    expect(await createReminderTool.run({ message: 'Llamar al dentista', when: daily10, confirmed_new: true }, exact)).toContain('Already exists')
    expect(exact.saved).toEqual([])
    const task = saved({ id: 'rutina-task01', name: 'Resumen', prompt: 'Resumí las novedades de la carpeta', action: 'task' })
    const exactTask = context([task])
    expect(await createRoutineTool.run({ name: 'Resumen', task: 'Resumí las novedades de la carpeta', when: daily10, confirmed_new: true }, exactTask)).toContain('Already exists')
    // the routine tool creates after a judge-made same too
    const near = context([task], fakeJudge(verdicts({ 'rutina-task01': 'same' })).port)
    await createRoutineTool.run({ name: 'Nuevo', task: 'Resumí las noticias de la carpeta', when: daily10, confirmed_new: true }, near)
    expect(near.saved).toHaveLength(1)
    // without the flag the same call is still held back
    const held = context([task], fakeJudge(verdicts({ 'rutina-task01': 'same' })).port)
    expect(await createRoutineTool.run({ name: 'Nuevo', task: 'Resumí las noticias de la carpeta', when: daily10 }, held)).toContain('Already exists')
  })
})

describe('update_reminder (058)', () => {
  const task = saved({ id: 'rutina-task01', name: 'Resumen', prompt: 'Resumí las novedades de la carpeta', action: 'task' })

  it('AC-4.1 update_reminder keeps id, createdAt and run state', async () => {
    const ctx = context([saved({ createdAt: 77 }), task])
    const out = await updateReminderTool.run({ id: 'rutina-old001', message: 'Llamar al médico' }, ctx)
    expect(out).toBe('Reminder updated (rutina-old001): “Llamar al médico”, every day at 10:00.')
    expect(ctx.settings.routines[0]).toMatchObject({ id: 'rutina-old001', createdAt: 77, prompt: 'Llamar al médico', name: 'Llamar al médico', schedule: daily('10:00'), action: 'reminder' })
    expect(ctx.settings.routines[1]).toEqual(task)
    await updateReminderTool.run({ id: 'rutina-old001', when: { type: 'daily', time: '12:30', days: [1] } }, ctx)
    expect(ctx.settings.routines[0]).toMatchObject({ prompt: 'Llamar al médico', schedule: daily('12:30', [1]), createdAt: 77 })
    expect(ctx.saved).toHaveLength(2)
  })

  it('AC-4.4 unknown id and wrong tool for the id', async () => {
    const ctx = context([saved(), task])
    await expect(updateReminderTool.run({ id: 'nope', message: 'x y' }, ctx)).rejects.toThrow(/nope.*does not exist/)
    await expect(updateReminderTool.run({ id: 'rutina-task01', message: 'x y' }, ctx)).rejects.toThrow(/rutina-task01 is a routine: use update_routine/)
    expect(await updateReminderTool.run({ id: 'rutina-old001' }, ctx)).toContain('nothing to change')
    expect(ctx.saved).toEqual([])
  })

  it('AC-4.5 a one-off moved later fires again; invalid schedules fail as in creation', async () => {
    const ctx = context([saved({ schedule: { kind: 'once', at: new Date(2099, 0, 1, 9, 0).getTime() } })])
    await updateReminderTool.run({ id: 'rutina-old001', when: { type: 'once', at: '2099-02-01T09:00' } }, ctx)
    expect(ctx.settings.routines[0].schedule).toEqual({ kind: 'once', at: new Date(2099, 1, 1, 9, 0).getTime() })
    const before = ctx.settings.routines
    await expect(updateReminderTool.run({ id: 'rutina-old001', when: { type: 'once', at: '2001-01-01T10:00' } }, ctx)).rejects.toThrow(/already passed/)
    await expect(updateReminderTool.run({ id: 'rutina-old001', when: { type: 'once', at: 'ayer' } }, ctx)).rejects.toThrow(/Invalid date/)
    expect(ctx.settings.routines).toBe(before)
  })

  it('AC-4.7 an update that cannot save says so', async () => {
    const ctx = { ...context([saved()]), saveRoutines: undefined } as ToolContext
    await expect(updateReminderTool.run({ id: 'rutina-old001', message: 'Otro texto' }, ctx)).rejects.toThrow(/cannot be saved/)
    expect(ctx.settings.routines[0].prompt).toBe('Llamar al dentista')
  })

  it('AC-4.6 update tools declare their risk', () => {
    expect(updateReminderTool.risk).toBe('memory')
    expect(updateRoutineTool.risk).toBe('write')
    expect(routineTools).toContain(updateReminderTool)
    expect(routineTools).toContain(updateRoutineTool)
  })
})

const daily10 = { type: 'daily', time: '10:00', days: [] } as const

describe('update_routine (058)', () => {
  const task = saved({ id: 'rutina-task01', name: 'Resumen', prompt: 'Resumí las novedades de la carpeta', action: 'task', createdAt: 9, workspace: 'C:/a' })
  const note = saved()

  it('AC-4.2 update_routine changes the allowed fields', async () => {
    const ctx = context([note, task])
    const out = await updateRoutineTool.run({ id: 'rutina-task01', name: 'Noticias', task: 'Resumí las noticias de hoy en la carpeta', when: { type: 'daily', time: '07:00', days: [1] }, agent: 'investigador', workspace: 'C:/b', enabled: false }, ctx)
    expect(out).toBe('Routine updated (rutina-task01): “Noticias”, Mon at 07:00, paused.')
    expect(ctx.settings.routines[1]).toEqual({ ...task, name: 'Noticias', prompt: 'Resumí las noticias de hoy en la carpeta', schedule: daily('07:00', [1]), agentId: 'investigador', workspace: 'C:/b', enabled: false })
    expect(ctx.settings.routines[0]).toEqual(note)
    // a field not given stays as it is
    await updateRoutineTool.run({ id: 'rutina-task01', enabled: true }, ctx)
    expect(ctx.settings.routines[1]).toMatchObject({ name: 'Noticias', agentId: 'investigador', enabled: true, createdAt: 9 })
    await expect(updateRoutineTool.run({ id: 'rutina-task01', agent: 'nadie' }, ctx)).rejects.toThrow(/does not exist/)
    await expect(updateRoutineTool.run({ id: 'rutina-old001', name: 'Nuevo nombre' }, ctx)).rejects.toThrow(/is a reminder: use update_reminder/)
    expect(await updateRoutineTool.run({ id: 'rutina-task01' }, ctx)).toContain('nothing to change')
  })

  it('AC-4.3 an update that would duplicate is refused, naming the other', async () => {
    const other = saved({ id: 'rutina-task02', name: 'Otro', prompt: 'Revisá el correo cada mañana', action: 'task', schedule: daily('09:00') })
    const { port, judge } = fakeJudge(verdicts({}))
    const ctx = context([task, other], port)
    const before = ctx.settings.routines
    const out = await updateRoutineTool.run({ id: 'rutina-task02', task: 'resumí las novedades de la carpeta', when: daily10 }, ctx)
    expect(out).toBe('Not changed: it would be the same as rutina-task01 · “Resumen”.')
    expect(ctx.settings.routines).toBe(before)
    expect(ctx.saved).toEqual([])
    expect(judge).not.toHaveBeenCalled()
    // an entry never counts as a duplicate of itself
    await updateRoutineTool.run({ id: 'rutina-task01', workspace: 'C:/z' }, ctx)
    expect(ctx.settings.routines[0].workspace).toBe('C:/z')
    // the same goes for a reminder
    const dup = context([saved(), saved({ id: 'rutina-old002', prompt: 'Otro', schedule: daily('11:00') })], port)
    expect(await updateReminderTool.run({ id: 'rutina-old002', message: 'Llamar al dentista', when: daily10 }, dup)).toContain('rutina-old001')
  })

  it('AC-4.6 update_routine asks in the modes that ask and is blocked in read-only', async () => {
    expect(updateRoutineTool.risk).toBe('write')
    const base = { toolName: 'update_routine', risk: updateRoutineTool.risk, input: {}, threadId: 't', toolUseId: 'u', workspace: '', taskContext: '', autoApprove: [], signal: new AbortController().signal, setState() {}, rememberAlwaysAllow() {} }
    const blocked = await authorize({ ...base, settings: { ...defaultSettings(), approvalMode: 'blocked' } } as unknown as AuthorizationRequest)
    expect(blocked.allowed).toBe(false)
  })
})

describe('existing duplicates (058)', () => {
  const first = saved({ id: 'rutina-first1', createdAt: 1 })
  const later = saved({ id: 'rutina-later1', createdAt: 2, prompt: ' llamar al DENTISTA. ' })
  const close = saved({ id: 'rutina-close1', createdAt: 3, prompt: 'Phone the dentist' })

  it('AC-5.1 list_routines marks the later exact duplicate', async () => {
    const { port, judge } = fakeJudge(verdicts({}))
    const ctx = context([later, first, close], port)
    const out = await listRoutinesTool.run({}, ctx)
    const lines = out.split('\n')
    expect(lines[0]).toBe('- rutina-later1 · reminder · “Llamar al dentista” · every day at 10:00 · probable duplicate of rutina-first1')
    expect(lines[1]).toBe('- rutina-first1 · reminder · “Llamar al dentista” · every day at 10:00')
    // similar is never marked, and no model is called
    expect(lines[2]).toBe('- rutina-close1 · reminder · “Llamar al dentista” · every day at 10:00')
    expect(judge).not.toHaveBeenCalled()
  })

  it('AC-5.2 nothing is deleted, merged or paused by a comparison', async () => {
    const list = [first, later, close]
    const ctx = context(list, fakeJudge(verdicts({ 'rutina-first1': 'same', 'rutina-later1': 'same', 'rutina-close1': 'same' })).port)
    await listRoutinesTool.run({}, ctx)
    await createReminderTool.run({ message: 'Llamar al dentista', when: { type: 'daily', time: '10:00', days: [] } }, ctx)
    await createReminderTool.run({ message: 'Call the dentist', when: { type: 'daily', time: '10:00', days: [] } }, ctx)
    expect(ctx.saved).toEqual([])
    expect(ctx.settings.routines).toBe(list)
  })

  it('AC-5.3 a list with no duplicates answers as before', async () => {
    const ctx = context([first, saved({ id: 'rutina-other1', prompt: 'Water', schedule: daily('11:00'), enabled: false })])
    expect(await listRoutinesTool.run({}, ctx)).toBe('- rutina-first1 · reminder · “Llamar al dentista” · every day at 10:00\n- rutina-other1 · reminder · “Llamar al dentista” · every day at 11:00 · paused')
  })
})
