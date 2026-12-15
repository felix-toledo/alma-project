import * as z from 'zod/v4'
import { formatDateTime } from '../../shared/i18n/format'
import { translate } from '../../shared/i18n/messages'
import { chooseCandidates, combineVerdicts, duplicateOf, exactVerdict, type RoutineRequest } from '../../shared/routines/equivalence'
import { describeSchedule } from '../../shared/schedule'
import type { Routine, RoutineSchedule } from '../../shared/types'
import { defineTool, ToolError, toolText, type ToolContext, type ToolDefinition } from './types'

const When = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('once'),
    at: z.string().describe('LOCAL date and time without zone, format "YYYY-MM-DDTHH:MM", e.g. "2026-10-21T10:00"')
  }),
  z.object({
    type: z.literal('daily'),
    time: z.string().regex(/^\d{2}:\d{2}$/).describe('Local time "HH:MM"'),
    days: z.array(z.number().int().min(0).max(6)).optional().describe('0 = Sunday … 6 = Saturday; empty or absent = every day')
  }),
  z.object({
    type: z.literal('interval'),
    minutes: z.number().int().min(5).describe('Every how many minutes (minimum 5)')
  })
])

/** Local wall-clock "YYYY-MM-DDTHH:MM" → epoch ms. Strings with a zone are honored as written. */
export function parseLocalDateTime(text: string): number {
  const at = new Date(text.trim().replace(' ', 'T')).getTime()
  if (!Number.isFinite(at)) throw new ToolError('tool.routine.badDate', { text })
  return at
}

function toSchedule(when: z.infer<typeof When>, now = Date.now()): RoutineSchedule {
  if (when.type === 'interval') return { kind: 'interval', minutes: when.minutes }
  if (when.type === 'daily') return { kind: 'daily', time: when.time, days: when.days ?? [] }
  const at = parseLocalDateTime(when.at)
  if (at < now - 60_000) throw new ToolError('tool.routine.pastDate', { date: formatDateTime('en', at, 'short') })
  return { kind: 'once', at }
}

function routines(ctx: ToolContext): Routine[] {
  return ctx.settings.routines
}

function save(ctx: ToolContext, next: Routine[]): void {
  if (!ctx.saveRoutines) throw new ToolError('tool.routine.cannotSave')
  ctx.saveRoutines(next)
}

function newId(): string {
  return `rutina-${Math.random().toString(36).slice(2, 8)}`
}

const reminderName = (message: string): string => (message.length > 60 ? `${message.slice(0, 57)}…` : message)

/** The entry an update targets: it must exist and be of the kind the tool is for (AC-4.4). */
function target(ctx: ToolContext, id: string, kind: 'reminder' | 'routine'): Routine {
  const found = routines(ctx).find((r) => r.id === id)
  if (!found) throw new ToolError('tool.routine.noRoutine', { id })
  const actual = found.action === 'reminder' ? 'reminder' : 'routine'
  if (actual !== kind) throw new ToolError('tool.routine.wrongTool', { id, kind: actual, tool: actual === 'reminder' ? 'update_reminder' : 'update_routine' })
  return found
}

/** An update that would leave two entries the same is refused, naming the other one; the judge is not asked (AC-4.3). */
function duplicateOfOther(ctx: ToolContext, next: Routine): string | null {
  const request: RoutineRequest = { kind: next.action === 'reminder' ? 'reminder' : 'task', schedule: next.schedule, text: next.prompt, name: next.name, agentId: next.agentId }
  const exact = exactVerdict(request, routines(ctx).filter((r) => r.id !== next.id), Date.now())
  return exact.kind === 'same' ? toolText(ctx, 'tool.routine.wouldDuplicate', { id: exact.match.id, name: exact.match.name }) : null
}

/** One line of what `list_routines` shows; the answers about matches add the agent of a routine. */
function routineLine(r: Routine, opts: { agent?: boolean; note?: string } = {}): string {
  const task = r.action !== 'reminder'
  return `- ${r.id} · ${task ? 'routine' : 'reminder'} · “${r.name}” · ${describeSchedule(r, 'en')}${opts.agent && task ? ` · agent ${r.agentId}` : ''}${r.enabled ? '' : ' · paused'}${opts.note ? ` · ${opts.note}` : ''}`
}

const matchLine = (r: Routine): string => routineLine(r, { agent: true })

