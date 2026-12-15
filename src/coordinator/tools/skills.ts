import * as z from 'zod/v4'
import type { ThreadChannel } from '../../shared/types'
import { applyEdit, proposalProblems, SkillEditInput, SkillProposalInput, skillsVisible, skillView, type SkillChange, type SkillEntry, type SkillProblem, type SkillView } from '../../shared/skills'
import { toolText, defineTool, ToolError, type ToolContext } from './types'

/** The contact agent never sees the owner's skills (BR-4, AC-2.12); every other run of an agent profile does. */
export const offersSkills = (run: { ownerTurn?: boolean }): boolean => run.ownerTurn !== false

/** What this run's agent may use now: enabled, valid and inside its limit. */
async function usable(ctx: ToolContext): Promise<SkillEntry[]> {
  if (!ctx.skills) return []
  const profile = ctx.settings.agents.find((a) => a.id === ctx.agentId)
  return skillsVisible(await ctx.skills.list(), { skills: profile?.skills })
}

/** One answer for every way a skill can be unavailable: missing, off, invalid, not allowed (AC-2.3). */
async function available(name: string, ctx: ToolContext): Promise<SkillEntry> {
  const found = (await usable(ctx)).find((e) => e.name === name)
  if (!found) throw new ToolError('tool.skill.unavailable', { name })
  return found
}

export const loadSkillTool = defineTool({
  name: 'load_skill',
  description: 'Loads a skill listed in the skills block: its full instructions and the list of files bundled with it. Call it when a skill\'s description fits the request, then follow it.',
  risk: 'read',
  standalone: true,
  schema: z.object({ name: z.string().describe('The skill name, exactly as listed') }),
  async run({ name }, ctx) {
    await available(name, ctx)
    const loaded = await ctx.skills?.load(name)
    if (!loaded) throw new ToolError('tool.skill.unavailable', { name })
    const files = loaded.files.length ? `${toolText({}, 'tool.skill.fileList')}\n${loaded.files.map((f) => `- ${f}`).join('\n')}` : toolText({}, 'tool.skill.noFiles')
    return `${loaded.body.trim()}\n\n${files}`
  }
})

export const readSkillFileTool = defineTool({
  name: 'read_skill_file',
  description: 'Reads one file bundled with a skill (a path listed by load_skill). Only inside the skill\'s own folder.',
  risk: 'read',
  standalone: true,
  schema: z.object({ name: z.string().describe('The skill name'), path: z.string().describe('Relative path inside the skill') }),
  async run({ name, path }, ctx) {
    await available(name, ctx)
    return (await ctx.skills?.readFile(name, path)) ?? ''
  }
})

export const skillTools = [loadSkillTool, readSkillFileTool]

// ---- authoring (spec 056 §3.6): every call asks, every card shows the whole skill ----

/** The three tools of BR-12: an attended, top-level, seat-less desktop run of an agent profile. */
export function offersSkillAuthoring(run: { depth: number; hasSeat: boolean; channel?: ThreadChannel; unattended?: boolean; ownerTurn?: boolean }): boolean {
  return run.depth === 0 && !run.hasSeat && !run.unattended && run.channel === undefined && run.ownerTurn !== false
}

const PROBLEM_TEXT: Record<SkillProblem['code'], string> = {
  'frontmatter.missing': 'SKILL.md has no frontmatter',
  'name.missing': 'the name is missing',
  'name.invalid': 'the name must be lowercase letters, digits and single hyphens (at most 64)',
  'name.reserved': 'that name is reserved',
  'name.mismatch': 'the name differs from the folder',
  'description.missing': 'the description is missing',
  'description.tooLong': 'the description is over 1024 characters',
  'body.tooLong': 'the body is over 20000 characters',
  'file.tooBig': 'a bundled file is over 200 KB',
  'files.tooMany': 'more than 50 bundled files',
  'total.tooBig': 'the skill is over 5 MB in total',
  'path.unsafe': 'a file path leaves the skill folder',
  'path.reserved': 'a file path uses a name Windows does not allow',
  'path.duplicate': 'two files have the same path'
}
const describe = (problems: SkillProblem[]): string => problems.map((p) => `${PROBLEM_TEXT[p.code]}${'path' in p && p.path ? ` (${p.path})` : ''}`).join('; ')

