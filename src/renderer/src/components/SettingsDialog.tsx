import { useEffect, useMemo, useRef, useState } from 'react'
import { planSeeModelSave, planSeeProvider } from '../../../shared/attach/readers'
import { BUILTIN_TOOLS, CLAUDE_MODELS, looksLikeApiKey, PROVIDER_NAMES, READ_ONLY_TOOLS } from '../../../shared/defaults'
import { hasSeeRule, SEE_PROVIDERS, seeCandidates } from '../../../shared/images/models'
import { resolveVision } from '../../../shared/images/vision'
import { CHROME_MCP, withChromePreset } from '../../../shared/browser/chrome-preset'
import { importMcpJson } from '../../../shared/mcp-import'
import { OAUTH_FIXED_PORT, loopbackRedirectUrl } from '../../../shared/oauth'
import { ECONOMY_MODELS } from '../../../shared/dream/model'
import { followupRow, type FollowupView } from '../../../shared/followup/tool'
import type { DreamFailure } from '../../../shared/dream/schedule'
import { acceptDreamPatch, DREAM_CAP, type DreamStatusView } from '../../../shared/dream/settings'
import { acceptRecommendationPatch } from '../../../shared/recommendation/settings'
import { acceptInitiativePatch, INITIATIVE_BOUNDS, INITIATIVE_CHANNELS, INITIATIVE_SOURCES, type InitiativeSettings } from '../../../shared/initiative/settings'
import type { InitiativeStatusView } from '../../../shared/initiative/status'
import { KEYED_PROVIDERS, NATIVE_PRICE_PER_1000_USD, testVerdict, type KeyedProvider } from '../../../shared/search/rules'
import { acceptSearchPatch } from '../../../shared/search/settings'
import { formatDateTime, formatUsd } from '../../../shared/i18n/format'
import { isMessageKey } from '../../../shared/i18n/messages'
import type {
  AgentProfile,
  Effort,
  ImageProviderId,
  InstagramStatus,
  Language,
  McpServerConfig,
  McpLoginView,
  McpServerStatus,
  CloudProviderId,
  ProviderId,
  PublicSettings,
  SearchTestResult,
  SecretProviderId,
  TelegramSettings,
  TelegramStatus,
  VoiceSettings,
  WhatsAppSettings,
  WhatsAppStatus
} from '../../../shared/types'
import { useLanguage, useT, type T } from '../i18n/useT'
import { enrollmentPhrases, kokoroVoices, windowsVoices } from '../../../shared/voices'
import { recordFor } from '../voice/audio'
import { onEvent, request } from '../lib/coordinator'
import { ContactsCard } from './ContactsCard'
import { OllamaCard } from './OllamaCard'
import type { OllamaModelView } from '../../../shared/ollama/capability'
import { agentModelWarning } from '../../../shared/ollama/view'
import { approvalModes, toolLabel } from '../lib/format'
import { Copy, Loader2, LogIn, LogOut, Play, Plus, RefreshCw, Trash2, X } from 'lucide-react'
import { isComplete, MAIL_ACCOUNT_LIMIT } from '../../../shared/mail/accounts'
import { mailHelpAfterTest, mailProviderOf } from '../../../shared/mail/presets'
import { MailAccountForm } from './MailAccountForm'
import { AmbienceSettings } from '../umbra/AmbienceControls'
import { PerformanceSettings } from './PerformanceSettings'
import { RobotSettings } from '../robot/RobotSettings'
import { SeeProviderDialog } from './AttachDialogs'
import { Icon } from '../umbra/Icon'
import { TeamsSettings } from '../companies/TeamsSettings'
import { BrowserSettings } from './BrowserSettings'
import { InstructionsSettings } from './InstructionsSettings'
import { McpCatalogView } from './McpCatalogView'
import { ProfileSkills, SkillsSettings } from './SkillsSettings'
import { CalendarsSettings } from './CalendarsSettings'
import { MusicSettings } from './MusicSettings'
import { HomeSettings } from '../home/HomeSettings'
import { RemoteSettings } from '../remote/RemoteSettings'

interface Props {
  settings: PublicSettings
  mcp: McpServerStatus[]
  telegram: TelegramStatus
  whatsapp: WhatsAppStatus
  onChange(patch: Partial<PublicSettings>): Promise<void>
  onSettingsReplaced(settings: PublicSettings): void
  onClose(): void
  /** Tab to open on (e.g. Equipos from the Empresas view). */
  initialTab?: Tab
  /** Reopens the first-run welcome with the current values (spec 042 AC-1.5). */
  onReopenOnboarding?(): void
}

export type Tab = 'providers' | 'agents' | 'teams' | 'approvals' | 'images' | 'telegram' | 'whatsapp' | 'email' | 'voice' | 'instagram' | 'browser' | 'mcp' | 'home' | 'remote' | 'general' | 'ambience' | 'instructions' | 'skills' | 'calendars' | 'music' | 'performance'
const TABS: Tab[] = ['providers', 'agents', 'teams', 'approvals', 'telegram', 'whatsapp', 'email', 'voice', 'images', 'instagram', 'browser', 'home', 'remote', 'mcp', 'instructions', 'skills', 'calendars', 'music', 'general', 'ambience', 'performance']
const EFFORTS: Effort[] = ['low', 'medium', 'high', 'xhigh', 'max']

export function SettingsDialog(props: Props): React.JSX.Element {
  const t = useT()
  const [tab, setTab] = useState<Tab>(props.initialTab ?? 'providers')
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') props.onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [props])

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && props.onClose()}>
      <div className="modal" role="dialog" aria-label={t('common.settings')}>
        <header className="modal-header">
          <h2>{t('common.settings')}</h2>
          <button className="icon-button" onClick={props.onClose} title={t('common.close')}>
            <Icon icon={X} size="sm" />
          </button>
        </header>
        <div className="modal-body">
          <nav className="tabs">
            {TABS.map((id) => (
              <button key={id} className={tab === id ? 'active' : ''} onClick={() => setTab(id)}>
                {t(`settings.tab.${id}`)}
              </button>
            ))}
          </nav>
          <section className="tab-content">
            {tab === 'providers' && <ProvidersTab {...props} />}
            {tab === 'agents' && <AgentsTab {...props} />}
            {tab === 'teams' && <TeamsSettings settings={props.settings} onChange={props.onChange} onSettingsReplaced={props.onSettingsReplaced} />}
            {tab === 'approvals' && <ApprovalsTab {...props} />}
            {tab === 'home' && <HomeSettings settings={props.settings} onChange={props.onChange} onSettingsReplaced={props.onSettingsReplaced} onOpenImages={() => setTab('images')} />}
            {tab === 'remote' && <RemoteSettings settings={props.settings} onChange={props.onChange} onSettingsReplaced={props.onSettingsReplaced} />}
            {tab === 'mcp' && <McpTab {...props} />}
            {tab === 'images' && <ImagesTab {...props} />}
            {tab === 'telegram' && <TelegramTab {...props} />}
            {tab === 'whatsapp' && <WhatsAppTab {...props} />}
            {tab === 'email' && <EmailTab {...props} />}
            {tab === 'voice' && <VoiceTab {...props} />}
            {tab === 'instagram' && <InstagramTab {...props} />}
            {tab === 'browser' && <BrowserSettings settings={props.settings} onChange={props.onChange} />}
            {tab === 'instructions' && <InstructionsSettings settings={props.settings} onChange={props.onChange} />}
            {tab === 'skills' && <SkillsSettings settings={props.settings} />}
            {tab === 'calendars' && <CalendarsSettings settings={props.settings} />}
            {tab === 'music' && <MusicSettings />}
            {tab === 'general' && <GeneralTab {...props} />}
            {tab === 'performance' && <PerformanceSettings />}
            {tab === 'ambience' && (
              <>
                <AmbienceSettings />
                <RobotSettings />
              </>
            )}
          </section>
        </div>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------

type ModelSource = ProviderId | `image-${ImageProviderId}`

function fetchModels(source: ModelSource): Promise<string[]> {
  if (source.startsWith('image-')) return request({ method: 'images.models', provider: source.slice(6) as ImageProviderId })
  return request({ method: 'models.list', provider: source as ProviderId })
}

function useModels(source: ModelSource): { models: string[]; error: string; load(): void; loading: boolean } {
  const [models, setModels] = useState<string[]>(source === 'anthropic' ? CLAUDE_MODELS : [])
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const load = (): void => {
    setLoading(true)
    setError('')
    fetchModels(source)
      .then((ids) => setModels(ids))
      .catch((e: Error) => setError(e.message))
      .finally(() => setLoading(false))
  }
  return { models, error, load, loading }
}

/** Providers with models; the other secrets (Telegram, ElevenLabs, mail) live in their own tabs. */
type ModelProviderId = Exclude<SecretProviderId, 'telegram' | 'elevenlabs' | 'email' | KeyedProvider>

const PROVIDER_INFO: Record<ModelProviderId, { envVar: string; source: ModelSource }> = {
  anthropic: { envVar: 'ANTHROPIC_API_KEY', source: 'anthropic' },
  xai: { envVar: 'XAI_API_KEY', source: 'xai' },
  deepseek: { envVar: 'DEEPSEEK_API_KEY', source: 'deepseek' },
  vercel: { envVar: 'AI_GATEWAY_API_KEY', source: 'vercel' },
  meta: { envVar: 'META_API_KEY', source: 'meta' },
  openai: { envVar: 'OPENAI_API_KEY', source: 'image-openai' }
}

const CHAT_PROVIDERS = ['meta', 'anthropic', 'xai', 'deepseek', 'vercel'] as const

/** The provider choices of the agent and reviewer selects. */
function ProviderOptions({ local = false }: { local?: boolean }): React.JSX.Element {
  const t = useT()
  return (
    <>
      {(local ? [...CHAT_PROVIDERS, 'ollama' as const] : CHAT_PROVIDERS).map((provider) => (
        <option key={provider} value={provider}>
          {t(`providers.option.${provider}`)}
        </option>
      ))}
    </>
  )
}

/** What an empty model field means for providers that have a default (the agent's field, and the reviewer's placeholder). */
function emptyModelHint(provider: ProviderId, t: T, key: 'agents' | 'approvals'): string {
  if (provider === 'ollama') return t('agents.modelHint.ollama')
  return provider === 'anthropic' ? '' : t(`${key}.modelHint.${provider}`)
}