/** Nothing is saved when something saved is the same or close (spec 058); the answer then tells Alma what to say. */
async function duplicateAnswer(ctx: ToolContext, request: RoutineRequest, confirmedNew: boolean | undefined): Promise<string | null> {
  const saved = routines(ctx)
  const now = Date.now()
  const exact = exactVerdict(request, saved, now)
  // The person said "create it anyway": that passes everything but an exact same, and the judge is not asked again (AC-3.4).
  const candidates = exact.kind === 'same' || confirmedNew ? [] : chooseCandidates(request, saved, now)
  if (exact.kind === 'none' && candidates.length === 0) return null
  // The judge never makes a create fail: a rejection reads as unavailable and the code fallback decides (AC-2.5).
  const judged = candidates.length > 0 ? await ctx.routineJudge?.judge(request, candidates, ctx.signal).catch(() => undefined) : undefined
  const outcome = combineVerdicts(exact, candidates, judged?.kind === 'verdicts' ? judged.verdicts : null, request)
  if (outcome.kind === 'none') return null
  const matches = outcome.matches.map(matchLine).join('\n')
  if (outcome.kind === 'same') {
    const [r] = outcome.matches
    // A paused match is told as paused; turning it back on is the person's call (AC-3.9).
    return toolText(ctx, r.enabled ? 'tool.routine.exists' : 'tool.routine.existsPaused', { id: r.id, name: r.name, schedule: describeSchedule(r, 'en') })
  }
  return `${toolText(ctx, outcome.kind === 'similar' ? 'tool.routine.similar' : 'tool.routine.retime', { matches })}\n${translate('en', 'tool.routine.askPerson')}`
}

export const createReminderTool = defineTool({
  name: 'create_reminder',
  description:
    'Schedules a reminder for the user (“remind me…”): at the given time they get a notification with the message (desktop, and Telegram if connected). It does not run any agent. Work out the date from the current date and time in the environment.',
  risk: 'memory',
  standalone: true,
  schema: z.object({
    message: z.string().min(2).describe('What to remind them of, in second person: "Call the dentist"'),
    when: When,
    confirmed_new: z.boolean().optional().describe('Set true only after the person said to create it anyway when you were told something similar already exists')
  }),
  async run({ message, when, confirmed_new }, ctx) {
    const schedule = toSchedule(when)
    const duplicate = await duplicateAnswer(ctx, { kind: 'reminder', schedule, text: message }, confirmed_new)
    if (duplicate) return duplicate
    const routine: Routine = {
      id: newId(),
      name: reminderName(message),
      agentId: ctx.agentId ?? ctx.settings.defaultAgentId,
      workspace: '',
      prompt: message,
      schedule,
      enabled: true,
      createdAt: Date.now(),
      action: 'reminder'
    }
    save(ctx, [...routines(ctx), routine])
    return toolText(ctx, 'tool.routine.reminderCreated', { id: routine.id, message, schedule: describeSchedule(routine, 'en') })
  }
})

export const createRoutineTool = defineTool({
  name: 'create_routine',
  description:
    'Creates a routine: at the given time an agent runs a task on its own, in a new conversation (for example “every Monday at 9 summarize the news in my folder”). For a simple notice use create_reminder. Requires the user\'s approval.',
  risk: 'write',
  standalone: true,
  schema: z.object({
    name: z.string().min(3).describe('Short name for the routine'),
    task: z.string().min(10).describe('Complete, self-contained instructions for the agent: it will not see this conversation'),
    when: When,
    agent: z.string().optional().describe('id of the agent that runs it (default: you)'),
    workspace: z.string().optional().describe('Absolute working folder (default: this conversation\'s)'),
    confirmed_new: z.boolean().optional().describe('Set true only after the person said to create it anyway when you were told something similar already exists')
  }),
  async run({ name, task, when, agent, workspace, confirmed_new }, ctx) {
    const agentId = agent ?? ctx.agentId ?? ctx.settings.defaultAgentId
    if (!ctx.settings.agents.some((a) => a.id === agentId)) throw new ToolError('tool.routine.noAgent', { id: agentId })
    const schedule = toSchedule(when)
    const duplicate = await duplicateAnswer(ctx, { kind: 'task', schedule, text: task, name, agentId }, confirmed_new)
    if (duplicate) return duplicate
    const routine: Routine = {
      id: newId(),
      name,
      agentId,
      workspace: workspace ?? ctx.workspace,
      prompt: task,
      schedule,
      enabled: true,
      createdAt: Date.now(),
      action: 'task'
    }
    save(ctx, [...routines(ctx), routine])
    return toolText(ctx, 'tool.routine.routineCreated', { id: routine.id, name, schedule: describeSchedule(routine, 'en') })
  }
})

