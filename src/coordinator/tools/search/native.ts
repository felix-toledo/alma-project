import Anthropic from '@anthropic-ai/sdk'
import { DEFAULT_CLAUDE_MODEL } from '../../../shared/defaults'
import { costOf } from '../../../shared/company'
import { failureKind } from '../../../shared/search/rules'
import { mapFields } from './text'
import type { SearchResult, Step } from './types'

/** Anthropic bills USD 10 per 1,000 searches, plus the tokens of the side request (platform.claude.com, checked 2026-11-28). */
export const NATIVE_SEARCH_USD = 0.01

/** The shapes in the response that matter: the search results block, or the error object that comes with HTTP 200. */
interface ResultBlock {
  type: string
  content?: unknown
}

function readBlocks(content: unknown): { results: SearchResult[] } | { apiError: string } | undefined {
  const blocks = (Array.isArray(content) ? content : []) as ResultBlock[]
  const block = blocks.find((b) => b?.type === 'web_search_tool_result')
  if (!block) return undefined
  if (Array.isArray(block.content)) return { results: mapFields(block.content, { title: 'title', url: 'url', snippet: 'snippet' }, Infinity) }
  const code = (block.content as { error_code?: unknown } | undefined)?.error_code
  return { apiError: typeof code === 'string' ? code : 'unknown' }
}

/**
 * Anthropic's server-side web search as a chain step: one separate Messages request, never part of the agent's own turn (BR-4).
 * It uses the model an Anthropic agent with an empty model field uses (plan §9 item 4).
 */
export const anthropicStep = (key: string): Step => ({
  id: 'native-anthropic',
  brand: 'Anthropic',
  // Kept so a rejected key rests until it is replaced; the notice is for the search keys only.
  key: key || 'environment',
  paid: true,
  emptyEndsChain: true,
  async run(query, { max, signal, timeoutMs }) {
    try {
      const client = key ? new Anthropic({ apiKey: key }) : new Anthropic()
      const message = await client.messages.create(
        {
          model: DEFAULT_CLAUDE_MODEL,
          max_tokens: 1024,
          messages: [{ role: 'user', content: `Search the web for: ${query}` }],
          // `direct`: the default would run the search inside code execution, which costs more and is not ZDR-eligible.
          tools: [{ type: 'web_search_20260209', name: 'web_search', max_uses: 1, allowed_callers: ['direct'] }],
          tool_choice: { type: 'tool', name: 'web_search' }
        },
        { signal, timeout: timeoutMs }
      )
      // The side request's tokens are billed whatever the answer; the search fee only when a search ran.
      const { input_tokens, output_tokens, cache_read_input_tokens, cache_creation_input_tokens } = message.usage
      const tokens = costOf(
        'anthropic',
        {
          inputTokens: input_tokens + (cache_creation_input_tokens ?? 0) + (cache_read_input_tokens ?? 0),
          outputTokens: output_tokens,
          cacheReadTokens: cache_read_input_tokens ?? 0
        },
        DEFAULT_CLAUDE_MODEL
      )
      const read = readBlocks(message.content)
      if (!read) return { kind: 'failed', failure: failureKind({ malformed: true }), usd: tokens }
      if ('apiError' in read) return { kind: 'failed', failure: failureKind({ status: 200, apiError: read.apiError }), usd: tokens }
      if (!read.results.length) return { kind: 'empty', usd: NATIVE_SEARCH_USD + tokens }
      return { kind: 'results', results: read.results.slice(0, max), usd: NATIVE_SEARCH_USD + tokens }
    } catch (error) {
      if (signal.aborted) throw error
      const status = (error as { status?: unknown }).status
      if (typeof status === 'number') return { kind: 'failed', failure: failureKind({ status }), status }
      return { kind: 'failed', failure: failureKind({ threw: /timeout/i.test((error as Error).name) ? 'timeout' : 'network' }) }
    }
  }
})
