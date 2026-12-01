// A follow-up result as a candidate for the initiative engine (spec 035 AC-8.6, AC-8.7, AC-8.15): the words come from the dictionaries, the summary is the model's, in the app language.
import type { FollowupRecord } from '../../shared/followup/model'
import { followupWhat } from '../../shared/followup/tool'
import type { Language } from '../../shared/i18n/language'
import { translate } from '../../shared/i18n/messages'
import type { Candidate } from '../../shared/initiative/candidate'
import type { FollowupOutcome } from './service'

/** The summary is the model's, written from a page or a mail: cut before it is shown as Alma's own. */
const SUMMARY_MAX = 600

export function followupResult(record: FollowupRecord, outcome: FollowupOutcome, language: Language, now: Date, id: string): Candidate {
  const what = followupWhat(record, language)
  return {
    id,
    source: 'followup',
    kind: 'followup-result',
    itemKey: `${record.id}:${outcome.kind === 'found' ? 'found' : outcome.reason}`,
    category: 'followup',
    text: outcome.kind === 'found' ? translate(language, 'followup.found', { summary: outcome.summary.slice(0, SUMMARY_MAX) }) : translate(language, `followup.ended.${outcome.reason}`, { what }),
    why: translate(language, 'initiative.reason.followup', { what }),
    // Marked urgent when the person asked, it gets through quiet hours (AC-8.15); a claim without `asked` is not honored.
    ...(record.urgent && record.asked ? { urgent: true } : {}),
    asked: record.asked,
    threadId: record.reportTo.threadId,
    createdAt: now.getTime()
  }
}
