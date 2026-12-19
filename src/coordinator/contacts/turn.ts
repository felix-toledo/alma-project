// The shell side of a contact's turn and of an allowed owner request (spec 043 §3.11), with every collaborator injected so the
// company rules (own FAQ root, budget before and after, head agent) are tested without Electron.
import { costOf } from '../../shared/company'
import { emptySpaceSettings } from '../../shared/contacts/settings'
import type { OwnerRequest } from '../../shared/contacts/request'
import { channelOf, type Contact, type SpaceKey } from '../../shared/contacts/space'
import { spotlight } from '../../shared/contacts/spotlight'
import { translate } from '../../shared/i18n/messages'
import type { AgentProfile, ChatMessage, Company, ProviderId, Settings, Thread, Usage } from '../../shared/types'
import type { ToolDefinition } from '../tools/types'
import { runContactTurn } from './agent'
import { faqDirectory } from './faq'
import type { ContactTurnResult } from './service'

export const COMPANY_SPACE = 'whatsapp:company:'
export const companyIdOf = (space: SpaceKey): string | undefined => (space.startsWith(COMPANY_SPACE) ? space.slice(COMPANY_SPACE.length) : undefined)

export interface ContactTurnWiring {
  settings(): Settings
  hasKey(provider: ProviderId): boolean
  /** The cheapest configured model, or null. */
  cheapest(): { provider: ProviderId; model: string } | null
  companies: { overBudget(company: Company, memberId: string): string | null; recordSpendUsd(company: Company, memberId: string, usd: number): void }
  /** The contact's own conversation (made once, then reused). */
  thread(space: SpaceKey, contact: Contact, company: Company | undefined): Thread
  /** One run of the agent over the contact's messages with exactly this toolset. */
  run(args: { profile: AgentProfile; thread: Thread; toolset: { tools: ToolDefinition[]; system: string }; onUsage(usage: Usage, provider: ProviderId, model: string | undefined): void }): Promise<string>
  save(threadId: string): void
  random(): number
  now(): number
}

export function makeContactTurn(w: ContactTurnWiring): (args: { space: SpaceKey; contact: Contact; text: string }) => Promise<ContactTurnResult> {
  return async ({ space, contact, text }) => {
    const settings = w.settings()
    const cfg = settings.contacts.spaces[space] ?? emptySpaceSettings()
    const companyId = companyIdOf(space)
    const company = companyId ? settings.companies.find((c) => c.id === companyId) : undefined
    if (companyId && !company) throw new Error()
    // The company's own budget stops its number's agent too (AC-8.4); the reason is never shown to the contact.
    if (company && w.companies.overBudget(company, 'contact-agent')) throw new Error()
    const base = settings.agents.find((a) => a.id === settings.defaultAgentId) ?? settings.agents[0]
    const choice = cfg.model ?? w.cheapest() ?? { provider: base.provider, model: base.model }
    if (!w.hasKey(choice.provider)) throw new Error()
    const profile: AgentProfile = { ...base, id: 'contact-agent', name: 'contact', ...choice, tools: [], allowMcp: false, canDelegate: false, systemPrompt: '', skills: [], companyId: undefined }
    const thread = w.thread(space, contact, company)
    // The FAQ is read from this number's own vault: the company's for a company number, the active one otherwise (AC-8.3).
    const root = company ? company.vault : settings.activeVault
    let usd = 0
    const before = thread.messages.length
    let result: Awaited<ReturnType<typeof runContactTurn>>
    try {
      result = await runContactTurn(
      { random: w.random, now: w.now, run: ({ toolset }) => w.run({ profile, thread, toolset, onUsage: (usage, provider, model) => void (usd += costOf(provider, usage, model)) }) },
      thread.messages as ChatMessage[],
      { channel: channelOf(space), handle: contact.handle, text, ownerName: settings.contacts.ownerName || translate(settings.language, 'contacts.ownerFallback'), faqDir: root && cfg.faqFolder ? faqDirectory(root, cfg.faqFolder) : null }
      )
    } catch (error) {
      // What the failed run already cost still counts, and its half-written turn does not stay in the thread.
      if (company && usd > 0) w.companies.recordSpendUsd(company, 'contact-agent', usd)
      thread.messages.length = Math.min(thread.messages.length, before)
      w.save(thread.id)
      throw Object.assign(error as Error, { costUsd: usd })
    }
    w.save(thread.id)
    if (company) w.companies.recordSpendUsd(company, 'contact-agent', usd)
    return { ...result, costUsd: usd }
  }
}

export interface OwnerRequestWiring {
  settings(): Settings
  head(company: Company): string | undefined
  createThread(agentId: string, workspace: string, title: string, companyId?: string): string
  /** The owner's agent runs with its own tools and approvals (the boss step for a company agent); rejects when it fails or is denied. */
  start(threadId: string, prompt: string): Promise<void>
  lastAnswer(threadId: string): string
  random(): number
  /** The self chat of a company's WhatsApp number; null for any other space. */
  selfChat(space: SpaceKey): ((text: string) => Promise<boolean>) | null
}

/** The owner allowed a request: their own agent (a company's head for a company number) reads it as framed data (AC-3.6, AC-8.5). */
export function makeOwnerRequestRun(w: OwnerRequestWiring): (request: OwnerRequest) => Promise<string> {
  return async (request) => {
    const settings = w.settings()
    const companyId = companyIdOf(request.space)
    const company = companyId ? settings.companies.find((c) => c.id === companyId) : undefined
    if (companyId && !company) throw new Error()
    const agentId = company ? (w.head(company) ?? settings.defaultAgentId) : settings.defaultAgentId
    const threadId = w.createThread(agentId, company?.vault ?? settings.defaultWorkspace, request.name, company?.id)
    const { block } = spotlight(request.words, w.random, { who: request.handle, channel: channelOf(request.space) })
    const intro = translate(settings.language, 'contacts.request.ownerPrompt', { name: request.name })
    const named = company ? `${company.name}: ${intro}` : intro
    await w.start(threadId, `${named}\n\n${block}`)
    const draft = w.lastAnswer(threadId)
    // A company number's draft also reaches that number's self chat, so the person who runs it sees it where they talk to it (AC-8.5).
    const toSelfChat = w.selfChat(request.space)
    if (toSelfChat && draft) void toSelfChat(`${translate(settings.language, 'chan.contact.ownerRequest', { name: request.name, summary: request.summary })}\n\n${draft}`).catch(() => false)
    return draft
  }
}
