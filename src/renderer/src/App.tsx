import { useCallback, useEffect, useReducer, useRef, useState } from 'react'
import type { InboxView, OwnerRequestView } from '../../shared/contacts/view'
import { loginNotices } from '../../shared/oauth'
import { firstChatNotice, reopen } from '../../shared/onboarding/flow'
import { acceptRecommendationPatch } from '../../shared/recommendation/settings'
import type { LinkTarget } from '../../shared/onboarding/screens'
import type { KnowledgeStatus, McpServerStatus, PendingApproval, PublicSettings, RoutineState, TelegramStatus, WhatsAppStatus, Thread, ThreadSummary, VoiceStatus } from '../../shared/types'
import { VoiceLayer } from './voice/VoiceLayer'
import { AskAlmaFab, AskAlmaPanel } from './ask/AskAlma'
import { ModelPicker } from './components/ModelPicker'
import { RobotDock } from './robot/RobotDock'
import { useLanguageSync } from './i18n/I18nProvider'
import { useT } from './i18n/useT'
import { AlarmClock, X } from 'lucide-react'
import { Splash } from './components/Splash'
import { Backdrop } from './umbra/Backdrop'
import { Icon } from './umbra/Icon'
import { playUISound } from './umbra/useUISound'
import { BrowserDock } from './browser-dock/BrowserDock'
import { useBrowserPanel } from './browser-dock/useBrowserPanel'
import { ChatView } from './components/ChatView'
import { InputRequests } from './components/InputRequestCard'
import { ExternalInboxDialog } from './components/ExternalInboxDialog'
import { RoutinesDialog } from './components/RoutinesDialog'
import { SettingsDialog, type Tab as SettingsTab } from './components/SettingsDialog'
import { OnboardingView } from './onboarding/OnboardingView'
import { CompaniesView } from './companies/CompaniesView'
import { HomeSidebar, HomeView } from './home/HomeView'
import { useHome } from './home/useHome'
import { RecommendationsView } from './components/RecommendationsView'
import { Sidebar, type AppMode } from './components/Sidebar'
import { useRecommendations } from './lib/useRecommendations'
import { fileAttachment, type Attachment } from './lib/attachments'
import { onConnected, onEvent, request } from './lib/coordinator'
import { initialState, reducer } from './lib/state'
import { isCompanyThread, listableThreads } from '../../shared/threads'
import { type PendingNote, pendingNoteFor } from '../../shared/vault-open'
import { VaultWelcome } from './vault/panels'
import { useVault } from './vault/useVault'
import { onOpenNote } from './vault/vaultLib'
import { VaultSidebar } from './vault/VaultSidebar'
import { VaultView, type VaultPanel } from './vault/VaultView'

const MODE_KEY = 'alma.mode'
const COMPANY_KEY = 'alma.company'
const VAULT_CHAT_KEY = 'alma.vault.chat'
/** Which sections keep "Preguntale a Alma" open beside them (the Vault keeps its own key). */
const ASK_KEY = 'alma.ask.open'
type AskSide = 'home' | 'companies'

function savedMode(): AppMode {
  try {
    const mode = localStorage.getItem(MODE_KEY)
    return mode === 'vault' || mode === 'companies' || mode === 'home' || mode === 'recommendations' ? mode : 'chat'
  } catch {
    return 'chat'
  }
}

export function App(): React.JSX.Element {
  const [ready, setReady] = useState(false)
  return (
    <>
      <Main onReady={() => setReady(true)} />
      <Splash ready={ready} />
    </>
  )
}