function ProviderCard({ provider, settings, onSettingsReplaced }: { provider: ModelProviderId } & Props): React.JSX.Element {
  const t = useT()
  const info = settings.providers[provider]
  const [key, setKey] = useState('')
  const [baseUrl, setBaseUrl] = useState(settings.providers.xai.baseUrl)
  const { envVar, source } = PROVIDER_INFO[provider]
  const name = t(`providers.name.${provider}`)
  const { models, error, load, loading } = useModels(source)
  const [tested, setTested] = useState(false)

  const saveKey = async (value: string): Promise<void> => {
    onSettingsReplaced(await window.desktop.settings.setApiKey(provider, value))
    setKey('')
  }

  return (
    <div className="card">
      <div className="row space">
        <h3>{name}</h3>
        <span className={`badge ${info.hasKey || info.fromEnv ? 'ok' : 'warn'}`}>
          {info.hasKey ? t('providers.keySaved') : info.fromEnv ? t('providers.usesEnv', { envVar }) : t('providers.notSet')}
        </span>
      </div>
      <div className="row">
        <input
          type="password"
          placeholder={info.hasKey ? t('providers.replaceKey') : t('providers.pasteKey')}
          value={key}
          onChange={(e) => setKey(e.target.value)}
          className="grow"
        />
        <button className="primary" disabled={!key.trim()} onClick={() => void saveKey(key)}>
          {t('common.save')}
        </button>
        {info.hasKey && (
          <button className="ghost" onClick={() => void saveKey('')}>
            {t('common.delete')}
          </button>
        )}
      </div>
      {provider === 'xai' && (
        <label className="field">
          <span>{t('providers.baseUrl')}</span>
          <div className="row">
            <input value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} className="grow" />
            <button
              className="ghost"
              disabled={baseUrl === settings.providers.xai.baseUrl}
              onClick={() =>
                void window.desktop.settings
                  .update({ providers: { ...settings.providers, xai: { ...settings.providers.xai, baseUrl } } })
                  .then(onSettingsReplaced)
              }
            >
              {t('providers.saveUrl')}
            </button>
          </div>
        </label>
      )}
      <div className="row">
        <button
          className="ghost small"
          disabled={loading}
          onClick={() => {
            setTested(true)
            load()
          }}
        >
          {loading ? t('providers.testing') : t('providers.test')}
        </button>
        {tested && !loading && (error ? <span className="text-danger small">{error}</span> : <span className="text-ok small">{t('providers.connected', { count: models.length })}</span>)}
      </div>
      {provider === 'vercel' && (
        <p className="muted small">
          {t('providers.vercelHint.before')} <code>npx vercel@latest ai-gateway setup</code> {t('providers.vercelHint.after')}
        </p>
      )}
      <p className="muted small">{t('providers.keyNote')}</p>
    </div>
  )
}

function ProvidersTab(props: Props): React.JSX.Element {
  return (
    <>
      <ProviderCard provider="anthropic" {...props} />
      <ProviderCard provider="xai" {...props} />
      <ProviderCard provider="deepseek" {...props} />
      <ProviderCard provider="vercel" {...props} />
      <ProviderCard provider="meta" {...props} />
      <ProviderCard provider="openai" {...props} />
      <OllamaCard settings={props.settings} />
      <SearchCard {...props} />
    </>
  )
}

/** Where each service hands out a key (plan §10, checked 2026-11-28). */
const SEARCH_SERVICES: Record<KeyedProvider, { name: string; keyUrl: string }> = {
  tavily: { name: 'Tavily', keyUrl: 'https://app.tavily.com' },
  brave: { name: 'Brave', keyUrl: 'https://api-dashboard.search.brave.com' }
}

