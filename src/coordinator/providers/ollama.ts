// The provider for the model server Alma hosts (spec 061 BR-6): a thin decorator over the OpenAI-compatible client.
// It starts the server on demand, checks that the model is installed and fails with a pointer to Settings; it never installs anything.
import type { Language } from '../../shared/i18n/language'
import { translate } from '../../shared/i18n/messages'
import { ollamaBaseUrl } from '../../shared/ollama/constants'
import type { OllamaModelView } from '../../shared/ollama/capability'
import { contextNotice } from '../../shared/ollama/context'
import { isCloudModel } from '../../shared/ollama/model-name'
import { pickEmptyModel } from '../../shared/ollama/models'
import type { OllamaSettings } from '../../shared/ollama/settings'
import { ProviderConfigError, type Provider, type ReviewVerdict, type TurnRequest, type TurnResult } from './types'
import { OLLAMA, XaiProvider } from './xai'

/** What the provider needs from the server; `OllamaServer` is the real one and the tests pass a plain object. */
export interface LocalServerPort {
  /** Starts a stopped server on demand (AC-4.3); throws a `ProviderConfigError` with the plain message when it cannot. */
  ensureRunning(options: { model: string; signal: AbortSignal }): Promise<void>
  api(): { models(signal: AbortSignal): Promise<OllamaModelView[]> }
  settings(): OllamaSettings
  /** The context length the running server was started with. */
  contextTokens(): number | null
  /** An agent run is going: the idle stop waits for the returned function. */
  beginRun(): () => void
  touch(): void
}

type Inner = Pick<Provider, 'streamTurn' | 'review' | 'listModels'>

/** The program treats a name with no tag as `:latest`. */
const withTag = (name: string): string => (name.includes(':') ? name : `${name}:latest`)

export class OllamaProvider implements Provider {
  readonly id = 'ollama' as const
  private readonly inner: Inner

  constructor(
    private readonly server: LocalServerPort,
    private readonly language: Language,
    inner?: Inner
  ) {
    this.inner =
      inner ??
      new XaiProvider('', ollamaBaseUrl(), OLLAMA, language, (input, init) => {
        server.touch()
        return fetch(input, init)
      })
  }

  /** The steps both a turn and a review share: the run is counted, the server is up and the model is a local, installed one. */
  private async prepare(model: string, signal: AbortSignal): Promise<{ picked: string; view: OllamaModelView | undefined }> {
    await this.server.ensureRunning({ model, signal })
    const installed = await this.server.api().models(signal)
    const picked = this.resolve(model, installed)
    return { picked, view: installed.find((m) => m.name === picked) }
  }

  async streamTurn(request: TurnRequest): Promise<TurnResult> {
    const end = this.server.beginRun()
    try {
      const { picked, view } = await this.prepare(request.model, request.signal)
      // BR-10: a model that is not reported able to use tools, or whose support is unknown, runs text-only and says so
      const textOnly = view?.tools !== 'able' && request.tools.length > 0
      const result = await this.inner.streamTurn({ ...request, model: picked, ...(textOnly ? { tools: [] } : {}) })
      const notices = [
        textOnly ? translate(this.language, 'settings.ollama.notice.noTools') : '',
        this.nearContextLimit(result, view) ? translate(this.language, 'settings.ollama.notice.context') : ''
      ].filter(Boolean)
      return notices.length ? { ...result, notice: notices.join('\n') } : result
    } finally {
      end()
    }
  }

  async review(request: { model: string; system: string; prompt: string; signal: AbortSignal }): Promise<ReviewVerdict> {
    const end = this.server.beginRun()
    try {
      const { picked } = await this.prepare(request.model, request.signal)
      return await this.inner.review({ ...request, model: picked })
    } finally {
      end()
    }
  }

  async listModels(): Promise<string[]> {
    return (await this.server.api().models(AbortSignal.timeout(10_000))).map((m) => m.name)
  }

  /** BR-16: the server's context was set at start; a model with a smaller maximum caps it. */
  private nearContextLimit(result: TurnResult, view: OllamaModelView | undefined): boolean {
    const started = this.server.contextTokens()
    if (!started || !result.usage) return false
    const effective = Math.min(started, view?.maxContext ?? started)
    return contextNotice(result.usage.inputTokens, effective)
  }

  /** The model of the profile, or the one an empty field means (AC-4.5); a missing one names itself (AC-4.4). */
  private resolve(requested: string, installed: OllamaModelView[]): string {
    if (!requested.trim()) {
      const picked = pickEmptyModel({ defaultModel: this.server.settings().defaultModel, installed })
      if (!picked) throw new ProviderConfigError(translate(this.language, 'settings.ollama.error.noModel'))
      if (isCloudModel(picked)) throw new ProviderConfigError(translate(this.language, 'settings.ollama.error.cloudModel', { model: picked }))
      return picked
    }
    if (isCloudModel(requested)) throw new ProviderConfigError(translate(this.language, 'settings.ollama.error.cloudModel', { model: requested.trim() }))
    const found = installed.find((m) => withTag(m.name) === withTag(requested.trim()))
    if (!found) throw new ProviderConfigError(translate(this.language, 'settings.ollama.error.modelMissing', { model: requested.trim() }))
    return found.name
  }
}