function Main({ onReady }: { onReady: () => void }): React.JSX.Element {
  const [synced, setSynced] = useState(false)
  const [state, dispatch] = useReducer(reducer, initialState)
  const [settings, setSettings] = useState<PublicSettings | null>(null)
  useLanguageSync(settings?.language)
  const t = useT()
  const panel = useBrowserPanel()
  const [settingsOpen, setSettingsOpen] = useState(false)
  /** Set when the onboarding ends: the empty chat shows its greeting or hint once (spec 042 AC-4.2). */
  const [justOnboarded, setJustOnboarded] = useState(false)
  /** A hidden start (launch at login) waits for the window to be shown before the first screen (AC-1.6). */
  const [windowShown, setWindowShown] = useState(() => document.visibilityState === 'visible')
  useEffect(() => {
    const onVisible = (): void => setWindowShown(document.visibilityState === 'visible')
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [])
  const [settingsTab, setSettingsTab] = useState<SettingsTab | undefined>()
  const [companyId, setCompanyIdState] = useState<string | null>(() => {
    try {
      return localStorage.getItem(COMPANY_KEY)
    } catch {
      return null
    }
  })
  const setCompanyId = useCallback((id: string | null) => {
    setCompanyIdState(id)
    try {
      if (id) localStorage.setItem(COMPANY_KEY, id)
    } catch {
      // The last company is a convenience.
    }
  }, [])
  /** A note to open once the vault it lives in becomes the active one (minutes of a company meeting). */
  const [pendingNote, setPendingNote] = useState<PendingNote | null>(null)
  const [routinesOpen, setRoutinesOpen] = useState(false)
  const [inboxOpen, setInboxOpen] = useState(false)
  const [mode, setModeState] = useState<AppMode>(savedMode)
  const home = useHome(!!settings?.home.enabled)
  const recommendationPanel = useRecommendations()
  const [homeAdding, setHomeAdding] = useState(false)
  const [vaultPanel, setVaultPanel] = useState<VaultPanel>('none')
  const vault = useVault(settings?.activeVault ?? '', state.vaultVersion)
  const [vaultChat, setVaultChatState] = useState(() => {
    try {
      return localStorage.getItem(VAULT_CHAT_KEY) === '1'
    } catch {
      return false
    }
  })
  const setVaultChat = useCallback((open: boolean) => {
    setVaultChatState(open)
    try {
      localStorage.setItem(VAULT_CHAT_KEY, open ? '1' : '0')
    } catch {
      // A convenience, like the last view.
    }
  }, [])
  const [askOpen, setAskOpenState] = useState<Record<AskSide, boolean>>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(ASK_KEY) ?? '{}') as Partial<Record<AskSide, boolean>>
      return { home: saved.home === true, companies: saved.companies === true }
    } catch {
      return { home: false, companies: false }
    }
  })
  const setAskOpen = useCallback((side: AskSide, open: boolean) => {
    setAskOpenState((now) => {
      const next = { ...now, [side]: open }
      try {
        localStorage.setItem(ASK_KEY, JSON.stringify(next))
      } catch {
        // A convenience, like the vault chat.
      }
      return next
    })
  }, [])
  /** What "Preguntarle a Alma" collected for the next message. */
  const [attachments, setAttachments] = useState<Attachment[]>([])
  const attach = useCallback(
    (attachment: Attachment) => {
      setAttachments((list) => [...list.filter((a) => a.body !== attachment.body), attachment])
      setVaultChat(true)
    },
    [setVaultChat]
  )

  const setMode = useCallback((next: AppMode) => {
    setModeState(next)
    try {
      localStorage.setItem(MODE_KEY, next)
    } catch {
      // The last view is a convenience.
    }
  }, [])

  const refreshSettings = useCallback(() => {
    void window.desktop.settings.get().then(setSettings)
  }, [])

  const openThread = useCallback(async (threadId: string | null) => {
    dispatch({ type: 'open', thread: threadId ? await request<Thread>({ method: 'threads.get', threadId }) : null })
    // Opening restarts the 30-day clock of the conversation's attachments (spec 030 AC-6.3); a failure must not block opening.
    if (threadId) void request({ method: 'threads.open', threadId }).catch(() => undefined)
  }, [])

  // Load everything from the coordinator, and again whenever it (re)connects.
  const syncAll = useCallback(async () => {
    const [threads, running, approvals, mcp, routines, knowledge, telegram, voiceStatus, whatsapp] = await Promise.all([
      request<ThreadSummary[]>({ method: 'threads.list' }),
      request<string[]>({ method: 'runs.active' }),
      request<PendingApproval[]>({ method: 'approval.pending' }),
      request<McpServerStatus[]>({ method: 'mcp.status' }),
      request<Record<string, RoutineState>>({ method: 'routines.state' }),
      request<KnowledgeStatus | null>({ method: 'knowledge.status' }),
      request<TelegramStatus>({ method: 'telegram.status' }),
      request<VoiceStatus>({ method: 'voice.status' }),
      request<WhatsAppStatus>({ method: 'whatsapp.status' })
    ])
    dispatch({ type: 'voice', status: voiceStatus })
    dispatch({ type: 'routines', state: routines })
    dispatch({ type: 'knowledge', status: knowledge })
    dispatch({ type: 'telegram', status: telegram })
    dispatch({ type: 'whatsapp', status: whatsapp })
    dispatch({ type: 'threads', threads })
    void request<InboxView>({ method: 'contacts.inbox' }).then((view) => dispatch({ type: 'event', event: { type: 'contacts.inbox', view } })).catch(() => {})
    void request<OwnerRequestView[]>({ method: 'contacts.requests' }).then((items) => dispatch({ type: 'event', event: { type: 'contacts.requests', items } })).catch(() => {})
    dispatch({ type: 'running', threadIds: running })
    dispatch({ type: 'approvals', approvals })
    dispatch({ type: 'mcp', servers: mcp })
    return threads
  }, [])

  useEffect(() => {
    const offEvent = onEvent((event) => {
      dispatch({ type: 'event', event })
      if (event.type === 'calendar.needsReconnect') {
        playUISound('notification')
        setReminders((list) => [...list, { id: Date.now() + Math.random(), title: t('calendar.google.account.needsReconnectTitle'), body: t('calendar.google.account.needsReconnect', { address: event.address }) }])
      }
    })
    const offSettings = window.desktop.settings.onChanged(refreshSettings)
    const offConnected = onConnected(() => void syncAll().then(() => setSynced(true)))
    // A conversation main opened at start (the greeting landing) wins over the default first one.
    let opened = false
    const offOpenThread = window.desktop.onOpenThread((threadId) => {
      opened = true
      void openThread(threadId)
    })
    refreshSettings()
    void syncAll().then((threads) => {
      setSynced(true)
      // Not a company chat: those open from Empresas. Settings may not be loaded yet, so ask for them.
      void window.desktop.settings.get().then((s) => {
        const first = listableThreads(threads, s.agents)[0]
        if (first && !opened) void openThread(first.id)
      })
    })
    return () => {
      offEvent()
      offSettings()
      offConnected()
      offOpenThread()
    }
  }, [refreshSettings, syncAll, openThread])

  // The boot screen lifts once the settings and the conversations are really in.
  useEffect(() => {
    if (settings && synced) onReady()
  }, [settings, synced, onReady])

  const newThread = useCallback(async () => {
    const current = settings ?? (await window.desktop.settings.get())
    const workspace = state.thread?.workspace || current.defaultWorkspace
    const thread = await request<Thread>({ method: 'threads.create', agentId: current.defaultAgentId, workspace })
    dispatch({ type: 'open', thread })
  }, [settings, state.thread])

  const deleteThread = useCallback(async (threadId: string) => {
    await request({ method: 'threads.delete', threadId })
    dispatch({ type: 'removed', threadId })
  }, [])

  const updateSettings = useCallback(async (patch: Partial<PublicSettings>) => {
    setSettings(await window.desktop.settings.update(patch))
  }, [])

  // "Abrir nota" from a chat tool card or anywhere else: switch to the vault and show it.
  const { open: openInVault } = vault
  useEffect(
    () =>
      onOpenNote((path, line) => {
        setMode('vault')
        openInVault(path, line)
      }),
    [openInVault, setMode]
  )

  const switchVault = useCallback(
    (path: string) => void updateSettings({ activeVault: path, vaults: [...new Set([...(settings?.vaults ?? []), path])] }),
    [settings, updateSettings]
  )

  const createDefaultVault = useCallback(async () => {
    const path = await window.desktop.defaultVaultPath()
    await request({ method: 'vault.init', path })
    switchVault(path)
  }, [switchVault])

  const openFolderAsVault = useCallback(async () => {
    const path = await window.desktop.pickFolder()
    if (path) switchVault(path)
  }, [switchVault])

  // Reminders stay on screen until dismissed (OS toasts vanish after a few seconds).
  const [reminders, setReminders] = useState<{ id: number; title: string; body: string }[]>([])
  useEffect(
    () =>
      window.desktop.onReminder((reminder) => {
        playUISound('notification')
        setReminders((list) => [...list, { ...reminder, id: Date.now() + Math.random() }])
      }),
    []
  )

  // With the window hidden or minimized every animation pauses (023 BR-19); the page cannot see it is hidden because throttling is off for the voice.
  useEffect(
    () =>
      window.desktop.onWindowShown((shown) => {
        if (shown) delete document.documentElement.dataset.windowHidden
        else document.documentElement.dataset.windowHidden = ''
      }),
    []
  )

  // A server that fell back to needing a login is noticed once per session (spec 051 AC-4.6); the set lives only in this window.
  const loginSeen = useRef<{ prev: McpServerStatus[]; noticed: ReadonlySet<string> }>({ prev: [], noticed: new Set() })
  useEffect(() => {
    const { names, noticed } = loginNotices(loginSeen.current.prev, state.mcp, loginSeen.current.noticed)
    loginSeen.current = { prev: state.mcp, noticed }
    for (const name of names) {
      playUISound('notification')
      setReminders((list) => [...list, { id: Date.now() + Math.random(), title: t('mcp.state.needsLogin'), body: t('notice.mcp.needsLogin', { name }) }])
    }
  }, [state.mcp, t])

  const hasVault = !!settings?.activeVault
  const companies = settings?.companies ?? []
  const shownCompany = companies.find((c) => c.id === companyId) ?? companies[0] ?? null
  // Chats with a company's agents live under Empresas, not in the Chat tab.
  const agents = settings?.agents ?? []
  const chatThreads = listableThreads(state.threads, agents)
  const companyThreads = state.threads.filter((t) => isCompanyThread(t.agentId, agents))
  const chatThread = state.thread && !isCompanyThread(state.thread.agentId, agents) ? state.thread : null
  // The coordinator treats a Do run as attended while its conversation is the one on screen (spec 057 AC-6.4).
  const shownThreadId = mode === 'chat' ? (chatThread?.id ?? null) : null
  useEffect(() => {
    void request({ method: 'recommendation.open', threadId: shownThreadId }).catch(() => {})
  }, [shownThreadId])
  // "Preguntale a Alma" talks to a regular agent: a company's thread is not where these questions go.
  const newAskThread = async (): Promise<void> => {
    const current = settings ?? (await window.desktop.settings.get())
    const thread = await request<Thread>({ method: 'threads.create', agentId: current.defaultAgentId, workspace: current.defaultWorkspace })
    dispatch({ type: 'open', thread })
  }
  const openAsk = (side: AskSide): void => {
    setAskOpen(side, true)
    if (!chatThread) void newAskThread()
  }
  // The same small floating chat in Home, Companies and the Vault (spec 081 BR-6). The Vault keeps its own thread and attachments.
  const askPanel = (side: AskSide | 'vault'): React.JSX.Element => {
    const thread = side === 'vault' ? state.thread : chatThread
    const close = side === 'vault' ? () => setVaultChat(false) : () => setAskOpen(side, false)
    const agent = thread ? agents.find((a) => a.id === thread.agentId) : undefined
    return (
      <AskAlmaPanel
        place={side}
        context={side === 'vault' ? { note: vault.active ?? undefined } : { company: shownCompany?.name }}
        threadId={thread?.id ?? null}
        empty={!!thread && thread.messages.length === 0}
        onNew={() => void (side === 'vault' ? newThread() : newAskThread())}
        onClose={close}
        onOpenInChat={
          thread
            ? () => {
                close()
                setMode('chat')
                void openThread(thread.id)
              }
            : undefined
        }
        menu={
          thread && settings ? (
            <div className="ask-float-menu-info">
              {agent && <span className="muted small">{t('ask.agent')}: {agent.name}</span>}
              <ModelPicker
                settings={settings}
                agent={agent}
                value={thread.model}
                disabled={state.running.includes(thread.id)}
                onChange={(model) => void request({ method: 'threads.update', threadId: thread.id, model })}
              />
            </div>
          ) : undefined
        }
      >
        {thread && renderChat(thread, true, true)}
      </AskAlmaPanel>
    )
  }
  // A side chat takes the right edge: the floating robot moves out of its way.
  const sideChat = (mode === 'home' && askOpen.home) || (mode === 'companies' && askOpen.companies) || (mode === 'vault' && vaultChat)
  useEffect(() => {
    document.body.classList.toggle('side-chat-open', sideChat)
  }, [sideChat])
  const renderChat = (thread: Thread, compact?: boolean, bare?: boolean): React.JSX.Element => (
    <ChatView
      key={thread.id}
      compact={compact}
      bare={bare}
      thread={thread}
      settings={settings!}
      drafts={state.drafts}
      running={state.running.includes(thread.id)}
      approvals={state.approvals.filter((a) => a.threadId === thread.id)}
      error={state.errors[thread.id]}
      onDismissError={() => dispatch({ type: 'dismissError', threadId: thread.id })}
      onUpdateSettings={updateSettings}
      onOpenSettings={() => setSettingsOpen(true)}
      attachments={attachments}
      onAttach={attach}
      onRemoveAttachment={(id) => setAttachments((list) => list.filter((a) => a.id !== id))}
      onClearAttachments={() => setAttachments([])}
      notice={noticeText}
    />
  )

  useEffect(() => {
    // Only once the asked vault is active: switching resets the tabs, so opening earlier lost the note (076 AC-4.7).
    const note = settings ? pendingNoteFor(pendingNote, settings.activeVault) : null
    if (!note) return
    vault.open(note)
    setPendingNote(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings?.activeVault, pendingNote])

  const openSettings = (tab?: SettingsTab): void => {
    setSettingsTab(tab)
    setSettingsOpen(true)
  }

  const defaultProvider = settings?.agents.find((a) => a.id === settings.defaultAgentId)?.provider
  const providerState = defaultProvider && defaultProvider !== 'ollama' ? settings?.providers[defaultProvider] : undefined
  const notice = justOnboarded && settings ? firstChatNotice({ name: settings.onboarding.profile.name, defaultAgentProviderHasKey: !!(providerState?.hasKey || providerState?.fromEnv) }) : 'none'
  const noticeText = notice === 'greeting' ? t('onboarding.greeting', { name: settings?.onboarding.profile.name ?? '' }) : notice === 'no-key' ? t('onboarding.noKeyHint') : undefined

  const finishOnboarding = (to?: LinkTarget): void => {
    setJustOnboarded(true)
    if (to === 'vault') setMode('vault')
  }

  const settingsDialog =
    settingsOpen && settings ? (
      <SettingsDialog
        initialTab={settingsTab}
        settings={settings}
        mcp={state.mcp}
        telegram={state.telegram}
        whatsapp={state.whatsapp}
        onChange={updateSettings}
        onSettingsReplaced={setSettings}
        onClose={() => setSettingsOpen(false)}
        onReopenOnboarding={() => {
          setSettingsOpen(false)
          void updateSettings({ onboarding: reopen(settings.onboarding) })
        }}
      />
    ) : null

  // The first run (or a reopening): the fixed screens instead of the chat, on the same backdrop.
  if (settings?.onboarding.status === 'pending') {
    return (
      <div className="app">
        <Backdrop />
        {windowShown && (
          <OnboardingView settings={settings} voice={state.voice} onUpdate={updateSettings} onSettings={setSettings} onExit={finishOnboarding} onOpenTab={(tab) => openSettings(tab)} />
        )}
        {settingsDialog}
      </div>
    )
  }

  // Alma's browser docked on the right (spec 055): a third column, or over the chat column in a narrow window; reminders and cards keep left of it.
  const docked = panel.layout !== null
  const inset = panel.layout?.mode === 'side' ? panel.layout.width : panel.layout?.mode === 'rail' ? 44 : 0
  const dockStyle = docked ? ({ '--browser-panel-width': `${inset}px`, '--dock-inset': `${inset}px` } as React.CSSProperties) : undefined
  return (
    <div className={`app${docked ? ' has-dock' : ''}${panel.layout?.mode === 'cover' ? ' dock-cover' : ''}`} style={dockStyle}>
      <Backdrop />
      <Sidebar
        mode={mode}
        onMode={setMode}
        recommendationBadge={recommendationPanel?.badge ?? 0}
        vaultPane={
          settings && hasVault ? (
            <VaultSidebar
              settings={settings}
              entries={vault.entries}
              activePath={vault.active}
              status={state.knowledge}
              onOpen={(path) => vault.open(path)}
              onRenamed={(from, to) => {
                vault.renamed(from, to)
                void window.desktop.remote.moveExclusions(from, to).catch(() => undefined)
              }}
              onDeleted={vault.deleted}
              onSearch={() => setVaultPanel('search')}
              onKnowledge={() => setVaultPanel('knowledge')}
              onNewDrawing={() => void vault.createDrawing()}
              onAsk={(path) => void fileAttachment(path).then(attach)}
              onSwitchVault={switchVault}
              onCreateVault={() => void createDefaultVault()}
              onOpenFolder={() => void openFolderAsVault()}
            />
          ) : (
            <p className="muted small pad">{t('app.noVault')}</p>
          )
        }
        companiesPane={
          <nav className="company-list" aria-label={t('common.companies')}>
            {companies.map((c) => (
              <button
                key={c.id}
                className={`company-row${c.id === shownCompany?.id ? ' active' : ''}`}
                style={{ '--company': c.color } as React.CSSProperties}
                onClick={() => setCompanyId(c.id)}
              >
                <span className="company-dot" aria-hidden />
                <span className="grow ellipsis">{c.name}</span>
                <span className="muted small">{c.members.length}</span>
              </button>
            ))}
            <button className="ghost small" onClick={() => openSettings('teams')}>
              {t('app.newCompany')}
            </button>
          </nav>
        }
        homePane={settings ? <HomeSidebar settings={settings} home={home} onAdd={() => (setMode('home'), setHomeAdding(true))} /> : null}
        threads={chatThreads}
        activeId={chatThread?.id ?? null}
        running={state.running}
        approvals={state.approvals}
        mcp={state.mcp}
        agents={settings?.agents ?? []}
        onSelect={(id) => void openThread(id)}
        onNew={() => void newThread()}
        onDelete={(id) => void deleteThread(id)}
        onOpenSettings={() => openSettings()}
        routineCount={settings?.routines.length ?? 0}
        voiceEnabled={!!settings?.voice.enabled}
        voiceState={state.voice.state}
        onOpenRoutines={() => setRoutinesOpen(true)}
        inboxCount={state.externalInbox + state.requestsWaiting}
        onOpenInbox={() => setInboxOpen(true)}
      />
      {mode === 'recommendations' ? (
        <RecommendationsView
          view={recommendationPanel}
          onEnable={() => settings && void updateSettings({ recommendations: acceptRecommendationPatch(settings.recommendations, { enabled: true }) })}
          onOpenChat={(id) => {
            setMode('chat')
            void openThread(id)
          }}
        />
      ) : mode === 'home' && settings ? (
        <div className="ask-shell">
          <HomeView
            settings={settings}
            home={home}
            onUpdateSettings={updateSettings}
            onOpenSettings={() => openSettings('home')}
            onOpenChat={() => setMode('chat')}
            adding={homeAdding}
            onAdding={setHomeAdding}
          />
          {askOpen.home ? askPanel('home') : <AskAlmaFab place="home" onOpen={() => openAsk('home')} />}
        </div>
      ) : mode === 'companies' && settings ? (
        <div className="ask-shell">
          <CompaniesView
            settings={settings}
            companyId={shownCompany?.id ?? null}
            threads={companyThreads}
            activeId={state.activeId}
            running={state.running}
            approvals={state.approvals}
            chat={state.thread && isCompanyThread(state.thread.agentId, agents) ? renderChat(state.thread) : null}
            onOpenThread={(threadId) => void openThread(threadId)}
            onDeleteThread={(threadId) => void deleteThread(threadId)}
            onOpenSettings={() => openSettings('teams')}
            onPatchCompany={(next) => void updateSettings({ companies: settings.companies.map((c) => (c.id === next.id ? next : c)) })}
            onOpenVault={(path, note) => {
              if (settings.activeVault !== path) switchVault(path)
              setMode('vault')
              if (note) {
                if (settings.activeVault === path) vault.open(note)
                else setPendingNote({ vault: path, note })
              }
            }}
          />
          {askOpen.companies ? askPanel('companies') : <AskAlmaFab place="companies" onOpen={() => openAsk('companies')} />}
        </div>
      ) : mode === 'vault' ? (
        settings && hasVault ? (
          <div className="ask-shell">
            <VaultView
              settings={settings}
              vault={vault}
              status={state.knowledge}
              version={state.vaultVersion}
              panel={vaultPanel}
              onPanel={setVaultPanel}
              onAsk={attach}
              onToggleChat={() => setVaultChat(!vaultChat)}
              chatOpen={vaultChat}
            />
            {vaultChat ? askPanel('vault') : <AskAlmaFab place="vault" onOpen={() => setVaultChat(true)} />}
          </div>
        ) : (
          <VaultWelcome onCreate={() => void createDefaultVault()} onOpenFolder={() => void openFolderAsVault()} />
        )
      ) : chatThread && settings ? (
        renderChat(chatThread)
      ) : (
        <main className="empty-state">
          {noticeText && <p className="onboarding-notice" role="status">{noticeText}</p>}
          <h1>{t('common.appName')}</h1>
          <p>{t('app.empty.tagline')}</p>
          <button className="primary" onClick={() => void newThread()}>
            {t('common.newConversation')}
          </button>
          {settings && (['anthropic', 'xai', 'deepseek', 'vercel', 'meta'] as const).every((p) => !settings.providers[p].hasKey && !settings.providers[p].fromEnv) && (
            <p className="hint">
              {t('app.empty.firstKey')}{' '}
              <button className="link" onClick={() => setSettingsOpen(true)}>
                {t('common.settings')}
              </button>
              .
            </p>
          )}
        </main>
      )}
      <BrowserDock panel={panel} />
      {settings && <VoiceLayer settings={settings} status={state.voice} />}
      <RobotDock voice={state.voice.state} running={state.running.length > 0} section={mode} />
      <InputRequests />
      {reminders.length > 0 && (
        <div className="reminder-stack" role="status" aria-live="assertive">
          {reminders.map((reminder) => (
            <div key={reminder.id} className="reminder-toast">
              <Icon icon={AlarmClock} size="sm" />
              <div className="grow">
                <strong>{reminder.title}</strong>
                <div>{reminder.body}</div>
              </div>
              <button className="icon-button" title={t('common.close')} onClick={() => setReminders((list) => list.filter((r) => r.id !== reminder.id))}>
                <Icon icon={X} size="sm" />
              </button>
            </div>
          ))}
        </div>
      )}
      {inboxOpen && <ExternalInboxDialog onClose={() => setInboxOpen(false)} />}
      {routinesOpen && settings && (
        <RoutinesDialog
          settings={settings}
          state={state.routines}
          onChange={updateSettings}
          onOpenThread={(threadId) => void openThread(threadId)}
          onClose={() => setRoutinesOpen(false)}
        />
      )}
      {settingsDialog}
    </div>
  )
}