/** Web search (spec 044): one section, one key per service, and the opt-in provider-native search with its monthly cap. */
function SearchCard({ settings, onChange, onSettingsReplaced }: Pick<Props, 'settings' | 'onChange' | 'onSettingsReplaced'>): React.JSX.Element {
  const t = useT()
  const language = useLanguage()
  const [provider, setProvider] = useState<KeyedProvider>('tavily')
  const [key, setKey] = useState('')
  const [testing, setTesting] = useState(false)
  const [verdict, setVerdict] = useState<ReturnType<typeof testVerdict> | null>(null)
  const [draft, setDraft] = useState(String(settings.search.native.capUsd))
  const [invalid, setInvalid] = useState(false)
  const info = settings.providers[provider]
  useEffect(() => setDraft(String(settings.search.native.capUsd)), [settings.search.native.capUsd])
  useEffect(() => setVerdict(null), [provider, info.hasKey])

  const saveKey = async (value: string): Promise<void> => {
    onSettingsReplaced(await window.desktop.settings.setApiKey(provider, value))
    setKey('')
  }
  const test = (): void => {
    setTesting(true)
    setVerdict(null)
    request<SearchTestResult>({ method: 'search.test', provider })
      .then((result) => setVerdict(testVerdict(result)))
      .catch(() => setVerdict('offline'))
      .finally(() => setTesting(false))
  }
  const saveCap = (): void => {
    const value = Number(draft)
    const next = acceptSearchPatch(settings.search, { native: { capUsd: value } })
    setInvalid(next.native.capUsd !== value)
    if (next.native.capUsd !== value) setDraft(String(settings.search.native.capUsd))
    else if (value !== settings.search.native.capUsd) void onChange({ search: next })
  }
  return (
    <div className="card">
      <div className="row space">
        <h3>{t('settings.search.title')}</h3>
        <span className={`badge ${info.hasKey ? 'ok' : 'warn'}`}>{info.hasKey ? t('providers.keySaved') : t('providers.notSet')}</span>
      </div>
      <p className="muted small">{t('settings.search.about')}</p>
      <label className="field">
        <span>{t('settings.search.provider')}</span>
        <select className="touch-target" value={provider} onChange={(e) => setProvider(e.target.value as KeyedProvider)}>
          {KEYED_PROVIDERS.map((id) => (
            <option key={id} value={id}>
              {SEARCH_SERVICES[id].name}
              {settings.providers[id].hasKey ? '' : ` · ${t('providers.notSet')}`}
            </option>
          ))}
        </select>
      </label>
      <div className="row">
        <input
          type="password"
          placeholder={info.hasKey ? t('providers.replaceKey') : t('providers.pasteKey')}
          value={key}
          onChange={(e) => setKey(e.target.value)}
          className="grow"
        />
        <button className="primary" disabled={!key.trim()} onClick={() => void saveKey(key)}>
          {t('common.save')}
        </button>
        {info.hasKey && (
          <button className="ghost" onClick={() => void saveKey('')}>
            {t('common.delete')}
          </button>
        )}
      </div>
      <div className="row">
        <button className="ghost small" disabled={!info.hasKey || testing} onClick={test}>
          {testing ? t('providers.testing') : t('settings.search.test')}
        </button>
        {verdict && <span className={`${verdict === 'ok' ? 'text-ok' : 'text-danger'} small`} role="status">{t(`settings.search.test.${verdict}`)}</span>}
        <a className="small" href={SEARCH_SERVICES[provider].keyUrl} target="_blank" rel="noreferrer">
          {t('settings.search.getKey')}
        </a>
      </div>
      <label className="check touch-target">
        <input type="checkbox" checked={settings.search.native.enabled} onChange={(e) => void onChange({ search: { native: { ...settings.search.native, enabled: e.target.checked } } })} />
        {t('settings.search.native')}
      </label>
      <p className="muted small">{t('settings.search.nativeHint', { price: `${formatUsd(language, NATIVE_PRICE_PER_1000_USD)} / 1000` })}</p>
      {settings.search.native.enabled && (
        <>
          <label className="field">
            <span>{t('settings.search.cap')}</span>
            <input
              type="number"
              className="touch-target"
              min={0.01}
              step={0.01}
              value={draft}
              aria-invalid={invalid}
              onChange={(e) => setDraft(e.target.value)}
              onBlur={saveCap}
              onKeyDown={(e) => {
                if (e.key === 'Enter') saveCap()
              }}
            />
          </label>
          {invalid && <p className="text-danger small" role="alert">{t('settings.search.capInvalid')}</p>}
        </>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------

function newAgent(t: T): AgentProfile {
  return {
    id: `agente-${Math.random().toString(36).slice(2, 8)}`,
    name: t('agents.new.name'),
    description: t('agents.new.description'),
    systemPrompt: t('agents.new.prompt'),
    provider: 'meta',
    model: '',
    effort: 'medium',
    tools: ['read_file', 'list_dir', 'search_files'],
    allowMcp: false,
    canDelegate: false
  }
}

function AgentsTab({ settings, onChange }: Props): React.JSX.Element {
  const t = useT()
  const [selectedId, setSelectedId] = useState(settings.agents[0]?.id ?? '')
  const selected = settings.agents.find((a) => a.id === selectedId) ?? settings.agents[0]
  const [draft, setDraft] = useState<AgentProfile | undefined>(selected)
  useEffect(() => setDraft(selected), [selected])
  const claude = useModels('anthropic')
  const grok = useModels('xai')
  const deepseek = useModels('deepseek')
  const vercel = useModels('vercel')
  const meta = useModels('meta')
  const ollama = useModels('ollama')
  const models = { xai: grok, deepseek, vercel, meta, anthropic: claude, ollama }[draft?.provider ?? 'anthropic']
  const dirty = useMemo(() => JSON.stringify(draft) !== JSON.stringify(selected), [draft, selected])
  const [local, setLocal] = useState<OllamaModelView[]>([])
  const onLocal = draft?.provider === 'ollama'
  useEffect(() => {
    if (!onLocal) return setLocal([])
    void request<OllamaModelView[]>({ method: 'ollama.models' }).then(setLocal).catch(() => setLocal([]))
  }, [onLocal])
  const localWarning = onLocal && draft ? agentModelWarning(draft.model, local, settings.ollama.defaultModel) : null

  const saveAgents = (agents: AgentProfile[]): Promise<void> => onChange({ agents })
  const set = <K extends keyof AgentProfile>(key: K, value: AgentProfile[K]): void => setDraft((d) => (d ? { ...d, [key]: value } : d))

  if (!draft) return <p>{t('agents.none')}</p>
  return (
    <>
    <label className="field">
      <span>{t('agents.default')}</span>
      <select value={settings.defaultAgentId} onChange={(e) => void onChange({ defaultAgentId: e.target.value })}>
        {settings.agents.filter((a) => !a.companyId).map((a) => (
          <option key={a.id} value={a.id}>
            {a.name} · {PROVIDER_NAMES[a.provider]}
          </option>
        ))}
      </select>
    </label>
    <div className="split">
      <div className="split-list">
        {settings.agents.filter((a) => !a.companyId).map((agent) => (
          <button key={agent.id} className={agent.id === selected?.id ? 'active' : ''} onClick={() => setSelectedId(agent.id)}>
            <span className="ellipsis">{agent.name}</span>
            <span className="muted small">
              {PROVIDER_NAMES[agent.provider]}
              {agent.id === settings.defaultAgentId ? ` · ${t('agents.defaultMark')}` : ''}
            </span>
          </button>
        ))}
        <button
          className="ghost"
          onClick={() => {
            const agent = newAgent(t)
            void saveAgents([...settings.agents, agent]).then(() => setSelectedId(agent.id))
          }}
        >
          {t('agents.add')}
        </button>
      </div>

      <div className="split-detail">
        <label className="field">
          <span>{t('common.name')}</span>
          <input value={draft.name} onChange={(e) => set('name', e.target.value)} />
        </label>
        <label className="field">
          <span>{t('agents.description')}</span>
          <input value={draft.description} onChange={(e) => set('description', e.target.value)} />
        </label>
        <div className="row">
          <label className="field">
            <span>{t('agents.provider')}</span>
            <select
              value={draft.provider}
              onChange={(e) => {
                const provider = e.target.value as ProviderId
                setDraft({ ...draft, provider, model: provider === 'anthropic' ? CLAUDE_MODELS[0] : '' })
              }}
            >
              <ProviderOptions local />
            </select>
          </label>
          <label className="field grow">
            <span>{t('model.label')} {emptyModelHint(draft.provider, t, 'agents')}</span>
            <div className="row">
              <input list={`models-${draft.provider}`} value={draft.model} onChange={(e) => set('model', e.target.value)} className="grow" />
              <button className="ghost small" onClick={models.load} disabled={models.loading} title={t('agents.fetchModels')}>
                <Icon icon={RefreshCw} size="sm" />
              </button>
            </div>
            <datalist id={`models-${draft.provider}`}>
              {models.models.map((m) => (
                <option key={m} value={m} />
              ))}
            </datalist>
            {models.error && <span className="text-danger small">{models.error}</span>}
            {localWarning && <span className="text-warn small" role="alert">{t(localWarning)}</span>}
          </label>
          <label className="field">
            <span>{t('agents.effort')}</span>
            <select value={draft.effort} onChange={(e) => set('effort', e.target.value as Effort)}>
              {EFFORTS.map((effort) => (
                <option key={effort} value={effort}>
                  {effort}
                </option>
              ))}
            </select>
          </label>
        </div>
        <fieldset className="field">
          <legend>{t('agents.tools')}</legend>
          <div className="checks">
            {BUILTIN_TOOLS.map((tool) => (
              <label key={tool} className="check">
                <input
                  type="checkbox"
                  checked={draft.tools.includes(tool)}
                  onChange={(e) => set('tools', e.target.checked ? [...draft.tools, tool] : draft.tools.filter((t) => t !== tool))}
                />
                {toolLabel(tool, t)}
              </label>
            ))}
            <label className="check">
              <input type="checkbox" checked={draft.allowMcp} onChange={(e) => set('allowMcp', e.target.checked)} />
              {t('settings.tab.mcp')}
            </label>
            <label className="check">
              <input type="checkbox" checked={draft.canDelegate} onChange={(e) => set('canDelegate', e.target.checked)} />
              {t('agents.canDelegate')}
            </label>
          </div>
        </fieldset>
        <ProfileSkills value={draft.skills} onChange={(next) => set('skills', next)} />
        <fieldset className="field">
          <legend>{t('agents.noApproval')}</legend>
          <div className="checks">
            {draft.tools
              .filter((tool) => !READ_ONLY_TOOLS.includes(tool) && tool !== 'instagram_publish')
              .map((tool) => (
                <label key={tool} className="check">
                  <input
                    type="checkbox"
                    checked={(draft.autoApproveTools ?? []).includes(tool)}
                    onChange={(e) =>
                      set(
                        'autoApproveTools',
                        e.target.checked
                          ? [...(draft.autoApproveTools ?? []), tool]
                          : (draft.autoApproveTools ?? []).filter((t) => t !== tool)
                      )
                    }
                  />
                  {toolLabel(tool, t)}
                </label>
              ))}
          </div>
        </fieldset>
        <label className="field">
          <span>{t('agents.instructions')}</span>
          <textarea rows={8} value={draft.systemPrompt} onChange={(e) => set('systemPrompt', e.target.value)} />
        </label>
        <div className="row">
          <button
            className="primary"
            disabled={!dirty}
            onClick={() => void saveAgents(settings.agents.map((a) => (a.id === draft.id ? draft : a)))}
          >
            {t('agents.saveChanges')}
          </button>
          <button className="ghost" disabled={!dirty} onClick={() => setDraft(selected)}>
            {t('agents.discard')}
          </button>
          <span className="grow" />
          {draft.id !== settings.defaultAgentId && (
            <button className="ghost" onClick={() => void onChange({ defaultAgentId: draft.id })}>
              {t('agents.makeDefault')}
            </button>
          )}
          <button
            className="danger"
            disabled={settings.agents.length <= 1 || draft.id === settings.defaultAgentId}
            title={draft.id === settings.defaultAgentId ? t('agents.cannotDelete') : undefined}
            onClick={() => {
              if (confirm(t('agents.deleteConfirm', { name: draft.name }))) {
                void saveAgents(settings.agents.filter((a) => a.id !== draft.id)).then(() => setSelectedId(settings.agents[0].id))
              }
            }}
          >
            {t('common.delete')}
          </button>
        </div>
      </div>
    </div>
    </>
  )
}

// ---------------------------------------------------------------------------

function ApprovalsTab({ settings, onChange }: Props): React.JSX.Element {
  const t = useT()
  const [review, setReview] = useState(settings.autoReview)
  const reviewModelHint = emptyModelHint(review.provider, t, 'approvals')
  const dirty = JSON.stringify(review) !== JSON.stringify(settings.autoReview)
  return (
    <>
      <div className="card">
        <h3>{t('approvals.mode')}</h3>
        <p className="muted small">{t('approvals.readsNote')}</p>
        {approvalModes(t).map((mode) => (
          <label key={mode.value} className="radio">
            <input
              type="radio"
              name="approval-mode"
              checked={settings.approvalMode === mode.value}
              onChange={() => void onChange({ approvalMode: mode.value })}
            />
            <div>
              <strong>{mode.label}</strong>
              <div className="muted small">{mode.hint}</div>
            </div>
          </label>
        ))}
      </div>

      <div className="card">
        <h3>{t('approvals.autoReview')}</h3>
        <div className="row">
          <label className="field">
            <span>{t('approvals.reviewerProvider')}</span>
            <select value={review.provider} onChange={(e) => setReview({ ...review, provider: e.target.value as CloudProviderId, model: e.target.value === 'anthropic' ? CLAUDE_MODELS[0] : '' })}>
              <ProviderOptions />
            </select>
          </label>
          <label className="field grow">
            <span>{t('model.label')}</span>
            <input list="review-models" value={review.model} placeholder={reviewModelHint} onChange={(e) => setReview({ ...review, model: e.target.value })} />
            <datalist id="review-models">
              {(review.provider === 'anthropic' ? CLAUDE_MODELS : []).map((m) => (
                <option key={m} value={m} />
              ))}
            </datalist>
          </label>
        </div>
        <label className="field">
          <span>{t('approvals.instructions')}</span>
          <textarea rows={7} value={review.instructions} onChange={(e) => setReview({ ...review, instructions: e.target.value })} />
        </label>
        <button className="primary" disabled={!dirty} onClick={() => void onChange({ autoReview: review })}>
          {t('approvals.saveReview')}
        </button>
      </div>

      <div className="card">
        <h3>{t('toolcard.always')}</h3>
        {settings.alwaysAllowTools.length === 0 ? (
          <p className="muted small">{t('approvals.noneAlways')}</p>
        ) : (
          <ul className="plain-list">
            {settings.alwaysAllowTools.map((tool) => (
              <li key={tool} className="row space">
                <span>{toolLabel(tool, t)}</span>
                <button className="ghost small" onClick={() => void onChange({ alwaysAllowTools: settings.alwaysAllowTools.filter((t) => t !== tool) })}>
                  {t('common.remove')}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  )
}

// ---------------------------------------------------------------------------

function parseLines(text: string, separator: RegExp): Record<string, string> {
  const out: Record<string, string> = {}
  for (const line of text.split('\n')) {
    const match = separator.exec(line)
    if (match && line.slice(0, match.index).trim()) out[line.slice(0, match.index).trim()] = line.slice(match.index + match[0].length).trim()
  }
  return out
}

const LOGIN_REASONS = {
  cancelled: 'mcp.login.reason.cancelled',
  denied: 'mcp.login.reason.denied',
  'timed-out': 'mcp.login.reason.timedOut',
  expired: 'mcp.login.reason.expired',
  'registration-rejected': 'mcp.login.reason.registrationRejected',
  'browser-failed': 'mcp.login.reason.browserFailed',
  'port-busy': 'mcp.login.reason.portBusy'
} as const

/** The login controls of one remote server: log in, wait, cancel, log out, and why the last attempt ended. */
function McpLoginRow({ name, status, login }: { name: string; status: McpServerStatus; login: McpLoginView }): React.JSX.Element | null {
  const t = useT()
  const act = (method: 'mcp.login' | 'mcp.logout' | 'mcp.cancelLogin'): void => void request({ method, name })
  const canLogin = status.state === 'needs-login' || login.loggedIn
  if (!login.waiting && !canLogin && !login.reason) return null
  return (
    <div className="mcp-login">
      <div className="row">
        {login.waiting ? (
          <>
            <span className="muted small" role="status" aria-busy="true">
              <Icon icon={Loader2} size="sm" className="spin" /> {t('mcp.loginWaiting')}
            </span>
            <button className="ghost small" onClick={() => act('mcp.cancelLogin')}>
              {t('mcp.loginCancel')}
            </button>
          </>
        ) : (
          <>
            {canLogin && (
              <button className={login.loggedIn || status.state !== 'needs-login' ? 'ghost small' : 'primary small'} onClick={() => act('mcp.login')}>
                <Icon icon={LogIn} size="sm" /> {login.hadLogin ? t('mcp.loginAgain') : t('mcp.login')}
              </button>
            )}
            {login.loggedIn && (
              <button className="ghost small" onClick={() => act('mcp.logout')}>
                <Icon icon={LogOut} size="sm" /> {t('mcp.logout')}
              </button>
            )}
          </>
        )}
      </div>
      {!login.waiting && login.reason && <div className="muted small">{t(LOGIN_REASONS[login.reason])}</div>}
    </div>
  )
}

/**
 * The person's own OAuth app: the two fields, the address to paste into that app and the five steps (spec 051 AC-6.1, AC-6.3, AC-6.5).
 * Closed unless the service refused to register Alma. A saved secret arrives masked and is sent back untouched.
 */
function McpAdvanced({ clientId, clientSecret, redirectUrl, open, onCommit }: { clientId: string; clientSecret: string; redirectUrl: string; open: boolean; onCommit(next: { clientId: string; clientSecret: string }): void }): React.JSX.Element {
  const t = useT()
  const [id, setId] = useState(clientId)
  const [secret, setSecret] = useState(clientSecret)
  const commit = (): void => {
    if (id !== clientId || secret !== clientSecret) onCommit({ clientId: id.trim(), clientSecret: secret })
  }
  return (
    <details className="card" open={open}>
      <summary>{t('mcp.advanced')}</summary>
      <h4>{t('mcp.help.title')}</h4>
      <ol className="muted small">
        {(['mcp.help.step1', 'mcp.help.step2', 'mcp.help.step3', 'mcp.help.step4', 'mcp.help.step5'] as const).map((key) => (
          <li key={key}>{t(key)}</li>
        ))}
      </ol>
      <label className="field">
        <span>{t('mcp.redirectUri')}</span>
        <div className="row">
          <input className="mono grow" readOnly value={redirectUrl} />
          <button className="ghost small" onClick={() => void navigator.clipboard.writeText(redirectUrl)}>
            <Icon icon={Copy} size="sm" /> {t('mcp.copy')}
          </button>
        </div>
      </label>
      <label className="field">
        <span>{t('mcp.clientId')}</span>
        <input value={id} onChange={(e) => setId(e.target.value)} onBlur={commit} autoComplete="off" />
      </label>
      <label className="field">
        <span>{t('mcp.clientSecret')}</span>
        <input type="password" value={secret} onChange={(e) => setSecret(e.target.value)} onBlur={commit} autoComplete="off" />
      </label>
    </details>
  )
}

/** Password fields for the env vars (stdio) or headers (http) of a server already added; an empty field keeps the stored value. */
function McpSecrets({ config, onSave }: { config: McpServerConfig; onSave(next: McpServerConfig): void }): React.JSX.Element {
  const t = useT()
  const field = config.type === 'stdio' ? 'env' : 'headers'
  const current = (config.type === 'stdio' ? config.env : config.headers) ?? {}
  const [typed, setTyped] = useState<Record<string, string>>({})
  const [newName, setNewName] = useState('')
  const [newValue, setNewValue] = useState('')
  const save = (): void => {
    const next = { ...current }
    for (const [key, value] of Object.entries(typed)) if (value) next[key] = value
    if (newName.trim() && newValue) next[newName.trim()] = newValue
    onSave({ ...config, [field]: next })
    setTyped({})
    setNewName('')
    setNewValue('')
  }
  return (
    <details className="mcp-secrets">
      <summary>{t('mcp.secrets.title')}</summary>
      {Object.keys(current).map((key) => (
        <label key={key} className="field">
          <span className="mono">{key}</span>
          <input type="password" autoComplete="off" value={typed[key] ?? ''} placeholder="••••••••" onChange={(e) => setTyped({ ...typed, [key]: e.target.value })} />
        </label>
      ))}
      <div className="row">
        <input autoComplete="off" value={newName} placeholder={t('mcp.secrets.newName')} onChange={(e) => setNewName(e.target.value)} />
        <input type="password" autoComplete="off" value={newValue} placeholder={t('mcp.secrets.newValue')} onChange={(e) => setNewValue(e.target.value)} />
      </div>
      <button className="primary small" onClick={save}>
        {t('mcp.secrets.save')}
      </button>
    </details>
  )
}

function McpTab({ settings, mcp, onChange }: Props): React.JSX.Element {
  const t = useT()
  const [adding, setAdding] = useState(false)
  const [form, setForm] = useState({ name: '', type: 'stdio' as 'stdio' | 'http', command: '', args: '', env: '', url: '', headers: '', tools: '', clientId: '', clientSecret: '' })
  const [json, setJson] = useState('')
  const [jsonError, setJsonError] = useState('')
  const servers = Object.entries(settings.mcpServers)
  const save = (mcpServers: Record<string, McpServerConfig>): Promise<void> => onChange({ mcpServers })

  const addServer = (): void => {
    const name = form.name.trim().replace(/\s+/g, '-')
    if (!name) return
    const tools = form.tools.split(/[\s,]+/).filter(Boolean)
    const config: McpServerConfig =
      form.type === 'stdio'
        ? {
            type: 'stdio',
            command: form.command.trim(),
            args: form.args.split('\n').map((a) => a.trim()).filter(Boolean),
            env: parseLines(form.env, /=/),
            enabled: true,
            tools
          }
        : {
            type: 'http',
            url: form.url.trim(),
            headers: parseLines(form.headers, /:/),
            enabled: true,
            tools,
            ...(form.clientId.trim() ? { clientId: form.clientId.trim(), ...(form.clientSecret ? { clientSecret: form.clientSecret } : {}) } : {})
          }
    void save({ ...settings.mcpServers, [name]: config }).then(() => {
      setAdding(false)
      setForm({ name: '', type: 'stdio', command: '', args: '', env: '', url: '', headers: '', tools: '', clientId: '', clientSecret: '' })
    })
  }

  return (
    <>
      <McpCatalogView settings={settings} mcp={mcp} />
      <div className="card">
        <div className="row space">
          <h3>{t('mcp.servers')}</h3>
          <button className="ghost small" onClick={() => void request({ method: 'mcp.reconnect' })}>
            <Icon icon={RefreshCw} size="sm" /> {t('mcp.reconnect')}
          </button>
        </div>
        {servers.length === 0 && <p className="muted small">{t('mcp.none')}</p>}
        {!settings.mcpServers[CHROME_MCP] && (
          <div className="row space">
            <p className="muted small">
              <strong>{t('mcp.chrome.name')}</strong>: {t('mcp.chrome.text')}
            </p>
            <button
              className="ghost small"
              onClick={() =>
                void save(withChromePreset(settings.mcpServers))
              }
            >
              {t('mcp.chrome.add')}
            </button>
          </div>
        )}
        {servers.map(([name, config]) => {
          const status = mcp.find((s) => s.name === name)
          return (
            <div key={name} className="mcp-row">
              <div className="row space">
                <div>
                  <strong>{name}</strong>{' '}
                  <span
                    className={`badge ${status?.state === 'connected' ? 'ok' : status?.state === 'error' ? 'danger' : ''}`}
                    style={status?.state === 'needs-login' ? { color: 'var(--warning)' } : undefined}
                  >
                    {status?.state === 'connected'
                      ? t('mcp.tools', { count: status.tools.length })
                      : status?.state === 'needs-login'
                        ? t('mcp.state.needsLogin')
                        : status?.state ?? t('mcp.unknown')}
                  </span>
                  <div className="muted small mono ellipsis">
                    {config.type === 'stdio' ? `${config.command} ${(config.args ?? []).join(' ')}` : config.url}
                  </div>
                </div>
                <div className="row">
                  <label className="check">
                    <input type="checkbox" checked={config.enabled} onChange={(e) => void save({ ...settings.mcpServers, [name]: { ...config, enabled: e.target.checked } })} />
                    {t('mcp.active')}
                  </label>
                  <button
                    className="danger small"
                    onClick={() => {
                      const { [name]: _removed, ...rest } = settings.mcpServers
                      void save(rest)
                    }}
                  >
                    {t('common.remove')}
                  </button>
                </div>
              </div>
              {status?.error && <div className="text-danger small">{status.error}</div>}
              <McpSecrets config={config} onSave={(next) => void save({ ...settings.mcpServers, [name]: next })} />
              {status?.login && <McpLoginRow name={name} status={status} login={status.login} />}
              {config.type === 'http' && !Object.keys(config.headers ?? {}).some((key) => key.toLowerCase() === 'authorization') && (
                <McpAdvanced
                  key={`${name}:${config.clientId ?? ''}:${config.clientSecret ?? ''}`}
                  clientId={config.clientId ?? ''}
                  clientSecret={config.clientSecret ?? ''}
                  redirectUrl={status?.login?.redirectUrl ?? loopbackRedirectUrl(OAUTH_FIXED_PORT)}
                  open={Boolean(status?.login?.needsOwnApp)}
                  onCommit={(own) => void save({ ...settings.mcpServers, [name]: { ...config, clientId: own.clientId || undefined, clientSecret: own.clientSecret || undefined } })}
                />
              )}
              {status?.state === 'connected' && status.tools.length > 0 && (
                <div className="muted small">{status.tools.map((t) => t.name).join(', ')}</div>
              )}
            </div>
          )
        })}
      </div>

      {adding ? (
        <div className="card">
          <h3>{t('mcp.new')}</h3>
          <div className="row">
            <label className="field grow">
              <span>{t('common.name')}</span>
              <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder={t('mcp.nameExample')} />
            </label>
            <label className="field">
              <span>{t('mcp.type')}</span>
              <select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value as 'stdio' | 'http' })}>
                <option value="stdio">{t('mcp.type.stdio')}</option>
                <option value="http">{t('mcp.type.http')}</option>
              </select>
            </label>
          </div>
          {form.type === 'stdio' ? (
            <>
              <label className="field">
                <span>{t('mcp.command')}</span>
                <input value={form.command} onChange={(e) => setForm({ ...form, command: e.target.value })} placeholder={t('mcp.commandExample')} />
              </label>
              <label className="field">
                <span>{t('mcp.args')}</span>
                <textarea rows={3} value={form.args} onChange={(e) => setForm({ ...form, args: e.target.value })} placeholder={t('mcp.argsExample')} />
              </label>
              <label className="field">
                <span>{t('mcp.env')}</span>
                <textarea rows={2} value={form.env} onChange={(e) => setForm({ ...form, env: e.target.value })} />
              </label>
            </>
          ) : (
            <>
              <label className="field">
                <span>{t('mcp.url')}</span>
                <input value={form.url} onChange={(e) => setForm({ ...form, url: e.target.value })} placeholder={t('mcp.urlExample')} />
              </label>
              <label className="field">
                <span>{t('mcp.headers')}</span>
                <textarea rows={2} value={form.headers} onChange={(e) => setForm({ ...form, headers: e.target.value })} />
              </label>
              <McpAdvanced
                clientId={form.clientId}
                clientSecret={form.clientSecret}
                redirectUrl={loopbackRedirectUrl(OAUTH_FIXED_PORT)}
                open={false}
                onCommit={(own) => setForm((f) => ({ ...f, ...own }))}
              />
            </>
          )}
          <label className="field">
            <span>{t('mcp.allowedTools')}</span>
            <textarea rows={2} className="mono" value={form.tools} onChange={(e) => setForm({ ...form, tools: e.target.value })} placeholder={t('mcp.toolsExample')} />
          </label>
          <div className="row">
            <button className="primary" onClick={addServer} disabled={!form.name.trim() || (form.type === 'stdio' ? !form.command.trim() : !form.url.trim())}>
              {t('common.add')}
            </button>
            <button className="ghost" onClick={() => setAdding(false)}>
              {t('common.cancel')}
            </button>
          </div>
        </div>
      ) : (
        <button className="ghost" onClick={() => setAdding(true)}>
          {t('mcp.addServer')}
        </button>
      )}

      <div className="card">
        <h3>{t('mcp.importTitle')}</h3>
        <p className="muted small">{t('mcp.importHint', { format: '{ "mcpServers": { … } }' })}</p>
        <textarea rows={5} className="mono" value={json} onChange={(e) => setJson(e.target.value)} />
        {jsonError && <div className="text-danger small">{jsonError}</div>}
        <button
          className="ghost"
          disabled={!json.trim()}
          onClick={() => {
            try {
              const imported = importMcpJson(json)
              if (Object.keys(imported).length === 0) throw new Error(t('mcp.importEmpty'))
              void save({ ...settings.mcpServers, ...imported })
              setJson('')
              setJsonError('')
            } catch (error) {
              setJsonError((error as Error).message)
            }
          }}
        >
          {t('mcp.import')}
        </button>
      </div>
    </>
  )
}

// ---------------------------------------------------------------------------

function GeneralTab({ settings, onChange, onReopenOnboarding }: Props): React.JSX.Element {
  const t = useT()
  return (
    <>
      {onReopenOnboarding && (
        <div className="card">
          <p className="muted small">{t('settings.general.reopenOnboarding.hint')}</p>
          <button className="ghost" onClick={onReopenOnboarding}>
            {t('settings.general.reopenOnboarding')}
          </button>
        </div>
      )}
      <div className="card">
        <label className="field">
          <span>{t('settings.language.title')}</span>
          <select value={settings.language} onChange={(e) => void onChange({ language: e.target.value as Language })}>
            {(['es', 'en'] as const).map((language) => (
              <option key={language} value={language}>
                {t(`settings.language.${language}`)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="card">
        <h3>{t('general.workspace.title')}</h3>
        <p className="muted small">
          {t('general.workspace.hint')}
        </p>
        <div className="row">
          <input readOnly value={settings.defaultWorkspace || t('general.workspace.none')} className="grow" />
          <button
            className="ghost"
            onClick={async () => {
              const folder = await window.desktop.pickFolder()
              if (folder) await onChange({ defaultWorkspace: folder })
            }}
          >
            {t('general.pick')}
          </button>
        </div>
      </div>
      <div className="card">
        <h3>{t('general.background.title')}</h3>
        <p className="muted small">{t('general.background.hint')}</p>
        <label className="check">
          <input
            type="checkbox"
            checked={settings.background.runInTray}
            onChange={(e) => void onChange({ background: { ...settings.background, runInTray: e.target.checked } })}
          />
          {t('general.background.tray')}
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={settings.background.launchAtLogin}
            onChange={(e) => void onChange({ background: { ...settings.background, launchAtLogin: e.target.checked } })}
          />
          {t('general.background.login')}
        </label>
      </div>
      <div className="card">
        <h3>{t('settings.chat.title')}</h3>
        <p className="muted small">{t('settings.chat.showToolsHint')}</p>
        <label className="check touch-target">
          <input type="checkbox" checked={settings.chat.showToolActivity} onChange={(e) => void onChange({ chat: { showToolActivity: e.target.checked } })} />
          {t('settings.chat.showTools')}
        </label>
      </div>
      <DreamCard settings={settings} onChange={onChange} />
      <InitiativeCard settings={settings} onChange={onChange} />
      <div className="card">
        <h3>{t('recommendation.settings.title')}</h3>
        <label className="check touch-target">
          <input
            type="checkbox"
            checked={settings.recommendations.enabled}
            onChange={(e) => void onChange({ recommendations: acceptRecommendationPatch(settings.recommendations, { enabled: e.target.checked }) })}
          />
          {t('recommendation.settings.switch')}
        </label>
      </div>
      <FollowupList />
      <PrivacyCard settings={settings} onChange={onChange} />
    </>
  )
}

/** The nightly dream (spec 033): the switch, the nightly cap, the model it would use and the status line. */
function DreamCard({ settings, onChange }: Pick<Props, 'settings' | 'onChange'>): React.JSX.Element {
  const t = useT()
  const language = useLanguage()
  const [status, setStatus] = useState<DreamStatusView | null>(null)
  const [draft, setDraft] = useState(String(settings.dream.capUsd))
  const [invalid, setInvalid] = useState(false)
  const usd = (amount: number): string => formatUsd(language, amount)
  const date = (at: number): string => formatDateTime(language, at, 'short')
  useEffect(() => setDraft(String(settings.dream.capUsd)), [settings.dream.capUsd])
  // The named model follows the keys (AC-1.2), so a change of providers asks again.
  useEffect(() => {
    // Unanswered (the coordinator restarting): no line until the next `dream.status` event.
    void request<DreamStatusView>({ method: 'dream.status' })
      .then(setStatus)
      .catch(() => setStatus(null))
    return onEvent((event) => {
      if (event.type === 'dream.status') setStatus(event.status)
    })
  }, [settings.providers, settings.dream])
  const saveCap = (): void => {
    const value = Number(draft)
    const next = acceptDreamPatch(settings.dream, { capUsd: value })
    setInvalid(next.capUsd !== value)
    if (next.capUsd !== value) setDraft(String(settings.dream.capUsd))
    else if (value !== settings.dream.capUsd) void onChange({ dream: next })
  }
  const last = status?.last
  const failure = status?.failure
  const failureKey = { 'no-key': 'noKey', 'no-vault': 'noVault', 'read-only': 'readOnly', offline: 'offline', provider: 'provider', interrupted: 'interrupted' } as const satisfies Record<DreamFailure, string>
  return (
    <div className="card">
      <h3>{t('dream.title')}</h3>
      <p className="muted small">{t('dream.about', { cap: usd(settings.dream.capUsd) })}</p>
      <label className="check touch-target">
        <input type="checkbox" checked={settings.dream.enabled} onChange={(e) => void onChange({ dream: { ...settings.dream, enabled: e.target.checked } })} />
        {t('dream.switch')}
      </label>
      <label className="field">
        <span>{t('dream.cap')}</span>
        <input
          type="number"
          className="touch-target"
          min={DREAM_CAP.min}
          max={DREAM_CAP.max}
          step={0.01}
          value={draft}
          aria-invalid={invalid}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={saveCap}
          onKeyDown={(e) => {
            if (e.key === 'Enter') saveCap()
          }}
        />
      </label>
      {invalid && <p className="text-danger small" role="alert">{t('dream.capInvalid')}</p>}
      {status && (
        <p className="muted small">
          {status.choice ? t('dream.model', { model: status.choice.model, provider: PROVIDER_NAMES[status.choice.provider] }) : t('dream.noModel', { providers: [...new Set(ECONOMY_MODELS.map((r) => PROVIDER_NAMES[r.provider]))].join(', ') })}
        </p>
      )}
      <p className="muted small" role="status">
        {status?.running
          ? t('dream.status.running')
          : !last
            ? t('dream.status.never')
            : last.outcome === 'skipped'
              ? t('dream.status.skipped', { date: date(last.at) })
              : t(last.outcome === 'capped' ? 'dream.status.capped' : 'dream.status.last', { date: date(last.at), cost: usd(last.costUsd) })}
        {failure && ` ${t(`dream.failure.${failureKey[failure.reason]}`, { date: date(failure.at) })}`}
      </p>
    </div>
  )
}

/** A number saved when it is committed; the one `accept` refuses goes back to what it was (spec 035 AC-1.3). */
function BoundedNumber({ label, value, min, max, step, accept }: { label: string; value: number; min: number; max: number; step: number; accept(value: number): boolean }): React.JSX.Element {
  const t = useT()
  const [draft, setDraft] = useState(String(value))
  const [invalid, setInvalid] = useState(false)
  useEffect(() => setDraft(String(value)), [value])
  const commit = (): void => {
    const ok = accept(Number(draft))
    setInvalid(!ok)
    if (!ok) setDraft(String(value))
  }
  return (
    <>
      <label className="field">
        <span>{label}</span>
        <input type="number" className="touch-target" min={min} max={max} step={step} value={draft} aria-invalid={invalid} onChange={(e) => setDraft(e.target.value)} onBlur={commit} onKeyDown={(e) => e.key === 'Enter' && commit()} />
      </label>
      {invalid && <p className="text-danger small" role="alert">{t('initiative.settings.invalid')}</p>}
    </>
  )
}

/** Alma's initiatives (spec 035): the master switch, where it may look and tell, quiet hours, the budget and the caps. */
function InitiativeCard({ settings, onChange }: Pick<Props, 'settings' | 'onChange'>): React.JSX.Element {
  const t = useT()
  const [status, setStatus] = useState<InitiativeStatusView | null>(null)
  const config = settings.initiatives
  useEffect(() => {
    void request<InitiativeStatusView>({ method: 'initiative.status' })
      .then(setStatus)
      .catch(() => setStatus(null))
    return onEvent((event) => {
      if (event.type === 'initiative.status') setStatus(event.status)
    })
  }, [settings.providers, settings.initiatives.enabled])
  const save = (patch: Partial<InitiativeSettings>): void => void onChange({ initiatives: acceptInitiativePatch(config, patch) })
  const number = (key: 'heartbeatCapUsd' | 'followupCapUsd' | 'budgetPerChannel') => (value: number): boolean => {
    const next = acceptInitiativePatch(config, { [key]: value })
    if (next[key] !== value) return false
    if (value !== config[key]) void onChange({ initiatives: next })
    return true
  }
  const category = (name: string): string => (isMessageKey(`initiative.category.${name}`) ? t(`initiative.category.${name}` as 'initiative.category.other') : name)
  const blocked = status?.heartbeat.blockedBy
  const blockedKey = { 'no-key': 'noKey', offline: 'offline', cap: 'cap', quiet: 'quiet', 'read-only': 'readOnly' } as const
  const mailBlocked = status?.mail?.blockedBy
  // The accounts the mail source reads: the complete ones (spec 049 AC-5.7).
  const mailReads = settings.mailAccounts.filter((a) => isComplete(a, a.hasPassword)).map((a) => a.label)
  const mailKey = { 'no-account': 'noAccount', login: 'login', offline: 'offline' } as const
  return (
    <div className="card">
      <h3>{t('initiative.settings.title')}</h3>
      <p className="muted small">{t('initiative.settings.about')}</p>
      <label className="check touch-target">
        <input type="checkbox" checked={config.enabled} onChange={(e) => save({ enabled: e.target.checked })} />
        {t('initiative.settings.switch')}
      </label>
      <p className="muted small">{t('initiative.settings.sources')}</p>
      {INITIATIVE_SOURCES.map((source) => (
        <label key={source} className="check touch-target">
          <input type="checkbox" checked={config.sources[source]} onChange={(e) => save({ sources: { ...config.sources, [source]: e.target.checked } })} />
          {t(`initiative.settings.source.${source}`)}
        </label>
      ))}
      <p className="muted small">{t('initiative.settings.channels')}</p>
      {INITIATIVE_CHANNELS.map((channel) => (
        <label key={channel} className="check touch-target">
          <input type="checkbox" checked={config.channels[channel]} onChange={(e) => save({ channels: { ...config.channels, [channel]: e.target.checked } })} />
          {t(`initiative.settings.channel.${channel}`)}
        </label>
      ))}
      <p className="muted small">{t('initiative.settings.quietHours')}</p>
      <div className="row">
        <label className="field">
          <span>{t('initiative.settings.quietFrom')}</span>
          <input type="time" className="touch-target" value={config.quietHours.from} onChange={(e) => save({ quietHours: { ...config.quietHours, from: e.target.value } })} />
        </label>
        <label className="field">
          <span>{t('initiative.settings.quietTo')}</span>
          <input type="time" className="touch-target" value={config.quietHours.to} onChange={(e) => save({ quietHours: { ...config.quietHours, to: e.target.value } })} />
        </label>
      </div>
      <label className="check touch-target">
        <input type="checkbox" checked={config.notableAtNight} onChange={(e) => save({ notableAtNight: e.target.checked })} />
        {t('initiative.settings.notableAtNight')}
      </label>
      <BoundedNumber label={t('initiative.settings.budget')} value={config.budgetPerChannel} {...INITIATIVE_BOUNDS.budgetPerChannel} step={1} accept={number('budgetPerChannel')} />
      <BoundedNumber label={t('initiative.settings.cap')} value={config.heartbeatCapUsd} {...INITIATIVE_BOUNDS.heartbeatCapUsd} step={0.01} accept={number('heartbeatCapUsd')} />
      <BoundedNumber label={t('initiative.settings.followupCap')} value={config.followupCapUsd} {...INITIATIVE_BOUNDS.followupCapUsd} step={0.01} accept={number('followupCapUsd')} />
      {status && (
        <>
          <p className="muted small">
            {status.choice
              ? t('initiative.settings.model', { model: status.choice.model, provider: PROVIDER_NAMES[status.choice.provider] })
              : t('initiative.settings.noModel', { providers: [...new Set(ECONOMY_MODELS.map((r) => PROVIDER_NAMES[r.provider]))].join(', ') })}
          </p>
          <p className="muted small" role="status">
            {t('initiative.settings.counts', { ...status.counts, budget: status.budget })} {t('initiative.settings.allowance', status.allowance)}
            {blocked && ` ${t(`initiative.settings.heartbeat.status.${blockedKey[blocked]}`)}`}
            {mailBlocked && ` ${t(`initiative.settings.mail.status.${mailKey[mailBlocked]}`)}`}
            {status.pausedChannels.length > 0 && ` ${t('initiative.settings.paused', { channels: status.pausedChannels.map((c) => t(`initiative.settings.channel.${c}`)).join(', ') })}`}
          </p>
          {config.sources.mail && mailReads.length > 0 && <p className="muted small">{t('mail.source.reads', { accounts: mailReads.join(', ') })}</p>}
          <p className="muted small">{t('initiative.settings.silenced')}</p>
          {status.silenced.length === 0 && <p className="muted small">{t('initiative.settings.silenced.none')}</p>}
          {status.silenced.map((name) => (
            <div key={name} className="row">
              <span>{category(name)}</span>
              <button className="ghost small touch-target" onClick={() => void request({ method: 'initiative.reenable', category: name })}>
                {t('initiative.settings.reenable')}
              </button>
            </div>
          ))}
        </>
      )}
    </div>
  )
}

/** What Alma is following up on (spec 035 AC-8.9, BR-16): every active one, with a cancel. Nothing Alma schedules for itself is hidden. */
function FollowupList(): React.JSX.Element {
  const t = useT()
  const language = useLanguage()
  const [items, setItems] = useState<FollowupView[]>([])
  useEffect(() => {
    void request<FollowupView[]>({ method: 'followup.list' })
      .then(setItems)
      .catch(() => setItems([]))
    return onEvent((event) => {
      if (event.type === 'followup.list') setItems(event.items)
    })
  }, [])
  return (
    <div className="card">
      <h3>{t('followup.settings.title')}</h3>
      {items.length === 0 && <p className="muted small">{t('followup.settings.empty')}</p>}
      {items.map((item) => {
        const row = followupRow(item, language)
        return (
          <div key={item.id} className="row">
            <span>
              {row.what}, {row.cadence}
              <span className="muted small">
                {' '}
                {row.until} · {row.last} · {row.cost}
              </span>
            </span>
            <button className="ghost small touch-target" onClick={() => void request({ method: 'followup.cancel', id: item.id })}>
              {t('followup.cancel')}
            </button>
          </div>
        )
      })}
    </div>
  )
}

/** Retention, a copy of what Alma keeps about the person, and erasing it. */
function PrivacyCard({ settings, onChange }: Pick<Props, 'settings' | 'onChange'>): React.JSX.Element {
  const t = useT()
  const [note, setNote] = useState('')
  const run = (job: () => Promise<string>): void => void job().then(setNote).catch((e: Error) => setNote(e.message))
  return (
    <div className="card">
      <h3>{t('privacy.title')}</h3>
      <p className="muted small">
        {t('privacy.about')}
      </p>
      <label className="field">
        <span>{t('privacy.retention')}</span>
        <select value={settings.privacy.threadRetentionDays} onChange={(e) => void onChange({ privacy: { threadRetentionDays: Number(e.target.value) } })}>
          <option value={0}>{t('privacy.never')}</option>
          <option value={30}>{t('privacy.afterDays', { count: 30 })}</option>
          <option value={90}>{t('privacy.afterDays', { count: 90 })}</option>
          <option value={180}>{t('privacy.afterDays', { count: 180 })}</option>
          <option value={365}>{t('privacy.afterYear')}</option>
        </select>
      </label>
      <div className="row">
        <button
          className="ghost"
          onClick={() =>
            run(async () => {
              const folder = await window.desktop.pickFolder()
              return folder ? t('privacy.saved', { path: await request<string>({ method: 'privacy.export', targetDir: folder }) }) : ''
            })
          }
        >
          {t('privacy.export')}
        </button>
        <button
          className="danger"
          onClick={() => {
            if (confirm(t('privacy.eraseConfirm'))) {
              run(async () => {
                await request({ method: 'privacy.erase' })
                // ponytail: the conversation list lives in App state; reloading the window is the cheap way to empty it.
                setTimeout(() => location.reload(), 1200)
                return t('privacy.erased')
              })
            }
          }}
        >
          {t('privacy.erase')}
        </button>
      </div>
      {note && <p className="muted small">{note}</p>}
    </div>
  )
}

// ---------------------------------------------------------------------------

function ImagesTab(props: Props): React.JSX.Element {
  return (
    <>
      <CreateGroup {...props} />
      <SeeGroup {...props} />
    </>
  )
}

function CreateGroup({ settings, onChange }: Props): React.JSX.Element {
  const t = useT()
  const [model, setModel] = useState(settings.images.model)
  const source: ModelSource = `image-${settings.images.provider}`
  const models = useModels(source)
  const hasKey = (provider: ImageProviderId): boolean => settings.providers[provider].hasKey || settings.providers[provider].fromEnv
  const isKey = looksLikeApiKey(model)
  return (
    <div className="card">
      <h3>{t('images.title')}</h3>
      <p className="muted small">
        {t('images.about')}
      </p>
      <div className="row">
        <label className="field">
          <span>{t('images.service')}</span>
          <select
            value={settings.images.provider}
            onChange={(e) => {
              setModel('')
              void onChange({ images: { ...settings.images, provider: e.target.value as ImageProviderId, model: '' } })
            }}
          >
            <option value="meta">
              {t('images.option.meta')}
              {hasKey('meta') ? '' : ` · ${t('images.missingKey')}`}
            </option>
            <option value="xai">
              {t('providers.option.xai')}
              {hasKey('xai') ? '' : ` · ${t('images.missingKey')}`}
            </option>
            <option value="openai">
              {t('images.option.openai')}
              {hasKey('openai') ? '' : ` · ${t('images.missingKey')}`}
            </option>
          </select>
        </label>
        <label className="field grow">
          <span>{t('images.model')}</span>
          <div className="row">
            <input list="image-models" value={model} onChange={(e) => setModel(e.target.value)} className="grow" />
            <button className="ghost small" onClick={models.load} disabled={models.loading} title={t('images.fetchModels')}>
              <Icon icon={RefreshCw} size="sm" />
            </button>
            <button
              className="primary small"
              disabled={model === settings.images.model || isKey}
              onClick={() => void onChange({ images: { ...settings.images, model: model.trim() } })}
            >
              {t('common.save')}
            </button>
          </div>
          {isKey && (
            <span className="text-danger small">{t('images.isKey')}</span>
          )}
          <datalist id="image-models">
            {models.models.map((m) => (
              <option key={m} value={m} />
            ))}
          </datalist>
          {models.error && <span className="text-danger small">{models.error}</span>}
        </label>
      </div>
    </div>
  )
}

/** The model field of the see group; keyed by provider so the suggestions and the typed text restart when the provider changes. */
function SeeModel({ provider, settings, onChange, onAsk }: Pick<Props, 'settings' | 'onChange'> & { provider: CloudProviderId; onAsk(provider: CloudProviderId, model: string): void }): React.JSX.Element {
  const t = useT()
  const saved = settings.images.vision.model
  const [model, setModel] = useState(saved)
  const models = useModels(provider)
  const isKey = looksLikeApiKey(model)
  const save = planSeeModelSave(settings, provider, model)
  return (
    <label className="field grow">
      <span>{t('images.see.model')}</span>
      <div className="row">
        <input list="see-models" value={model} onChange={(e) => setModel(e.target.value)} className="grow" />
        <button className="ghost small" onClick={models.load} disabled={models.loading} title={t('images.see.fetchModels')} aria-label={t('images.see.fetchModels')}>
          <Icon icon={RefreshCw} size="sm" />
        </button>
        <button
          className="primary small"
          disabled={model === saved || save.action === 'blocked'}
          onClick={() => (save.action === 'confirm' ? onAsk(provider, model) : void onChange(save.patch))}
        >
          {t('common.save')}
        </button>
      </div>
      {isKey && <span className="text-danger small">{t('images.isKey')}</span>}
      <datalist id="see-models">
        {seeCandidates(provider, models.models).map((m) => (
          <option key={m} value={m} />
        ))}
      </datalist>
      {models.error && <span className="text-danger small">{models.error}</span>}
    </label>
  )
}

function SeeGroup({ settings, onChange }: Props): React.JSX.Element {
  const t = useT()
  const [asking, setAsking] = useState<{ provider: CloudProviderId; model: string } | null>(null)
  const { vision } = settings.images
  const hasKey = (provider: CloudProviderId): boolean => settings.providers[provider].hasKey || settings.providers[provider].fromEnv
  const target = resolveVision(settings, hasKey)
  const { held } = target
  const choose = (provider: CloudProviderId | ''): void => {
    const plan = planSeeProvider(settings, provider)
    if (provider && plan.dialog) setAsking({ provider, model: '' })
    else void onChange(plan.patch)
  }
  return (
    <div className="card">
      <h3>{t('images.see.title')}</h3>
      <p className="muted small">{t('images.see.about')}</p>
      <div className="row">
        <label className="field">
          <span>{t('images.see.provider')}</span>
          <select value={vision.provider} onChange={(e) => choose(e.target.value as CloudProviderId | '')}>
            <option value="">{t('images.see.auto')}</option>
            {SEE_PROVIDERS.map((p) => (
              <option key={p} value={p}>
                {PROVIDER_NAMES[p]}
                {hasKey(p) ? '' : ` · ${t('images.missingKey')}`}
              </option>
            ))}
          </select>
        </label>
        {vision.provider && (
          <SeeModel key={vision.provider} provider={vision.provider} settings={settings} onChange={onChange} onAsk={(provider, model) => setAsking({ provider, model })} />
        )}
      </div>
      {vision.provider && !vision.model && (
        <p className="muted small">{t(hasSeeRule(vision.provider) ? 'images.see.autoRule' : 'images.see.autoNone', { provider: PROVIDER_NAMES[vision.provider] })}</p>
      )}
      {!vision.provider && <p className="muted small">{t('images.see.using', { provider: PROVIDER_NAMES[target.provider], model: target.model || '—' })}</p>}
      {held && (
        <div className="row">
          <span className="small grow">{t('images.see.held', { provider: PROVIDER_NAMES[held], using: `${PROVIDER_NAMES[target.provider]} · ${target.model || '—'}` })}</span>
          <button className="primary small" onClick={() => setAsking({ provider: held, model: '' })}>
            {t('images.see.confirmNow', { provider: PROVIDER_NAMES[held] })}
          </button>
        </div>
      )}
      <p className="muted small">{t('home.think.visionNote')}</p>
      {asking && (
        <SeeProviderDialog
          provider={asking.provider}
          initialModel={asking.model}
          settings={settings}
          onCancel={() => setAsking(null)}
          onConfirm={(patch) => {
            setAsking(null)
            void onChange(patch)
          }}
        />
      )}
    </div>
  )
}


const WHATSAPP_STATE: Record<WhatsAppStatus['state'], { badge: string }> = {
  off: { badge: '' },
  connecting: { badge: 'warn' },
  qr: { badge: 'warn' },
  online: { badge: 'ok' },
  error: { badge: 'danger' }
}

function WhatsAppTab({ settings, onChange, whatsapp }: Props): React.JSX.Element {
  const t = useT()
  const config = settings.whatsapp
  const patch = (next: Partial<WhatsAppSettings>): Promise<void> => onChange({ whatsapp: { ...config, ...next } })
  const state = WHATSAPP_STATE[whatsapp.state]
  return (
    <>
      <div className="card">
        <div className="row space">
          <h3>{t('settings.tab.whatsapp')}</h3>
          <span className={`badge ${state.badge}`}>
            {t(`channels.state.${whatsapp.state}`)}
            {whatsapp.number ? ` · +${whatsapp.number}` : ''}
          </span>
        </div>
        <p className="muted small">
          {t('whatsapp.about.before')} <strong>{t('whatsapp.about.selfChat')}</strong> {t('whatsapp.about.after')}
        </p>
        <p className="small text-danger">
          {t('whatsapp.warning')}
        </p>
        <label className="check">
          <input type="checkbox" checked={config.enabled} onChange={(e) => void patch({ enabled: e.target.checked })} />
          {t('whatsapp.enable')}
        </label>
        {whatsapp.state === 'error' && <p className="text-danger small">{whatsapp.error}</p>}
        {whatsapp.state === 'qr' && whatsapp.qr && (
          <div className="row">
            <img src={whatsapp.qr} alt={t('whatsapp.qrAlt')} width={240} height={240} style={{ background: '#fff', borderRadius: 8 }} />
            <p className="small">
              {t('whatsapp.qr.before')} <strong>{t('whatsapp.qr.linked')}</strong> → <strong>{t('whatsapp.qr.link')}</strong>
              {t('whatsapp.qr.after')}
            </p>
          </div>
        )}
        {whatsapp.state === 'online' && (
          <button className="ghost small" onClick={() => void request({ method: 'whatsapp.logout' })}>
            {t('whatsapp.unlink')}
          </button>
        )}
      </div>

      <ContactsCard settings={settings} space="whatsapp:personal" onChange={onChange} withGlobals />

      <div className="card">
        <h3>{t('channels.agent')}</h3>
        <p className="muted small">
          {t('whatsapp.agentNote')}
        </p>
        <select value={config.agentId} onChange={(e) => void patch({ agentId: e.target.value })}>
          {settings.agents.filter((a) => !a.companyId).map((agent) => (
            <option key={agent.id} value={agent.id}>
              {agent.name}
            </option>
          ))}
        </select>
      </div>
    </>
  )
}

type MailTest = { ok: boolean; kind: 'ok' | 'login' | 'connect'; text: string }

function EmailTab({ settings, onSettingsReplaced }: Props): React.JSX.Element {
  const t = useT()
  const accounts = settings.mailAccounts
  const [editing, setEditing] = useState<'new' | string | null>(null)
  const [testing, setTesting] = useState<string | null>(null)
  const [results, setResults] = useState<Record<string, MailTest>>({})
  const [justSaved, setJustSaved] = useState(false)
  const full = accounts.length >= MAIL_ACCOUNT_LIMIT

  const test = (id: string): void => {
    setTesting(id)
    request<MailTest>({ method: 'email.test', accountId: id })
      .then((answer) => setResults((current) => ({ ...current, [id]: answer })))
      .catch((error: Error) => setResults((current) => ({ ...current, [id]: { ok: false, kind: 'connect', text: error.message } })))
      .finally(() => setTesting(null))
  }

  const editingAccount = editing && editing !== 'new' ? accounts.find((a) => a.id === editing) : undefined
  return (
    <>
      <div className="card">
        <div className="row space">
          <h3>{t('mail.accounts.title')}</h3>
          <button className="primary small" disabled={full || editing !== null} onClick={() => (setJustSaved(false), setEditing('new'))}>
            <Icon icon={Plus} size="sm" /> {t('mail.accounts.add')}
          </button>
        </div>
        <p className="muted small">{t('mail.accounts.about', { max: MAIL_ACCOUNT_LIMIT })}</p>
        {full && <p className="small">{t('mail.accounts.limit', { max: MAIL_ACCOUNT_LIMIT })}</p>}
        {!accounts.length && <p className="muted small">{t('mail.accounts.none')}</p>}
        {justSaved && <p className="small">{t('mail.help.test.next')}</p>}
        {accounts.map((account) => {
          const result = results[account.id]
          const complete = !!(account.address && account.imapHost && account.smtpHost && account.hasPassword)
          const provider = mailProviderOf(account.address) ?? 'other'
          return (
            <div key={account.id} className="card">
              <div className="row space">
                <div>
                  <strong>{account.label}</strong>
                  <div className="muted small">{account.address}</div>
                </div>
                <div className="row">
                  {account.isDefault && <span className="badge ok">{t('mail.accounts.default')}</span>}
                  <span className={`badge ${complete ? 'ok' : 'warn'}`}>{complete ? t('mail.accounts.hasPassword') : t('mail.accounts.incomplete')}</span>
                </div>
              </div>
              <div className="row">
                <button className="primary small" disabled={testing !== null || !complete} aria-busy={testing === account.id} onClick={() => test(account.id)}>
                  {testing === account.id ? t('providers.testing') : t('providers.test')}
                </button>
                <button className="ghost small" disabled={editing !== null} onClick={() => (setJustSaved(false), setEditing(account.id))}>
                  {t('mail.accounts.edit')}
                </button>
                {!account.isDefault && (
                  <button className="ghost small" onClick={async () => onSettingsReplaced(await window.desktop.mail.setDefault(account.id))}>
                    {t('mail.accounts.makeDefault')}
                  </button>
                )}
                <button
                  className="ghost small"
                  onClick={async () => {
                    if (confirm(t('mail.accounts.removeConfirm'))) onSettingsReplaced(await window.desktop.mail.removeAccount(account.id))
                  }}
                >
                  <Icon icon={Trash2} size="sm" /> {t('mail.accounts.remove')}
                </button>
              </div>
              {result && <p className={`small ${result.ok ? '' : 'text-danger'}`}>{result.text}</p>}
              {result && !result.ok && mailHelpAfterTest(provider, result.kind).map((key) => <p key={key} className="muted small">{t(key)}</p>)}
            </div>
          )
        })}
      </div>

      {editing !== null && (
        <MailAccountForm
          key={editing}
          account={editingAccount}
          onCancel={() => setEditing(null)}
          onSaved={(next) => {
            onSettingsReplaced(next)
            setEditing(null)
            setJustSaved(true)
          }}
        />
      )}
    </>
  )
}

const TELEGRAM_STATE: Record<TelegramStatus['state'], { badge: string }> = {
  off: { badge: '' },
  connecting: { badge: 'warn' },
  online: { badge: 'ok' },
  error: { badge: 'danger' }
}

function TelegramTab({ settings, onChange, onSettingsReplaced, telegram }: Props): React.JSX.Element {
  const t = useT()
  const config = settings.telegram
  const [token, setToken] = useState('')
  const [user, setUser] = useState('')
  const [bindCode, setBindCode] = useState('')
  const patch = (next: Partial<TelegramSettings>): Promise<void> => onChange({ telegram: { ...config, ...next } })
  const state = TELEGRAM_STATE[telegram.state]
  const hasToken = settings.providers.telegram.hasKey || settings.providers.telegram.fromEnv

  const addUser = (): void => {
    const name = user.trim().replace(/^@/, '')
    if (!name || config.allowedUsers.some((u) => u.toLowerCase() === name.toLowerCase())) return setUser('')
    void patch({ allowedUsers: [...config.allowedUsers, name] }).then(() => setUser(''))
  }

  return (
    <>
      <div className="card">
        <div className="row space">
          <h3>{t('telegram.title')}</h3>
          <span className={`badge ${state.badge}`}>
            {t(`channels.state.${telegram.state}`)}
            {telegram.username ? ` ${t('telegram.as', { username: telegram.username })}` : ''}
          </span>
        </div>
        <p className="muted small">
          {t('telegram.about.before')} <strong>@BotFather</strong> {t('telegram.about.after')}
        </p>
        {telegram.state === 'error' && <p className="text-danger small">{telegram.error}</p>}
        <div className="row">
          <input
            type="password"
            className="grow"
            placeholder={hasToken ? t('telegram.tokenSaved') : '123456789:AA…'}
            value={token}
            onChange={(e) => setToken(e.target.value)}
          />
          <button
            className="primary"
            disabled={!token.trim()}
            onClick={async () => {
              onSettingsReplaced(await window.desktop.settings.setApiKey('telegram', token.trim()))
              setToken('')
            }}
          >
            {t('telegram.saveToken')}
          </button>
          {settings.providers.telegram.hasKey && (
            <button className="ghost" onClick={async () => onSettingsReplaced(await window.desktop.settings.setApiKey('telegram', ''))}>
              {t('common.delete')}
            </button>
          )}
        </div>
        <label className="check">
          <input type="checkbox" checked={config.enabled} onChange={(e) => void patch({ enabled: e.target.checked })} />
          {t('telegram.active')}
        </label>
        {telegram.username && (
          <p className="small">
            {t('telegram.open.before')} <a href={`https://t.me/${telegram.username}`} target="_blank" rel="noreferrer">t.me/{telegram.username}</a>{' '}
            {t('telegram.open.after')}
          </p>
        )}
      </div>

      <div className="card">
        <h3>{t('telegram.who')}</h3>
        {config.chatId !== null ? (
          <>
            <p className="small">
              {t('telegram.linked')}
            </p>
            <button className="ghost small" onClick={() => void patch({ chatId: null })}>
              {t('telegram.unlink')}
            </button>
          </>
        ) : (
          <p className="muted small">
            {t('telegram.firstUser')}
          </p>
        )}
        <div className="row wrap">
          <button className="ghost small touch-target" onClick={() => void request<{ code: string }>({ method: 'contacts.bindCode' }).then((r) => setBindCode(r.code))}>
            {t('telegram.bindCode')}
          </button>
        </div>
        {bindCode && <p className="small">{t('telegram.bindCode.shown', { code: bindCode })}</p>}
        <div className="row wrap">
          {config.allowedUsers.map((name) => (
            <span key={name} className="badge">
              @{name}{' '}
              <button className="icon-button" title={t('common.remove')} onClick={() => void patch({ allowedUsers: config.allowedUsers.filter((u) => u !== name) })}>
                <Icon icon={X} size={12} />
              </button>
            </span>
          ))}
        </div>
        <div className="row">
          <input
            className="grow"
            placeholder={t('telegram.userExample')}
            value={user}
            onChange={(e) => setUser(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && addUser()}
          />
          <button className="ghost" onClick={addUser} disabled={!user.trim()}>
            {t('common.add')}
          </button>
        </div>
      </div>

      <ContactsCard settings={settings} space="telegram" onChange={onChange} />

      <div className="card">
        <h3>{t('channels.agent')}</h3>
        <p className="muted small">
          {t('telegram.agentNote')}
        </p>
        <select value={config.agentId} onChange={(e) => void patch({ agentId: e.target.value })}>
          {settings.agents.filter((a) => !a.companyId).map((agent) => (
            <option key={agent.id} value={agent.id}>
              {agent.name}
            </option>
          ))}
        </select>
      </div>
    </>
  )
}

const ENROLL_MS = 5500

function VoiceTab({ settings, onChange, onSettingsReplaced }: Props): React.JSX.Element {
  const t = useT()
  const language = useLanguage()
  const phrases = enrollmentPhrases(language)
  const voice = settings.voice
  const patch = (next: Partial<VoiceSettings>): Promise<void> => onChange({ voice: { ...voice, ...next } })
  const [mics, setMics] = useState<MediaDeviceInfo[]>([])
  const [systemVoices, setSystemVoices] = useState<SpeechSynthesisVoice[]>([])
  const [profile, setProfile] = useState<{ enrolled: boolean; enrolledAt?: number }>({ enrolled: false })
  const [enrolling, setEnrolling] = useState<{ step: number; level: number } | null>(null)
  const [message, setMessage] = useState('')
  const [elevenKey, setElevenKey] = useState('')
  const [elevenVoices, setElevenVoices] = useState<{ id: string; name: string; preview: string; labels: string }[]>([])
  const [busy, setBusy] = useState('')
  const messageRef = useRef<HTMLParagraphElement>(null)
  // The result sits at the bottom of the tab: bring it into view so a failure is not missed.
  useEffect(() => {
    if (message) messageRef.current?.scrollIntoView({ block: 'nearest' })
  }, [message])

  useEffect(() => {
    void navigator.mediaDevices.enumerateDevices().then((devices) => setMics(devices.filter((d) => d.kind === 'audioinput')))
    const loadVoices = (): void => setSystemVoices(windowsVoices(speechSynthesis.getVoices(), language))
    loadVoices()
    speechSynthesis.addEventListener('voiceschanged', loadVoices)
    void request<{ enrolled: boolean; enrolledAt?: number }>({ method: 'voice.profile' }).then(setProfile)
    return () => speechSynthesis.removeEventListener('voiceschanged', loadVoices)
  }, [language])

  const run = async (label: string, work: () => Promise<string | void>): Promise<void> => {
    setBusy(label)
    setMessage('')
    try {
      const result = await work()
      if (result) setMessage(result)
    } catch (error) {
      setMessage(t('voice.error', { message: (error as Error).message || (error as Error).name }))
    } finally {
      setBusy('')
    }
  }

  const enroll = (): Promise<void> =>
    run('enroll', async () => {
      const samples: ArrayBuffer[] = []
      for (let step = 0; step < phrases.length; step++) {
        setEnrolling({ step, level: 0 })
        samples.push(await recordFor(ENROLL_MS, voice.micDeviceId, (level) => setEnrolling({ step, level })))
      }
      setEnrolling(null)
      const { consistency } = await request<{ consistency: number }>({ method: 'voice.enroll', samples })
      setProfile(await request({ method: 'voice.profile' }))
      return consistency < 0.75
        ? t('voice.enrollMixed', { percent: Math.round(consistency * 100) })
        : t('voice.enrollDone', { percent: Math.round(consistency * 100) })
    }).finally(() => setEnrolling(null))

  const testSpeaker = (): Promise<void> =>
    run('test', async () => {
      setMessage(t('voice.speakNow'))
      const sample = await recordFor(3500, voice.micDeviceId)
      const score = await request<number>({ method: 'voice.testSpeaker', sample })
      return t('voice.testResult', {
        score: Math.round(score * 100),
        threshold: Math.round(voice.speakerThreshold * 100),
        verdict: score >= voice.speakerThreshold ? t('voice.recognized') : t('voice.notRecognized')
      })
    })

  return (
    <>
      <div className="card">
        <div className="row space">
          <h3>{t('voice.title')}</h3>
          <button className="switch" role="switch" aria-checked={voice.enabled} aria-label={t('voice.title')} onClick={() => void patch({ enabled: !voice.enabled })}>
            <span className="switch-knob" />
          </button>
        </div>
        <p className="muted small">
          {t('voice.about')}
        </p>
        <label className="field">
          <span>{t('channels.agent')}</span>
          <select value={voice.agentId} onChange={(e) => void patch({ agentId: e.target.value })}>
            {settings.agents.filter((a) => !a.companyId).map((agent) => (
              <option key={agent.id} value={agent.id}>
                {agent.name}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>{t('voice.mic')}</span>
          <select value={voice.micDeviceId} onChange={(e) => void patch({ micDeviceId: e.target.value })}>
            <option value="">{t('voice.micDefault')}</option>
            {mics.filter((m) => m.deviceId && m.deviceId !== 'default').map((mic) => (
              <option key={mic.deviceId} value={mic.deviceId}>
                {mic.label || t('voice.mic')}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="card">
        <h3>{t('voice.activation.title')}</h3>
        <div className="row">
          <label className="field grow">
            <span>{t('voice.wakeWord')}</span>
            <select value={voice.wakeWord} onChange={(e) => void patch({ wakeWord: e.target.value as VoiceSettings['wakeWord'] })}>
              <option value="hola_alma">{t('voice.wakePhrase')}</option>
              <option value="off">{t('voice.wakeOff')}</option>
            </select>
          </label>
          <label className="field">
            <span>{t('voice.sensitivity')}</span>
            <input
              type="range"
              min={0.3}
              max={0.9}
              step={0.05}
              value={1.2 - voice.wakeThreshold}
              onChange={(e) => void patch({ wakeThreshold: Math.round((1.2 - Number(e.target.value)) * 100) / 100 })}
            />
          </label>
        </div>
        <label className="field">
          <span>{t('voice.sendDelay')}</span>
          <select value={voice.sendDelayMs} onChange={(e) => void patch({ sendDelayMs: Number(e.target.value) })}>
            <option value={0}>{t('voice.delay.none')}</option>
            <option value={1000}>{t('voice.delay.1000')}</option>
            <option value={1500}>{t('voice.delay.1500')}</option>
            <option value={2500}>{t('voice.delay.2500')}</option>
            <option value={4000}>{t('voice.delay.4000')}</option>
          </select>
        </label>
        <label className="field">
          <span>{t('voice.hotkey')}</span>
          <input value={voice.hotkey} placeholder="Control+Alt+Space" onChange={(e) => void patch({ hotkey: e.target.value })} />
        </label>
        <p className="muted small">{t('voice.ownWord')}</p>
      </div>

      <div className="card">
        <div className="row space">
          <h3>{t('voice.yours')}</h3>
          <span className={`badge ${profile.enrolled ? 'ok' : 'warn'}`}>{profile.enrolled ? t('voice.trained') : t('voice.untrained')}</span>
        </div>
        <p className="muted small">
          {t('voice.enrollAbout')}
        </p>
        {enrolling ? (
          <div className="enroll-step">
            <div className="muted small">{t('voice.enrollStep', { step: enrolling.step + 1, total: phrases.length })}</div>
            <blockquote>{phrases[enrolling.step]}</blockquote>
            <div className="level-meter">
              <span style={{ width: `${Math.min(100, enrolling.level * 180)}%` }} />
            </div>
          </div>
        ) : (
          <div className="row">
            <button className="primary" disabled={!!busy} onClick={() => void enroll()}>
              {profile.enrolled ? t('voice.retrain') : t('voice.train')}
            </button>
            <button className="ghost" disabled={!!busy || !profile.enrolled} onClick={() => void testSpeaker()}>
              {t('voice.test')}
            </button>
            {profile.enrolled && (
              <button
                className="ghost"
                disabled={!!busy}
                onClick={() => void request({ method: 'voice.forgetProfile' }).then(() => setProfile({ enrolled: false }))}
              >
                {t('voice.forget')}
              </button>
            )}
          </div>
        )}
        <label className="check">
          <input type="checkbox" checked={voice.verifySpeaker} onChange={(e) => void patch({ verifySpeaker: e.target.checked })} />
          {t('voice.onlyMine')}
        </label>
        <label className="field">
          <span>{t('voice.strictness', { percent: Math.round(voice.speakerThreshold * 100) })}</span>
          <input type="range" min={0.6} max={0.95} step={0.01} value={voice.speakerThreshold} onChange={(e) => void patch({ speakerThreshold: Number(e.target.value) })} />
        </label>
      </div>

      <div className="card">
        <h3>{t('voice.stt.title')}</h3>
        <div className="row">
          <label className="check">
            <input type="radio" checked={voice.stt === 'local'} onChange={() => void patch({ stt: 'local' })} />
            {t('voice.stt.local')}
          </label>
          <label className="check">
            <input type="radio" checked={voice.stt === 'openai'} onChange={() => void patch({ stt: 'openai' })} />
            {t('voice.stt.openai')}
          </label>
          <label className="check">
            <input type="radio" checked={voice.stt === 'meta'} onChange={() => void patch({ stt: 'meta' })} />
            {t('voice.stt.meta')}
          </label>
        </div>
        {voice.stt === 'local' ? (
          <select value={voice.sttModel} onChange={(e) => void patch({ sttModel: e.target.value as VoiceSettings['sttModel'] })}>
            <option value="whisper-base">{t('voice.stt.base')}</option>
            <option value="whisper-small">{t('voice.stt.small')}</option>
          </select>
        ) : (
          (() => {
            const provider = voice.stt === 'meta' ? settings.providers.meta : settings.providers.openai
            return !provider.hasKey && !provider.fromEnv && <p className="text-warn small">{t('voice.stt.needKey', { provider: voice.stt === 'meta' ? 'Meta' : 'OpenAI' })}</p>
          })()
        )}
      </div>

      <div className="card">
        <h3>{t('voice.tts.title')}</h3>
        <div className="row">
          <label className="check">
            <input type="radio" checked={voice.tts === 'kokoro'} onChange={() => void patch({ tts: 'kokoro' })} />
            {t('voice.tts.kokoro')}
          </label>
          <label className="check">
            <input type="radio" checked={voice.tts === 'windows'} onChange={() => void patch({ tts: 'windows' })} />
            {t('voice.tts.windows')}
          </label>
          <label className="check">
            <input type="radio" checked={voice.tts === 'elevenlabs'} onChange={() => void patch({ tts: 'elevenlabs' })} />
            {t('voice.tts.elevenlabs')}
          </label>
        </div>

        {voice.tts === 'kokoro' && (
          <select value={voice.kokoroVoice} onChange={(e) => void patch({ kokoroVoice: e.target.value })}>
            {kokoroVoices(language, voice.kokoroVoice).map((v) => (
              <option key={v.id} value={v.id}>
                {t(v.label)}
              </option>
            ))}
          </select>
        )}

        {voice.tts === 'windows' && (
          <select value={voice.windowsVoice} onChange={(e) => void patch({ windowsVoice: e.target.value })}>
            <option value="">{t('voice.windowsFirst')}</option>
            {systemVoices.map((v) => (
              <option key={v.name} value={v.name}>
                {v.name} ({v.lang})
              </option>
            ))}
          </select>
        )}

        {voice.tts === 'elevenlabs' && (
          <>
            <div className="row">
              <input
                type="password"
                className="grow"
                placeholder={settings.providers.elevenlabs.hasKey ? t('voice.eleven.keySaved') : t('voice.eleven.keyPlaceholder')}
                value={elevenKey}
                onChange={(e) => setElevenKey(e.target.value)}
              />
              <button
                className="ghost"
                disabled={!elevenKey.trim()}
                onClick={async () => {
                  onSettingsReplaced(await window.desktop.settings.setApiKey('elevenlabs', elevenKey.trim()))
                  setElevenKey('')
                }}
              >
                {t('voice.eleven.saveKey')}
              </button>
              <button
                className="ghost"
                disabled={!!busy || !(settings.providers.elevenlabs.hasKey || settings.providers.elevenlabs.fromEnv)}
                onClick={() => void run('voices', async () => setElevenVoices(await request({ method: 'voice.elevenVoices' })))}
              >
                {busy === 'voices' ? t('voice.eleven.loading') : t('voice.eleven.list')}
              </button>
            </div>
            <select value={voice.elevenModel} onChange={(e) => void patch({ elevenModel: e.target.value as VoiceSettings['elevenModel'] })}>
              <option value="eleven_multilingual_v2">{t('voice.eleven.multilingual')}</option>
              <option value="eleven_flash_v2_5">{t('voice.eleven.flash')}</option>
            </select>
            {elevenVoices.length > 0 && (
              <div className="voice-list">
                {elevenVoices.map((v) => (
                  <div key={v.id} className={`voice-row${voice.elevenVoiceId === v.id ? ' active' : ''}`}>
                    <button className="icon-button" title={t('voice.eleven.play')} onClick={() => void new Audio(v.preview).play()}>
                      <Icon icon={Play} size={14} />
                    </button>
                    <div className="grow">
                      <strong>{v.name}</strong>
                      <div className="muted small">{v.labels}</div>
                    </div>
                    <button className={voice.elevenVoiceId === v.id ? 'primary small' : 'ghost small'} onClick={() => void patch({ elevenVoiceId: v.id })}>
                      {voice.elevenVoiceId === v.id ? t('voice.eleven.chosen') : t('voice.eleven.choose')}
                    </button>
                  </div>
                ))}
              </div>
            )}
            {!voice.elevenVoiceId && <p className="muted small">{t('voice.eleven.pickOne')}</p>}
          </>
        )}

        <button className="ghost" disabled={!!busy} onClick={() => void run('say', () => request({ method: 'voice.say', text: t('voice.testSentence') }))}>
          {busy === 'say' ? t('voice.speaking') : t('voice.testVoice')}
        </button>
      </div>

      {message && (
        <p className="small" ref={messageRef}>
          {message}
        </p>
      )}
    </>
  )
}

function InstagramTab({ settings, onChange }: Props): React.JSX.Element {
  const t = useT()
  const [status, setStatus] = useState<InstagramStatus | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    void window.desktop.instagram.status().then(setStatus)
  }, [])
  const run = async (action: () => Promise<InstagramStatus>): Promise<void> => {
    setBusy(true)
    try {
      setStatus(await action())
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <div className="card">
        <div className="row space">
          <h3>{t('instagram.title')}</h3>
          <span className={`badge ${status?.connected ? 'ok' : 'warn'}`}>{status ? (status.connected ? t('instagram.connected') : t('instagram.disconnected')) : '…'}</span>
        </div>
        <p className="muted small">
          {t('instagram.about')}
        </p>
        <div className="row">
          <button className="primary" disabled={busy} onClick={() => void run(() => window.desktop.instagram.connect())}>
            {status?.connected ? t('instagram.check') : t('instagram.connect')}
          </button>
          {status?.connected && (
            <button className="ghost" disabled={busy} onClick={() => void run(() => window.desktop.instagram.disconnect())}>
              {t('instagram.disconnect')}
            </button>
          )}
        </div>
      </div>
      <div className="card">
        <h3>{t('instagram.testMode')}</h3>
        <label className="check">
          <input
            type="checkbox"
            checked={settings.instagram.testMode}
            onChange={(e) => void onChange({ instagram: { testMode: e.target.checked } })}
          />
          {t('instagram.testModeLabel')}
        </label>
        <p className="muted small">
          {t('instagram.testModeNote')}
        </p>
      </div>
      <div className="card">
        <h3>{t('instagram.beforeTitle')}</h3>
        <p className="muted small">
          {t('instagram.beforeNote')}
        </p>
      </div>
    </>
  )
}
