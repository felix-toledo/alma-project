// `follow_up` (spec 035 group 8): Alma schedules a read-only check for something the person is waiting on, lists them and cancels them. The checks themselves live in `coordinator/followup/` and can read only.
import { createdText, everyText, FollowupToolInput, whatOf } from '../../shared/followup/tool'
import { formatDateTime } from '../../shared/i18n/format'
import { translateText, type MessageKey } from '../../shared/i18n/messages'
import { defineTool, languageOf, sayText, ToolError, toolText } from './types'

/** Who may be offered `follow_up` (plan §12 O-7): an attended, top-level run with no company seat, where the follow-up service exists. Same shape as offersCompanyAuthoring. */
export const offersFollowups = (run: { depth: number; unattended?: boolean; hasSeat: boolean; hasHost: boolean }): boolean => run.hasHost && run.depth === 0 && !run.unattended && !run.hasSeat

export const followUpTool = defineTool({
  name: 'follow_up',
  description:
    'Sets up, lists or cancels a follow-up: a background check that reads (never sends or writes) and tells the person when something arrives. Use it after you send a mail the person waits on (kind mail-reply, with the address) or when a search found nothing (kind web-lookup, with the query). It ends by itself; cancel one the person no longer needs.',
  // Plan §12 O-6: it schedules background work and spends cents but acts outside nothing, so it never asks (the owner confirms).
  risk: 'memory',
  standalone: true,
  schema: FollowupToolInput,
  async run(input, ctx) {
    const host = ctx.followups
    if (!host) throw new ToolError('tool.followup.off')
    if (input.action === 'list') {
      const items = host.list()
      if (!items.length) return toolText(ctx, 'tool.followup.none')
      const data = items.map((item) => `${item.id}: ${whatOf(item.kind, item.target, 'en')}, ${everyText(item.everyMinutes, 'en')}, until ${formatDateTime('en', item.endsAt, 'short')}`).join('\n')
      return toolText(ctx, 'tool.followup.list', { data })
    }
    if (input.action === 'cancel') return host.cancel(input.id) ? toolText(ctx, 'tool.followup.cancelled') : toolText(ctx, 'tool.followup.notFound')
    const result = host.create(input, { threadId: ctx.threadId ?? '' })
    const limits = ctx.settings.initiatives.followupLimits
    if (!result.created) {
      // A refusal is output Alma reads and passes on (or, over the allowance, keeps quiet about), not a failure (AC-8.3).
      return sayText(ctx, { key: `tool.followup.${result.reason}` as MessageKey, ...(result.reason === 'limit-active' ? { params: { max: limits.maxActive } } : {}) })
    }
    const { view } = result
    const app = languageOf(ctx)
    // The card shows the person's language; the model reads English.
    ctx.reportText?.({ key: 'followup.created', params: { what: whatOf(view.kind, view.target, app), every: everyText(view.everyMinutes, app), until: formatDateTime(app, view.endsAt, 'short') } })
    const notes = [
      result.clamped.includes('interval') ? translateText('en', { key: 'tool.followup.raised', params: { minutes: view.everyMinutes } }) : '',
      result.clamped.includes('life') ? translateText('en', { key: 'tool.followup.shortened', params: { hours: limits.maxLifeHours } }) : ''
    ].filter(Boolean)
    return [createdText({ ...view, what: whatOf(view.kind, view.target, 'en') }, 'en'), ...notes].join(' ')
  }
})