async function apply(change: SkillChange, tool: string, ctx: ToolContext): Promise<string> {
  const reply = await ctx.host.request({ action: 'skills.apply', change, origin: { tool, threadId: ctx.threadId ?? '' } })
  if (reply.ok) return reply.message
  if (reply.message === 'noWindow') throw new ToolError('tool.skill.noWindow')
  throw new ToolError('tool.skill.failed', { reason: reply.message.replace(/^invalid:/, '') })
}

const proposalOf = async (input: SkillProposalInput, ctx: ToolContext): Promise<SkillView> => skillView(input, await ctx.skills?.snapshot(input.name))

export const createSkillTool = defineTool({
  name: 'create_skill',
  description:
    'Proposes a new skill (or a replacement of an existing one with the same name). The person sees the whole skill on a card and approves or refuses; it always asks. A skill is a folder of instructions: name (lowercase, hyphens), a description that says what it does and when to use it, and a Markdown body. Bundled files are optional; a script is shown in full and never runs by itself.',
  risk: 'publish',
  standalone: true,
  previewRequired: true,
  auditAction: 'skill.create',
  schema: SkillProposalInput,
  async validate(input, ctx) {
    ctx.reportAudit?.({ skill: input.name, files: (input.files ?? []).length })
    const problems = proposalProblems(input)
    if (problems.length) throw new ToolError('tool.skill.invalid', { issues: describe(problems) })
  },
  async preview(input, ctx) {
    return { skill: await proposalOf(input, ctx) }
  },
  async run(input, ctx) {
    const exists = await ctx.skills?.snapshot(input.name)
    await apply({ kind: 'put', skill: input, mode: exists ? 'replace' : 'create' }, 'create_skill', ctx)
    return toolText(ctx, 'tool.skill.done', { name: input.name })
  }
})

export const editSkillTool = defineTool({
  name: 'edit_skill',
  description: 'Proposes a change to an existing skill: a new description or body, files to add or replace (putFiles) or remove (removeFiles). The person sees the old and the new side by side and approves or refuses; it always asks.',
  risk: 'publish',
  standalone: true,
  previewRequired: true,
  auditAction: 'skill.update',
  schema: SkillEditInput,
  async validate(input, ctx) {
    ctx.reportAudit?.({ skill: input.name, files: (input.putFiles ?? []).length })
    const existing = await ctx.skills?.snapshot(input.name)
    if (!existing) throw new ToolError('tool.skill.noSuch', { name: input.name })
    const problems = proposalProblems(applyEdit(existing, input), existing)
    if (problems.length) throw new ToolError('tool.skill.invalid', { issues: describe(problems) })
  },
  async preview(input, ctx) {
    const existing = await ctx.skills?.snapshot(input.name)
    if (!existing) return undefined
    return { skill: skillView(applyEdit(existing, input), existing) }
  },
  async run(input, ctx) {
    await apply({ kind: 'edit', edit: input }, 'edit_skill', ctx)
    return toolText(ctx, 'tool.skill.done', { name: input.name })
  }
})

export const deleteSkillTool = defineTool({
  name: 'delete_skill',
  description: 'Proposes deleting a skill and everything bundled with it. The person sees its name and contents and approves or refuses; it always asks.',
  risk: 'publish',
  standalone: true,
  previewRequired: true,
  auditAction: 'skill.delete',
  schema: z.object({ name: z.string().describe('The skill to delete') }),
  async validate({ name }, ctx) {
    ctx.reportAudit?.({ skill: name })
    if (!(await ctx.skills?.snapshot(name))) throw new ToolError('tool.skill.noSuch', { name })
  },
  async preview({ name }, ctx) {
    const existing = await ctx.skills?.snapshot(name)
    return existing ? { skill: skillView({ name, description: existing.description, body: existing.body, files: existing.files }) } : undefined
  },
  async run({ name }, ctx) {
    await apply({ kind: 'delete', name }, 'delete_skill', ctx)
    return toolText(ctx, 'tool.skill.deleted', { name })
  }
})

export const skillAuthoringTools = [createSkillTool, editSkillTool, deleteSkillTool]
