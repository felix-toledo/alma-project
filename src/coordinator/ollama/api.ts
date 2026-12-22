// The server's own HTTP API, as Alma uses it. Every answer is validated with Zod; every call counts as activity for the idle stop (D6).
import { z } from 'zod'
import { ollamaOrigin } from '../../shared/ollama/constants'
import { type OllamaModelView, toolSupport } from '../../shared/ollama/capability'

export class OllamaApiError extends Error {
  constructor(
    readonly kind: 'malformed' | 'http' | 'unreachable',
    detail: string
  ) {
    super(detail)
  }
}

const Tags = z.object({ models: z.array(z.object({ name: z.string().min(1), size: z.number().nonnegative() })) })
const Version = z.object({ version: z.string() })

export interface OllamaApi {
  /** The installed models with the tool support and the context the server reports for each. */
  models(signal: AbortSignal): Promise<OllamaModelView[]>
  show(model: string, signal: AbortSignal): Promise<unknown>
  version(signal: AbortSignal): Promise<string>
  remove(model: string, signal: AbortSignal): Promise<void>
}

export function createOllamaApi(deps: { fetch: typeof fetch; touch(): void }): OllamaApi {
  const call = async (path: string, init: RequestInit & { signal: AbortSignal }): Promise<Response> => {
    deps.touch()
    let response: Response
    try {
      response = await deps.fetch(`${ollamaOrigin()}${path}`, init)
    } catch (error) {
      if (init.signal.aborted) throw error
      throw new OllamaApiError('unreachable', String(error))
    }
    deps.touch()
    if (!response.ok) throw new OllamaApiError('http', `${path} answered ${response.status}`)
    return response
  }
  const json = async <T>(response: Response, schema: z.ZodType<T>): Promise<T> => {
    const parsed = schema.safeParse(await response.json().catch(() => undefined))
    if (!parsed.success) throw new OllamaApiError('malformed', 'unexpected answer')
    return parsed.data
  }
  const post = (path: string, body: unknown, signal: AbortSignal, method = 'POST'): Promise<Response> =>
    call(path, { method, signal, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })

  const show = async (model: string, signal: AbortSignal): Promise<unknown> => (await post('/api/show', { model }, signal)).json().catch(() => undefined)

  return {
    show,
    async models(signal) {
      const { models } = await json(await call('/api/tags', { signal }), Tags)
      return Promise.all(
        models.map(async (m) => {
          // metadata that cannot be read is `unknown`, never a failure of the whole list (BR-10)
          const info = await show(m.name, signal).catch(() => undefined)
          const maxContext = contextOf(info)
          return { name: m.name, sizeBytes: m.size, tools: toolSupport(info), ...(maxContext ? { maxContext } : {}) }
        })
      )
    },
    async version(signal) {
      return (await json(await call('/api/version', { signal }), Version)).version
    },
    async remove(model, signal) {
      await post('/api/delete', { model }, signal, 'DELETE')
    }
  }
}

/** The model's own maximum, from `model_info['<architecture>.context_length']`. */
function contextOf(info: unknown): number | undefined {
  const modelInfo = (info as { model_info?: unknown } | null | undefined)?.model_info
  if (typeof modelInfo !== 'object' || modelInfo === null) return undefined
  for (const [key, value] of Object.entries(modelInfo)) if (key.endsWith('.context_length') && typeof value === 'number' && Number.isInteger(value) && value > 0) return value
  return undefined
}
