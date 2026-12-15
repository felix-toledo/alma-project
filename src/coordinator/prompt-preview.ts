import type { Language, Settings, Thread, ThreadChannel } from '../shared/types'
import { promptInputs, type RunContext, skillAuthoringOffered, skillsBlockFor } from './agent'
import { assembleSections, type PromptSection } from './prompts/layers'
import type { SkillsReader } from './skills-reader'

/** "What Alma is told" (spec 056 AC-1.7): the same inputs and the same assembler a run uses, for one agent and channel, without per-run parts (memories, fragments, seat). */
export async function previewPrompt(settings: Settings, request: { agentId: string; channel?: ThreadChannel }, skills?: SkillsReader): Promise<{ sections: PromptSection[] }> {
  const profile = settings.agents.find((a) => a.id === request.agentId)
  if (!profile) return { sections: [] }
  const language: Language = settings.language
  const thread = { id: 'preview', title: '', agentId: profile.id, workspace: settings.defaultWorkspace, channel: request.channel, createdAt: 0, updatedAt: 0, messages: [], subagents: {}, toolStates: {} } as Thread
  const ctx = { getSettings: () => settings, language, thread, depth: 0, skills } as unknown as RunContext
  return { sections: assembleSections(promptInputs(profile, ctx, false, '', await skillsBlockFor(profile, { ...ctx, skillAuthoring: skillAuthoringOffered(ctx) }))) }
}
