// The only things a follow-up check can touch (spec 035 AC-8.12, BR-13): the mailbox for one addressee's reply and web search. There is no write member here, so a check cannot send or publish by construction.
import type { Language } from '../../shared/i18n/language'
import type { ResolvedAccount } from '../../shared/mail/view'
import { mailBody, mailRepliesSince } from '../tools/email'
import type { SearchHost } from '../tools/search/types'
import { ToolError } from '../tools/types'
import { webSearchTool } from '../tools/web'
import type { Settings } from '../../shared/types'

export interface SearchOutcome {
  /** `blocked`: no engine answered. It is not "no change" (AC-8.8). */
  outcome: 'results' | 'none' | 'blocked'
  urls: string[]
  /** What the search returned, for a judgment that frames it as data. */
  text: string
}

export interface FollowupReaders {
  mailRepliesSince(account: ResolvedAccount, to: string, since: number): Promise<{ uid: number; date: number; from: string }[]>
  mailBody(account: ResolvedAccount, uid: number): Promise<string>
  search(query: string, language: Language, signal: AbortSignal): Promise<SearchOutcome>
}

const NO_HOST = { request: async () => ({ ok: false, message: '' }) }

/** The same engines, pauses and keys as the `web_search` tool, which this calls as it is (spec 044 stays untouched). */
export async function searchWeb(deps: { settings: Settings; search?: SearchHost }, query: string, language: Language, signal: AbortSignal): Promise<SearchOutcome> {
  let none = false
  try {
    const text = await webSearchTool.run(
      { query, max_results: 8 },
      {
        workspace: '',
        signal,
        settings: deps.settings,
        language,
        host: NO_HOST,
        search: deps.search,
        reportText: (reported) => {
          none ||= reported.key === 'tool.web.noResults'
        }
      }
    )
    if (none) return { outcome: 'none', urls: [], text: '' }
    // Result links are the lines that are only an address.
    const urls = [...new Set([...text.matchAll(/^\s+(https?:\/\/\S+)\s*$/gm)].map((match) => match[1]))]
    return { outcome: 'results', urls, text }
  } catch (error) {
    if (signal.aborted || !(error instanceof ToolError)) throw error
    return { outcome: 'blocked', urls: [], text: '' }
  }
}

export function productionReaders(deps: { settings(): Settings; search?: SearchHost; mail?: Pick<FollowupReaders, 'mailRepliesSince' | 'mailBody'> }): FollowupReaders {
  return {
    mailRepliesSince: deps.mail?.mailRepliesSince ?? mailRepliesSince,
    mailBody: deps.mail?.mailBody ?? mailBody,
    search: (query, language, signal) => searchWeb({ settings: deps.settings(), search: deps.search }, query, language, signal)
  }
}