export const listRoutinesTool = defineTool({
  name: 'list_routines',
  description: 'Lists the scheduled reminders and routines, with their id, when they fire and whether they are active.',
  risk: 'read',
  standalone: true,
  schema: z.object({}),
  async run(_input, ctx) {
    const list = routines(ctx)
    if (list.length === 0) return toolText(ctx, 'tool.routine.none')
    const duplicates = duplicateOf(list, Date.now())
    return list
      .map((r) => {
        const dup = duplicates.get(r.id)
        return routineLine(r, { note: dup ? translate('en', 'tool.routine.duplicateOf', { id: dup }) : undefined })
      })
      .join('\n')
  }
})

export const deleteRoutineTool = defineTool({
  name: 'delete_routine',
  description: 'Deletes a reminder or a routine by its id (get it with list_routines).',
  risk: 'memory',
  standalone: true,
  schema: z.object({ id: z.string().describe('id of the routine, e.g. "rutina-ab12cd"') }),
  async run({ id }, ctx) {
    const target = routines(ctx).find((r) => r.id === id)
    if (!target) throw new ToolError('tool.routine.noRoutine', { id })
    save(ctx, routines(ctx).filter((r) => r.id !== id))
    return toolText(ctx, 'tool.routine.deleted', { name: target.name })
  }
})

export const updateReminderTool = defineTool({
  name: 'update_reminder',
  description: 'Changes the message or the time of an existing reminder, by its id (get it with list_routines). A field you do not pass stays as it is.',
  risk: 'memory',
  standalone: true,
  schema: z.object({ id: z.string(), message: z.string().min(2).optional(), when: When.optional() }),
  async run({ id, message, when }, ctx) {
    const current = target(ctx, id, 'reminder')
    if (message === undefined && when === undefined) return toolText(ctx, 'tool.routine.nothingToChange')
    const next: Routine = {
      ...current,
      ...(message === undefined ? {} : { prompt: message, name: reminderName(message) }),
      ...(when === undefined ? {} : { schedule: toSchedule(when) })
    }
    const duplicate = duplicateOfOther(ctx, next)
    if (duplicate) return duplicate
    save(ctx, routines(ctx).map((r) => (r.id === id ? next : r)))
    return toolText(ctx, 'tool.routine.reminderUpdated', { id, message: next.prompt, schedule: describeSchedule(next, 'en') })
  }
})

export const updateRoutineTool = defineTool({
  name: 'update_routine',
  description:
    'Changes an existing routine (an agent task), by its id (get it with list_routines): name, task, time, agent, working folder or whether it is active. A field you do not pass stays as it is. Requires the user\'s approval.',
  risk: 'write',
  standalone: true,
  schema: z.object({
    id: z.string(),
    name: z.string().min(3).optional(),
    task: z.string().min(10).optional(),
    when: When.optional(),
    agent: z.string().optional(),
    workspace: z.string().optional(),
    enabled: z.boolean().optional()
  }),
  async run({ id, name, task, when, agent, workspace, enabled }, ctx) {
    const current = target(ctx, id, 'routine')
    if ([name, task, when, agent, workspace, enabled].every((v) => v === undefined)) return toolText(ctx, 'tool.routine.nothingToChange')
    if (agent !== undefined && !ctx.settings.agents.some((a) => a.id === agent)) throw new ToolError('tool.routine.noAgent', { id: agent })
    const next: Routine = {
      ...current,
      ...(name === undefined ? {} : { name }),
      ...(task === undefined ? {} : { prompt: task }),
      ...(when === undefined ? {} : { schedule: toSchedule(when) }),
      ...(agent === undefined ? {} : { agentId: agent }),
      ...(workspace === undefined ? {} : { workspace }),
      ...(enabled === undefined ? {} : { enabled })
    }
    const duplicate = duplicateOfOther(ctx, next)
    if (duplicate) return duplicate
    save(ctx, routines(ctx).map((r) => (r.id === id ? next : r)))
    return toolText(ctx, 'tool.routine.routineUpdated', { id, name: next.name, schedule: describeSchedule(next, 'en'), state: next.enabled ? 'active' : 'paused' })
  }
})

/** Available to every agent: scheduling is an app feature, not tied to the workspace. */
export const routineTools: ToolDefinition[] = [createReminderTool, createRoutineTool, updateReminderTool, updateRoutineTool, listRoutinesTool, deleteRoutineTool]
