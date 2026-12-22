// The browser's brain in main (spec 036, 037): one browser run at a time, every rule applied here, the engine behind an interface so a test fakes it.
// No `electron` import: only engine.ts, window.ts and the Electron parts of index.ts touch it.
import type { AuditEvent } from '../../shared/audit'
import type { BrowserBarState } from '../../shared/browser/bar'
import type { AnyBrowserRequest, BrowserActionRequest, BrowserHostRequest, BrowserRun } from '../../shared/browser/host'
import { decideDownload, decideUpload, sizeLabel } from '../../shared/browser/files'
import { type HandoffEvent, type HandoffOutcome, type HandoffState, nextHandoff } from '../../shared/browser/handoff'
import { ACTIONS_PER_RUN, BROWSER_LIMITS, HANDOFF_WAIT_MS } from '../../shared/browser/limits'
import { canKeepLogins, cleaningPlan, type KeepQuestion, keepQuestions, type SavedEntry, siteKey, SSO_PROVIDERS } from '../../shared/browser/logins'
import { buildOutline, findInOutline, isStale, type AxNode, type Outline } from '../../shared/browser/outline'
import type { BrowserErrorCode, BrowserNote, BrowserReply } from '../../shared/browser/reply'
import type { RequestVerdict } from '../../shared/browser/request'
import { waitUntilSettled } from '../../shared/browser/settle'
import { classifySite, decideEntry } from '../../shared/browser/sites'
import { type ControlFacts, displayValue, type FilledField, isSubmission, submissionCard } from '../../shared/browser/submit'
import { fieldRefusal, isAllowedKey } from '../../shared/browser/typing'
import { normalizeTypedAddress, type TypedAddress } from '../../shared/browser/dock'
import { checkUrl, hostMatches, type LoadFailure } from '../../shared/browser/url'
import { actionsAllowed } from '../../shared/browser/watch'
import { isYoutubeAudioUrl, youtubePageKey } from '../../shared/youtube-play'
import { doClosedHosts, doUsesPersistent } from '../../shared/recommendation/browser'
import { maskSecrets } from '../../shared/attach/secrets'
import type { Settings } from '../../shared/types'
import type { PanelCommands } from './panel-ipc'
import { PERSISTENT_PARTITION } from './session'
import type { BrowserFlowPort } from './youtube-play'

export type Refusal = Extract<RequestVerdict, { allow: false }>['reason']

/** What the engine's session asks the manager: the live rules, and what happened that the next result must say. */
export interface EngineRules {
  current(): { blocked: string[]; allowed: string[]; entered: ReadonlySet<string> }
  note(kind: BrowserNote): void
  refused(reason: Refusal, host: string): void
  /** True only while `browser_submit` clicks: the one top-level navigation that may send data (037 AC-2.5). */
  submitting(): boolean
  /** Downloads are kept (and judged) only in an attended run with the actions on; otherwise the session cancels them (037 AC-5.1). */
  downloadsOn(): boolean
  /** A download the engine allowed: its bytes, or only its size when it is over the limit (not read at all). The manager decides, saves or drops. */
  downloaded?(file: { name: string; bytes: Uint8Array } | { name: string; tooBig: number }): Promise<void>
}

/** What the engine found out about a control; facts only, never a field's value (037 AC-1.2, AC-2.4). */
export interface ControlProbe {
  found: boolean
  visible: boolean
  covered: boolean
  disabled: boolean
  role: string
  name: string
  type?: string
  autocomplete?: string
  insideForm: boolean
  /** The identity of the form the control belongs to. */
  formKey: string
  formDestinationHost?: string
  /** A digest of the values of the form's fields: it says they changed, never what they are. */
  valuesKey: string
  /** A `select`: its visible labels. */
  options?: string[]
}

/** Input to the page: real events only, to the node the manager resolved from a reference (037 BR-2). */
export interface PageActions {
  probe(nodeId: number): Promise<ControlProbe>
  /** Scrolls into view and clicks once at the center. */
  click(nodeId: number): Promise<void>
  focus(nodeId: number): Promise<void>
  /** Selects the old value of the focused field. */
  selectContent(): Promise<void>
  insertText(text: string): Promise<void>
  /** One allowed key, or one printable character (the secret sink). */
  key(key: string): Promise<void>
  focusInfo(): Promise<{ insideForm: boolean; role: string; name: string; type?: string; formDestinationHost?: string }>
  chooseOption(nodeId: number, label: string): Promise<void>
  setFiles(nodeId: number, path: string): Promise<void>
  window(): { visible: boolean; minimized: boolean }
}

export interface EnginePage {
  load(url: string, signal: AbortSignal): Promise<{ finalUrl: string; title: string } | { failed: LoadFailure | 'file' }>
  tree(): Promise<AxNode[]>
  /** The JPEG of the visible part. */
  screenshot(): Promise<Buffer>
  scroll(to: 'up' | 'down' | 'top' | 'bottom', screens: number): Promise<{ percent: number; more: boolean }>
  currentUrl(): string
  title(): string
  setStatus(key: string, params?: Record<string, string>): void
  /** The card of AC-4.9 in the window's bar. */
  /** Sound on or off for the page; the manager keeps it off except for the YouTube tool's own page (spec 046 AC-7.3). */
  setAudio?(on: boolean): void
  /** The page is making sound now (spec 046 AC-7.13). */
  audible?(): boolean
  askEntry(host: string, category: string, typed?: boolean): Promise<'allow' | 'deny'>
  onClosedByPerson(cb: () => void): void
  onStop(cb: () => void): void
  destroy(): void
  /** Spec 037; absent in an engine that only reads. */
  acting?: PageActions
  /** The keep-login card of AC-4.3 and AC-4.7, in the bar. */
  askKeep?(question: KeepQuestion): Promise<'keep' | 'not-now'>
  /** The hand-over strip: a reason (possibly empty) while the person has the browser, `null` when it is given back. */
  setHandoff?(reason: string | null): void
  onTakeControl?(cb: () => void): void
  onGiveBack?(cb: () => void): void
  /** Spec 055: an Alma call is running (AC-5.2); the panel disables what the person must not touch meanwhile. */
  setBusy?(busy: boolean): void
  /** The refusal shown under the address box; `null` clears it (AC-4.2, AC-4.4, AC-4.5). */
  setAddressNote?(note: { key: string } | null): void
  /** What the panel's own surface tells the manager: a shortcut of the page, or any navigation (AC-4.12). */
  onPanelEvent?(cb: (event: PanelEvent) => void): void
  /** The page's own history, started by the person. They may return a promise that settles when the navigation ended. */
  goBack?(): void | Promise<void>
  goForward?(): void | Promise<void>
  reload?(): void | Promise<void>
  stopLoading?(): void
  /** The parts of the panel main owns and the manager only forwards (the slot, focus, the card answers). */
  surface?: PanelSurface
}

export type PanelEvent =
  | { kind: 'navigate'; address: string }
  | { kind: 'back' | 'forward' | 'reload' | 'stop-loading' }
  /** Any navigation, whoever started it: restarts the idle timer (AC-4.12). */
  | { kind: 'navigated' }

export interface PanelSurface {
  setSlot(raw: unknown): void
  focusPage(): void
  state(): BrowserBarState | null
  answerEntry(allow: boolean): void
  answerKeep(keep: boolean): void
}

/** The persistent session's storage, by site (037 AC-4.2, AC-4.4, AC-4.8). */
export interface PersistentStorage {
  hosts(): Promise<string[]>
  deleteHosts(hosts: string[]): Promise<void>
  eraseAll(): Promise<void>
}

export interface Engine {
  create(partitionName: string, rules: EngineRules, showWindow: boolean, persistent?: boolean): Promise<EnginePage>
  persistentStorage?(): PersistentStorage
}

/** What the attachment store gives the browser (030): downloads in, uploads out. */
export interface BrowserAttachments {
  save(threadId: string, file: { name: string; bytes: Uint8Array }): Promise<{ id: string; name: string; size: number }>
  has(threadId: string, id: string): boolean
  ids(threadId: string): string[]
  pathOf(threadId: string, id: string): string | undefined
  info(path: string): Promise<{ name: string; size: number }>
}

export interface ManagerDeps {
  engine: Engine
  settings(): Settings
  audit(event: AuditEvent): void
  now(): number
  /** A timer; returns its cancel. */
  after(ms: number, fn: () => void): () => void
  /** The person pressed Stop in the window: cancel the run exactly as the chat's Stop does (spec 002). */
  stopRun?(threadId: string): void
  /** What this build can do (037 AC-4.10). */
  buildFacts?(): { cookieEncryption: boolean }
  /** 054's registry: where a value the person typed in a card arrives, once. */
  registerSink?(requestId: string, sink: { accept(value: string): Promise<'ok' | 'rejected'>; discard(): void }): void
  newId?(): string
  /** The person chose «Keep»: the site or provider goes on the saved list. */
  saveLogin?(entry: SavedEntry): void
  /** «Borrar mi historial»: the saved list and the «Always allow» list go too. */
  clearSensitive?(): void
  attachments?: BrowserAttachments
  workspaceOf?(threadId: string): string
  /** The path with links and junctions resolved. */
  realPath?(path: string): Promise<string>
}

interface Snapshot {
  kind: 'submit' | 'upload' | 'act'
  nodeId: number
  facts: string
  fields: number
  path?: string
  size?: number
}

interface Session {
  run: BrowserRun
  page: EnginePage
  partition: string
  persistent: boolean
  pages: number
  entered: Set<string>
  notes: BrowserNote[]
  hasPage: boolean
  /** The YouTube tool started this page's sound (046 Q29): it holds only while the page stays on youtube.com. */
  music?: boolean
  /** The page the sound was turned on for: another video or page ends it (046 AC-7.3, AC-7.14). */
  musicVideo?: string
  cancelSound?: () => void
  outline?: Outline
  fingerprint?: string
  pageGen: number
  refusal?: { reason: Refusal; host: string }
  inflight?: { controller: AbortController; reason?: 'stop' | 'timeout' | 'closed' }
  cancelIdle?: () => void
  actions: number
  typed: Map<number, FilledField>
  typedUrl: string
  snapshots: Map<string, Snapshot>
  submitting: boolean
  handoff: HandoffState
  personWait?: Promise<HandoffOutcome>
  personResolve?: (outcome: HandoffOutcome) => void
  cancelHandoffTimer?: () => void
  handoffHosts: Set<string>
  sinks: Set<{ close(): void }>
  downloads: { id: string; name: string; size: number }[]
  usedLogin: Set<string>
  keepAsked: Set<string>
  keepProviders: Set<string>
  /** Fields the engine marked as password, card or one-time code in the last outline. */
  hiddenIds: Set<number>
  /** A load or command the person started in the panel (spec 055): Stop loading aborts it and nothing else. */
  personLoad?: AbortController
  /** A panel command is running: what the page reports meanwhile is for the panel, never for Alma's next result (AC-4.7). */
  personCmd: boolean
  /** Approvals of this Do run waiting for the person (057 AC-6.20). */
  approvals: number
  controls?: { stop(): void; take(): void; give(): void; close(): void }
}

/** The note under the address box for each way a typed address is refused (AC-4.4, AC-4.5); an empty box says nothing. */
const ADDRESS_REFUSAL: Record<Extract<TypedAddress, { ok: false }>['reason'], string | undefined> = {
  empty: undefined,
  'not-an-address': 'browser.dock.refused.notAddress',
  scheme: 'browser.dock.refused.scheme',
  'windows-path': 'browser.dock.refused.windowsPath',
  malformed: 'browser.dock.refused.malformed'
}
const refusalKey = (reason: Refusal): string => (reason === 'private' || reason === 'dns-private' ? 'browser.dock.refused.private' : reason === 'own-list' ? 'browser.dock.refused.ownList' : 'browser.dock.refused.category')
const whyKey = (why: 'private' | 'own-list' | 'category'): string => (why === 'own-list' ? 'browser.dock.refused.ownList' : why === 'category' ? 'browser.dock.refused.category' : 'browser.dock.refused.private')

const DENIED: BrowserErrorCode[] = ['private', 'category', 'own-list', 'entry-denied', 'limit', 'switch-off', 'bad-url', 'in-use', 'no-actions', 'action-limit', 'window-hidden', 'use-submit', 'key-refused', 'secret-field', 'not-secret-field', 'upload-outside', 'upload-secret-name', 'upload-executable']
const fail = (code: BrowserErrorCode, extra: { category?: string; options?: string[]; limit?: number } = {}): BrowserReply => ({ ok: false, code, ...extra })
const hostOf = (url: string): string => {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^\[|\]$/g, '')
  } catch {
    return ''
  }
}
const originOf = (url: string): string => {
  try {
    return new URL(url).origin
  } catch {
    return ''
  }
}
const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, Math.floor(value)))
const TEXTUAL = new Set(['textbox', 'searchbox', 'combobox', 'spinbutton'])

export class BrowserManager {
  private session: Session | undefined
  private counter = 0
  private cleaning: Promise<void> = Promise.resolve()

  constructor(private readonly deps: ManagerDeps) {}

  async handle(request: AnyBrowserRequest): Promise<{ ok: boolean; message: string }> {
    if (request.action === 'browser.session.erase') return this.reply0(await this.erase())
    if (request.action === 'browser.window') return this.reply0(this.windowState())
    if (request.action === 'browser.approval') {
      this.approvalPending(request.threadId, request.pending)
      return { ok: true, message: '' }
    }
    const isAct = isActionRequest(request)
    const reply = isAct ? await this.act(request) : await this.dispatch(request)
    if (!isAct) this.writeAudit(request, reply)
    const session = this.session
    if (session && session.run.threadId === request.run.threadId && request.action !== 'browser.close') this.touch(session)
    return { ok: reply.ok, message: JSON.stringify(reply) }
  }

  /** The settings changed: a persistent session that no longer has the right to be (keep logins off, or a Do run's flag removed) ends at once (057 AC-6.24). */
  settingsChanged(): void {
    const s = this.session
    if (!s?.persistent) return
    const { keepLogins, saved } = this.deps.settings().browser
    const build = this.deps.buildFacts?.() ?? { cookieEncryption: false }
    if (!keepLogins || !canKeepLogins(build) || (s.run.do && !doUsesPersistent(saved, build, keepLogins))) this.destroy(s)
  }

  /** 057 AC-6.20: an approval of a Do run is waiting (or was answered, denied or expired): the idle timer pauses and starts again. */
  approvalPending(threadId: string, pending: boolean): void {
    const s = this.session
    if (!s || s.run.threadId !== threadId || !s.run.do) return
    s.approvals = Math.max(0, s.approvals + (pending ? 1 : -1))
    this.touch(s)
  }

  closeAll(): void {
    if (this.session) this.destroy(this.session)
  }

  /** At app start: what a crash left in the persistent session goes, except the saved logins (037 AC-4.2). */
  async cleanOnStart(): Promise<void> {
    const storage = this.deps.engine.persistentStorage?.()
    if (!storage) return
    const config = this.deps.settings().browser
    const saved = config.keepLogins && canKeepLogins(this.deps.buildFacts?.() ?? { cookieEncryption: false }) ? config.saved : []
    const plan = cleaningPlan({ hosts: await storage.hosts() }, saved, { keepProviders: [] })
    if (plan.delete.length) await storage.deleteHosts(plan.delete)
  }

  /** «Forget» in Settings (037 AC-4.4): the site's cookies and storage go at once. `all` forgets every site. */
  async forget(target: SavedEntry | 'all'): Promise<void> {
    // A run using the login ends its use at once; its next page loads without it (057 AC-6.24).
    if (this.session?.persistent) this.destroy(this.session)
    const storage = this.deps.engine.persistentStorage?.()
    if (!storage) return
    if (target === 'all') return storage.eraseAll()
    const wanted = target.provider ? SSO_PROVIDERS.find((p) => p.provider === target.provider)?.hosts ?? [] : [siteKey(target.host)]
    const hosts = (await storage.hosts()).filter((host) => wanted.some((entry) => hostMatches(entry, host)))
    if (hosts.length) await storage.deleteHosts(hosts)
  }

  private reply0(reply: BrowserReply): { ok: boolean; message: string } {
    return { ok: reply.ok, message: JSON.stringify(reply) }
  }

  /** «Borrar mi historial» (037 AC-4.8). */
  private async erase(): Promise<BrowserReply> {
    if (this.session) this.destroy(this.session)
    await this.deps.engine.persistentStorage?.().eraseAll()
    this.deps.clearSensitive?.()
    return { ok: true, url: '', title: '', outline: '', notes: [] }
  }

  private windowState(): BrowserReply {
    const s = this.session
    const state = s?.page.acting?.window()
    return { ok: true, url: '', title: '', outline: '', notes: [], window: { open: !!s, visible: !!state && actionsAllowed(state) } }
  }

  /** For the tools of 037: a reference is valid only while the page is the one the outline was built from (AC-1.12). */
  async checkRef(run: BrowserRun, ref: string): Promise<'ok' | 'stale-ref' | 'in-use' | 'no-page'> {
    const s = this.session
    if (s && s.run.threadId !== run.threadId) return 'in-use'
    if (!s || !s.hasPage || !s.outline) return 'no-page'
    const fingerprint = `${s.page.currentUrl()}\n${JSON.stringify(await s.page.tree())}`
    if (fingerprint !== s.fingerprint) {
      s.fingerprint = fingerprint
      s.pageGen++
    }
    return isStale(ref, s.outline, s.pageGen) ? 'stale-ref' : 'ok'
  }

  private async dispatch(request: BrowserHostRequest): Promise<BrowserReply> {
    if (!this.deps.settings().browser.enabled) return fail('switch-off')
    switch (request.action) {
      case 'browser.open':
        return this.open(request)
      case 'browser.close':
        if (this.session?.run.threadId === request.run.threadId) this.destroy(this.session)
        return { ok: true, url: '', title: '', outline: '', notes: [] }
      default: {
        const s = this.session
        if (s && s.run.threadId !== request.run.threadId) return fail('in-use')
        if (!s || !s.hasPage) return fail('no-page')
        const person = await this.personGate(s)
        if (person) return person
        return this.onPage(s, request)
      }
    }
  }

  private async onPage(s: Session, request: Exclude<BrowserHostRequest, { action: 'browser.open' | 'browser.close' }>): Promise<BrowserReply> {
    if (request.action === 'browser.look') {
      s.page.setStatus('browser.status.looking')
      const done = await this.guarded(s, undefined, () => s.page.screenshot())
      return 'code' in done ? fail(done.code) : this.reply(s, done.value.toString('base64'))
    }
    if (request.action === 'browser.scroll') {
      s.page.setStatus('browser.status.scrolling')
      const done = await this.guarded(s, undefined, () => s.page.scroll(request.to, clamp(request.screens, BROWSER_LIMITS.screensMin, BROWSER_LIMITS.screensMax)))
      return 'code' in done ? fail(done.code) : { ...this.reply(s, ''), scroll: done.value } as BrowserReply
    }
    s.page.setStatus(request.action === 'browser.find' ? 'browser.status.finding' : 'browser.status.reading')
    const maxChars = clamp(request.maxChars, BROWSER_LIMITS.outlineMin, BROWSER_LIMITS.outlineMax)
    const done = await this.guarded(s, undefined, (signal) => this.snapshot(s, signal, maxChars))
    if ('code' in done) return fail(done.code)
    if (request.action === 'browser.find') return this.reply(s, findInOutline(done.value, request.query, request.role, maxChars).text)
    return this.reply(s, done.value.text)
  }

  private async open(request: Extract<BrowserHostRequest, { action: 'browser.open' }>): Promise<BrowserReply> {
    const { run } = request
    const checked = checkUrl(request.url)
    if (!checked.ok) return fail('bad-url')
    const host = checked.url.hostname.toLowerCase().replace(/^\[|\]$/g, '')
    let s = this.session
    if (s && s.run.threadId !== run.threadId) return fail('in-use')
    if (s) {
      const person = await this.personGate(s)
      if (person) return person
    }
    if (s && s.pages >= BROWSER_LIMITS.pages) return fail('limit')
    const config = this.deps.settings().browser
    const verdict = classifySite(host, config)
    const asked = request.entry !== undefined && hostMatches(request.entry.host, host)
    const decision = decideEntry(verdict, s?.entered ?? new Set(), run, asked, host)
    if (decision === 'blocked' && verdict.blocked) return this.blockedReply(verdict.why, verdict)
    if (!s) {
      try {
        s = await this.create(run)
      } catch {
        return fail('load-failed')
      }
    }
    if (decision === 'needs-card') {
      const category = verdict.blocked && verdict.why.kind === 'category' ? verdict.why.category : ''
      const answer = await this.guarded(s, undefined, () => s.page.askEntry(host, category))
      if ('code' in answer) return fail(answer.code)
      if (answer.value === 'deny') return fail('entry-denied')
      s.entered.add(host)
      this.deps.audit({ action: 'browser.blocked.override', actor: 'agent', target: host, outcome: 'ok', detail: { host, category } })
    }
    s.pages++
    s.page.setStatus('browser.status.opening', { host })
    s.refusal = undefined
    const loaded = await this.guarded(s, BROWSER_LIMITS.loadMs, (signal) => s.page.load(checked.url.href, signal))
    if ('code' in loaded) return fail(loaded.code)
    const result = loaded.value
    if ('failed' in result) return this.failure(s, result.failed)
    this.syncAudio(s)
    // A second look at where the load ended: nothing the filter missed is read.
    const finalVerdict = classifySite(hostOf(result.finalUrl), config)
    if (finalVerdict.blocked && !(finalVerdict.why.kind === 'category' && [...s.entered].some((e) => hostMatches(e, hostOf(result.finalUrl))))) return this.blockedReply(finalVerdict.why, finalVerdict)
    s.hasPage = true
    s.fingerprint = undefined
    s.typed.clear()
    s.snapshots.clear()
    this.noteSavedLogin(s, hostOf(result.finalUrl))
    const maxChars = clamp(request.maxChars, BROWSER_LIMITS.outlineMin, BROWSER_LIMITS.outlineMax)
    s.page.setStatus('browser.status.reading')
    const outline = await this.guarded(s, undefined, (signal) => this.snapshot(s, signal, maxChars))
    return 'code' in outline ? fail(outline.code) : this.reply(s, outline.value.text)
  }

  /** A saved login used in this run: the window says so, once per site, and the audit has the host (037 AC-4.5). */
  private noteSavedLogin(s: Session, host: string): void {
    if (!s.persistent || !host) return
    const saved = this.deps.settings().browser.saved
    const hit = saved.find((entry) => !entry.provider && hostMatches(siteKey(entry.host), host) && (!s.run.do || entry.forRecommended === true))
    if (!hit || s.usedLogin.has(siteKey(hit.host))) return
    s.usedLogin.add(siteKey(hit.host))
    s.page.setStatus('browser.status.usingLogin', { host })
    this.deps.audit({ action: 'browser.session.use', actor: 'agent', target: host, outcome: 'ok', detail: { host } })
  }

  private blockedReply(why: Extract<ReturnType<typeof classifySite>, { blocked: true }>['why'], _verdict: unknown): BrowserReply {
    if (why.kind === 'private') return fail('private')
    if (why.kind === 'own-list') return fail('own-list')
    return fail('category', { category: why.category })
  }

  private failure(s: Session, failed: LoadFailure | 'file'): BrowserReply {
    if (s.refusal) {
      const { reason, host } = s.refusal
      if (reason === 'private' || reason === 'dns-private') return fail('private')
      if (reason === 'own-list') return fail('own-list')
      const verdict = classifySite(host, this.deps.settings().browser)
      return fail('category', verdict.blocked && verdict.why.kind === 'category' ? { category: verdict.why.category } : {})
    }
    switch (failed) {
      case 'file':
        return fail('file')
      case 'offline':
      case 'dns':
      case 'certificate':
      case 'timeout':
      case 'refused':
        return fail(failed)
      default:
        return fail('load-failed')
    }
  }

  private reply(s: Session, outline: string): BrowserReply {
    const downloads = s.downloads.splice(0)
    return {
      ok: true,
      url: s.page.currentUrl(),
      title: s.page.title(),
      outline,
      notes: [...new Set(s.notes.splice(0))],
      ...(downloads.length ? { downloads } : {})
    }
  }

  /** The browser as the fixed YouTube flow of spec 046 drives it (Q35): the manager's own open (filter, site rules, limits, one session), a read and one click, no model-facing tool. */
  flowPort(run: BrowserRun, signal: AbortSignal): BrowserFlowPort {
    const mine = (): Session | undefined => (this.session?.run.threadId === run.threadId ? this.session : undefined)
    // Stop ends the step that runs now, as the panel's Stop does.
    const onAbort = (): void => mine()?.inflight?.controller.abort()
    signal.addEventListener('abort', onAbort, { once: true })
    return {
      release: () => signal.removeEventListener('abort', onAbort),
      open: async (url) => {
        if (!this.deps.settings().browser.enabled) return { ok: false, reason: 'browser-off' }
        const request = { action: 'browser.open', run, url, maxChars: BROWSER_LIMITS.outlineMin } as const
        const reply = await this.open(request)
        this.writeAudit(request, reply)
        const s = mine()
        if (s) this.touch(s)
        if (reply.ok) return { ok: true }
        return { ok: false, reason: ['private', 'category', 'own-list', 'entry-denied'].includes(reply.code) ? 'blocked-site' : reply.code === 'timeout' ? 'timeout' : 'other' }
      },
      read: async () => {
        const s = mine()
        if (!s?.hasPage) return undefined
        const done = await this.guarded(s, undefined, async (flight) => {
          await this.settle(s, flight)
          return s.page.tree()
        })
        return 'code' in done ? undefined : { tree: done.value, url: s.page.currentUrl() }
      },
      press: async (nodeId) => {
        const s = mine()
        const acting = s?.page.acting
        if (!s || !acting) return false
        return !('code' in (await this.guarded(s, undefined, () => acting.click(nodeId))))
      },
      unmute: async () => {
        const s = mine()
        if (!s) return
        s.music = isYoutubeAudioUrl(s.page.currentUrl())
        s.musicVideo = youtubePageKey(s.page.currentUrl())
        this.syncAudio(s)
        if (s.music && !s.cancelSound) this.watchSound(s)
      }
    }
  }

  /** Sound is on only for a page the YouTube tool started and only on youtube.com; any move away ends it for good (046 AC-7.3, AC-7.14). */
  private syncAudio(s: Session): void {
    const here = s.page.currentUrl()
    if (s.music && (!isYoutubeAudioUrl(here) || youtubePageKey(here) !== s.musicVideo)) s.music = false
    s.page.setAudio?.(s.music === true)
  }

  /** A page the YouTube tool started that makes sound is not idle (046 AC-7.13, no cap): every poll that hears it restarts the idle timer, so the close comes 5 minutes after the last sound. */
  private watchSound(s: Session): void {
    s.cancelSound = this.deps.after(BROWSER_LIMITS.audiblePollMs, () => {
      s.cancelSound = undefined
      if (this.session !== s || !s.music) return
      if (s.page.audible?.()) this.touch(s)
      this.watchSound(s)
    })
  }

  private settle(s: Session, signal: AbortSignal): Promise<unknown> {
    return waitUntilSettled({
      sample: async () => JSON.stringify(await s.page.tree()),
      now: this.deps.now,
      sleep: (ms) => new Promise<void>((resolve) => this.deps.after(ms, resolve)),
      signal
    }, { maxMs: BROWSER_LIMITS.settleMs })
  }

  /** The tree after the page stopped changing; the numbering restarts when the page is not the one the last outline came from (AC-1.12). */
  private async snapshot(s: Session, signal: AbortSignal, maxChars: number): Promise<Outline> {
    const url = (): string => s.page.currentUrl()
    await this.settle(s, signal)
    const tree = await s.page.tree()
    const fingerprint = `${url()}\n${JSON.stringify(tree)}`
    if (fingerprint !== s.fingerprint) {
      s.fingerprint = fingerprint
      s.pageGen++
    }
    // What Alma typed belongs to the page it typed in (037 AC-3.3).
    if (url() !== s.typedUrl) {
      s.typed.clear()
      s.typedUrl = url()
    }
    const typed = new Map([...s.typed].map(([id, field]) => [id, displayValue(field)]))
    s.hiddenIds = secretIds(tree)
    s.outline = buildOutline(tree, { maxChars, generation: s.pageGen, typed })
    return s.outline
  }

  /** Runs `work` so that Stop, the closing of the window or a time limit ends the wait at once. */
  private async guarded<T>(s: Session, limitMs: number | undefined, work: (signal: AbortSignal) => Promise<T>): Promise<{ value: T } | { code: 'cancelled' | 'timeout' }> {
    const controller = new AbortController()
    const flight: NonNullable<Session['inflight']> = { controller }
    s.inflight = flight
    s.page.setBusy?.(true)
    const cancelTimer = limitMs === undefined ? () => {} : this.deps.after(limitMs, () => {
      flight.reason = 'timeout'
      controller.abort()
    })
    const aborted = new Promise<'aborted'>((resolve) => controller.signal.addEventListener('abort', () => resolve('aborted')))
    try {
      const result = await Promise.race([work(controller.signal), aborted])
      if (controller.signal.aborted || result === 'aborted') return { code: flight.reason === 'timeout' ? 'timeout' : 'cancelled' }
      return { value: result }
    } catch (error) {
      if (controller.signal.aborted) return { code: flight.reason === 'timeout' ? 'timeout' : 'cancelled' }
      throw error
    } finally {
      cancelTimer()
      if (s.inflight === flight) s.inflight = undefined
      s.page.setBusy?.(false)
    }
  }

  // ---------------------------------------------------------------------------------------------
  // Acting (spec 037)

  private async act(request: BrowserActionRequest): Promise<BrowserReply> {
    if (!('run' in request)) return fail('act-failed')
    const s = this.session
    if (s && s.run.threadId !== request.run.threadId) return fail('in-use')
    if (!s || !s.hasPage) return fail('no-page')
    const tool = request.action.replace('browser.', '').replace('.snapshot', '')
    const info = { role: '' }
    let reply: BrowserReply
    try {
      reply = await this.actOn(s, request, info)
    } catch {
      reply = fail('act-failed')
    }
    // A Do run's step is audited by the coordinator, which knows whether the card was allowed (057 AC-6.18); the snapshot is not a step.
    if (request.action === 'browser.act.snapshot' || (s.run.do && ['click', 'type', 'press', 'select'].includes(tool))) return reply
    this.deps.audit({
      action: 'browser.act',
      actor: 'agent',
      target: hostOf(s.page.currentUrl()),
      outcome: reply.ok ? 'ok' : DENIED.includes(reply.code) ? 'denied' : 'error',
      detail: { tool, host: hostOf(s.page.currentUrl()), role: info.role, outcome: reply.ok ? 'ok' : reply.code }
    })
    return reply
  }

  /** The checks every action meets before anything reaches the page, in the order that fails soonest (037 AC-1.9, AC-1.11, AC-6.1, BR-7). */
  private async gate(s: Session, counts: boolean): Promise<BrowserReply | undefined> {
    if (!this.deps.settings().browser.actions || (s.run.kind !== 'attended' && !s.run.do) || !s.page.acting) return fail('no-actions')
    const person = await this.personGate(s)
    if (person) return person
    // A Do run asks at every step instead (057 AC-6.20): no Watch Mode for it.
    if (!s.run.do && !actionsAllowed(s.page.acting.window())) {
      s.page.setStatus('browser.status.hidden')
      return fail('window-hidden')
    }
    if (counts && s.actions >= ACTIONS_PER_RUN) return fail('action-limit', { limit: ACTIONS_PER_RUN })
    return undefined
  }

  /** While the person has the browser the model's calls wait (037 AC-3.4, AC-3.5, BR-7). */
  private async personGate(s: Session): Promise<BrowserReply | undefined> {
    if (s.handoff.kind !== 'person' || !s.personWait) return undefined
    const outcome = await s.personWait
    if (outcome === 'timeout') return fail('handoff-timeout')
    if (outcome === 'cancelled') return fail('cancelled')
    return undefined
  }

  private transition(s: Session, event: HandoffEvent): void {
    const entering = s.handoff.kind !== 'person'
    const { state, outcome } = nextHandoff(s.handoff, event)
    s.handoff = state
    if (entering && state.kind === 'person') {
      s.cancelIdle?.()
      s.handoffHosts.add(hostOf(s.page.currentUrl()))
      s.personWait = new Promise<HandoffOutcome>((resolve) => {
        s.personResolve = resolve
      })
      s.cancelHandoffTimer = this.deps.after(HANDOFF_WAIT_MS, () => this.transition(s, { type: 'tick', now: this.deps.now() }))
      s.page.setHandoff?.(state.reason ?? '')
      s.page.setStatus('browser.status.handoff')
    }
    if (outcome) {
      s.cancelHandoffTimer?.()
      s.page.setHandoff?.(null)
      s.personResolve?.(outcome)
      s.personWait = undefined
      s.personResolve = undefined
      if (outcome === 'given-back') {
        // The person may have typed anywhere: nothing Alma typed is shown any more (037 AC-3.6).
        s.typed.clear()
        s.handoffHosts.add(hostOf(s.page.currentUrl()))
        void this.askKeeps(s)
      }
      this.touch(s)
    }
  }

  /** «Keep your login on <site>?» once per site, after a hand-over, only with «Keep logins» on (037 AC-4.3, AC-4.7). */
  private async askKeeps(s: Session): Promise<void> {
    if (!s.persistent || !s.page.askKeep) return
    const config = this.deps.settings().browser
    const questions = keepQuestions({ loggedInDuringHandoff: [...s.handoffHosts].filter(Boolean), enteredBlocked: [...s.entered] }, config.saved)
    for (const question of questions) {
      const id = question.kind === 'site' ? `s:${question.host}` : `p:${question.provider}`
      if (s.keepAsked.has(id)) continue
      s.keepAsked.add(id)
      const answer = await s.page.askKeep(question)
      if (answer !== 'keep' || this.session !== s) continue
      if (question.kind === 'provider') {
        s.keepProviders.add(question.provider)
        this.deps.saveLogin?.({ host: question.provider, provider: question.provider })
      } else this.deps.saveLogin?.({ host: question.host })
    }
  }

  private async actOn(s: Session, request: BrowserActionRequest, info: { role: string }): Promise<BrowserReply> {
    if (request.action === 'browser.handoff') return this.handoff(s, request)
    const early = await this.gate(s, request.action !== 'browser.session.erase')
    if (early) return early
    const acting = s.page.acting as PageActions
    if (request.action === 'browser.act.snapshot') return this.actSnapshot(s, acting, request, info)
    // A Do run's step is the one the card showed, or nothing is sent (057 AC-6.17, 037 AC-2.4).
    if (s.run.do && !('snapshotId' in request) && ['browser.click', 'browser.type', 'browser.press', 'browser.select'].includes(request.action)) return fail('page-changed')
    switch (request.action) {
      case 'browser.press':
        return this.press(s, acting, request.key, info, request.snapshotId)
      case 'browser.click':
      case 'browser.type':
      case 'browser.select':
      case 'browser.secret.begin':
      case 'browser.submit.snapshot':
      case 'browser.submit':
      case 'browser.upload.snapshot':
      case 'browser.upload': {
        const target = await this.resolve(s, acting, request.ref, request.action === 'browser.submit' || request.action === 'browser.upload')
        if ('reply' in target) return target.reply
        info.role = target.probe.role
        return this.onControl(s, acting, request, target.id, target.probe)
      }
      default:
        return fail('act-failed')
    }
  }

  /** The reference of the last outline to its node, and what is there now; fails before any event is sent (037 AC-1.2). */
  private async resolve(s: Session, acting: PageActions, ref: string, snapshotted: boolean): Promise<{ id: number; probe: ControlProbe } | { reply: BrowserReply }> {
    const state = await this.checkRef(s.run, ref)
    // After a card, a page that is no longer the one shown is «start again», not «read again» (037 AC-2.4).
    if (state === 'stale-ref') return { reply: fail(snapshotted ? 'page-changed' : 'stale-ref') }
    if (state !== 'ok') return { reply: fail(state === 'no-page' ? 'no-page' : 'in-use') }
    const id = s.outline?.refs.get(ref)
    if (id === undefined) return { reply: fail('stale-ref') }
    const probed = await this.guarded(s, undefined, () => acting.probe(id))
    if ('code' in probed) return { reply: fail(probed.code) }
    const probe = probed.value
    if (!probe.found) return { reply: fail('not-found') }
    if (!probe.visible) return { reply: fail('hidden') }
    if (probe.covered) return { reply: fail('covered') }
    if (probe.disabled) return { reply: fail('disabled') }
    return { id, probe }
  }

  private factsOf(s: Session, probe: ControlProbe): ControlFacts {
    return { role: probe.role, name: probe.name, ...(probe.type ? { type: probe.type } : {}), insideForm: probe.insideForm, ...(probe.formDestinationHost ? { formDestinationHost: probe.formDestinationHost } : {}), pageHost: hostOf(s.page.currentUrl()) }
  }

  private fingerprintOf(s: Session, probe: ControlProbe): string {
    return JSON.stringify([s.page.currentUrl(), probe.role, probe.name, probe.type ?? '', probe.formKey, probe.formDestinationHost ?? '', probe.valuesKey])
  }

  /** The signal is checked right before every click, key and insertion (037 AC-1.8). */
  private async send<T>(s: Session, work: (signal: AbortSignal) => Promise<T>): Promise<{ value: T } | { code: 'cancelled' | 'timeout' }> {
    return this.guarded(s, undefined, (signal) => work(signal))
  }

  private async onControl(s: Session, acting: PageActions, request: Extract<BrowserActionRequest, { ref: string }>, id: number, probe: ControlProbe): Promise<BrowserReply> {
    const facts = this.factsOf(s, probe)
    if (s.run.do && 'snapshotId' in request && ['browser.click', 'browser.type', 'browser.select'].includes(request.action) && !this.takeSnapshot(s, request.snapshotId ?? '', 'act', id, probe)) return fail('page-changed')
    switch (request.action) {
      case 'browser.click': {
        if (isSubmission(facts, 'click')) return fail('use-submit')
        s.page.setStatus('browser.status.click')
        return this.clicked(s, acting, id)
      }
      case 'browser.type': {
        if (!TEXTUAL.has(probe.role)) return fail('not-text')
        const secretRole = this.takesSecret(s, id, probe)
        if (secretRole && !(request.lastResort === true && ![...s.entered].some((entry) => hostMatches(entry, hostOf(s.page.currentUrl()))))) return fail('secret-field')
        s.actions++
        s.page.setStatus('browser.status.type')
        const done = await this.send(s, async (signal) => {
          const check = (): void => {
            if (signal.aborted) throw new Error(CANCELLED)
          }
          check()
          await acting.focus(id)
          if (request.replace) {
            check()
            await acting.selectContent()
          }
          check()
          await acting.insertText(request.text)
        })
        if ('code' in done) return fail(done.code)
        const previous = request.replace ? '' : (s.typed.get(id)?.value ?? '')
        const value = previous + request.text
        s.typed.set(id, { label: probe.name, value, secretLike: maskSecrets(value).masked > 0 || secretRole })
        return this.result(s, false)
      }
      case 'browser.select': {
        const options = probe.options ?? []
        if (!options.includes(request.label)) return fail('no-option', { options })
        s.actions++
        s.page.setStatus('browser.status.select')
        const done = await this.send(s, async (signal) => {
          if (signal.aborted) throw new Error(CANCELLED)
          await acting.chooseOption(id, request.label)
        })
        if ('code' in done) return fail(done.code)
        s.typed.set(id, { label: probe.name, value: request.label, secretLike: false })
        return this.result(s, false)
      }
      case 'browser.secret.begin':
        return this.secretBegin(s, acting, id, probe)
      case 'browser.submit.snapshot':
        return this.submitSnapshot(s, id, probe, facts)
      case 'browser.submit':
        return this.submit(s, acting, request.snapshotId, id, probe)
      case 'browser.upload.snapshot':
        return this.uploadSnapshot(s, id, probe, facts, request.file)
      case 'browser.upload':
        return this.upload(s, acting, request.snapshotId, id, probe)
    }
  }

  /** A password, card or one-time-code field, by its declared type and purpose or because the engine marked it (037 AC-3.2). */
  private takesSecret(s: Session, id: number, probe: ControlProbe): boolean {
    return fieldRefusal({ ...(probe.type ? { type: probe.type } : {}), ...(probe.autocomplete ? { autocomplete: probe.autocomplete } : {}) }) !== null || s.hiddenIds.has(id)
  }

  private async clicked(s: Session, acting: PageActions, id: number, submit = false): Promise<BrowserReply> {
    s.refusal = undefined
    s.actions++
    if (submit) s.submitting = true
    try {
      const before = await this.fingerprint(s)
      const done = await this.send(s, async (signal) => {
        if (signal.aborted) throw new Error(CANCELLED)
        await acting.click(id)
      })
      if ('code' in done) return fail(done.code)
      return await this.result(s, true, before)
    } finally {
      s.submitting = false
    }
  }

  private async fingerprint(s: Session): Promise<string> {
    return `${s.page.currentUrl()}\n${JSON.stringify(await s.page.tree())}`
  }

  /** What an action returns: where the page is and whether it changed; the outline is read again by the model (037 AC-1.1, AC-1.6). */
  private async result(s: Session, navigates: boolean, before?: string): Promise<BrowserReply> {
    const start = before ?? (await this.fingerprint(s))
    if (navigates) {
      await this.guarded(s, undefined, (signal) =>
        waitUntilSettled({ sample: async () => JSON.stringify(await s.page.tree()), now: this.deps.now, sleep: (ms) => new Promise<void>((resolve) => this.deps.after(ms, resolve)), signal }, { maxMs: BROWSER_LIMITS.settleMs })
      )
      // Stopped as `browser_open` would be: a blocked site the click led to (037 AC-6.2).
      if (s.refusal) return this.failure(s, 'other')
      const config = this.deps.settings().browser
      const landing = hostOf(s.page.currentUrl())
      const verdict = classifySite(landing, config)
      if (verdict.blocked && !(verdict.why.kind === 'category' && [...s.entered].some((entry) => hostMatches(entry, landing)))) return this.blockedReply(verdict.why, verdict)
    }
    const after = await this.fingerprint(s)
    return { ...this.reply(s, ''), changed: after !== start } as BrowserReply
  }

  private async press(s: Session, acting: PageActions, key: string, info: { role: string }, snapshotId?: string): Promise<BrowserReply> {
    const focus = await acting.focusInfo()
    info.role = focus.role
    if (s.run.do && !this.takePressSnapshot(s, snapshotId ?? '', focus)) return fail('page-changed')
    // Enter in a form field, or Space on a submit control, would send the form (037 AC-2.1).
    if (key === 'Enter') return fail(focus.insideForm ? 'use-submit' : 'key-refused')
    if (!isAllowedKey(key)) return fail('key-refused')
    if (key === 'Space' && isSubmission({ role: focus.role, name: focus.name, ...(focus.type ? { type: focus.type } : {}), insideForm: focus.insideForm, pageHost: hostOf(s.page.currentUrl()) }, 'click')) return fail('use-submit')
    s.actions++
    s.page.setStatus('browser.status.press')
    const before = await this.fingerprint(s)
    const done = await this.send(s, async (signal) => {
      if (signal.aborted) throw new Error(CANCELLED)
      await acting.key(key)
    })
    return 'code' in done ? fail(done.code) : this.result(s, true, before)
  }

  private async handoff(s: Session, request: Extract<BrowserActionRequest, { action: 'browser.handoff' }>): Promise<BrowserReply> {
    if (!this.deps.settings().browser.actions || (s.run.kind !== 'attended' && !s.run.do) || !s.page.setHandoff) return fail('no-actions')
    if (s.handoff.kind !== 'person') this.transition(s, { type: 'agent-asks', reason: request.reason, now: this.deps.now() })
    const wait = s.personWait
    if (!wait) return fail('act-failed')
    const done = await this.guarded(s, undefined, () => wait)
    if ('code' in done) {
      this.transition(s, { type: 'stop' })
      return fail('cancelled')
    }
    if (done.value === 'timeout') return fail('handoff-timeout')
    if (done.value === 'cancelled') return fail('cancelled')
    // Back in Alma's hands: the first thing she gets is a fresh outline (037 AC-3.6).
    const outline = await this.guarded(s, undefined, (signal) => this.snapshot(s, signal, BROWSER_LIMITS.outline))
    if ('code' in outline) return fail(outline.code)
    return { ...this.reply(s, outline.value.text), handoff: 'given-back' } as BrowserReply
  }

  private async secretBegin(s: Session, acting: PageActions, id: number, probe: ControlProbe): Promise<BrowserReply> {
    if (!this.takesSecret(s, id, probe)) return fail('not-secret-field')
    if (!this.deps.registerSink || !this.deps.newId) return fail('no-actions')
    s.actions++
    const requestId = this.deps.newId()
    const control = { closed: false, close(): void { this.closed = true } }
    s.sinks.add(control)
    this.deps.registerSink(requestId, {
      // The value is an argument of this call and nowhere else: not stored, not logged, not returned (037 AC-3.10).
      accept: async (value) => {
        if (control.closed || this.session !== s || s.handoff.kind === 'person' || !actionsAllowed(acting.window())) return 'rejected'
        control.closed = true
        s.sinks.delete(control)
        s.page.setStatus('browser.status.secret')
        const done = await this.guarded(s, undefined, async (signal) => {
          if (signal.aborted) throw new Error(CANCELLED)
          await acting.focus(id)
          for (const char of value) {
            if (signal.aborted) throw new Error(CANCELLED)
            await acting.key(char)
          }
        })
        return 'code' in done ? 'rejected' : 'ok'
      },
      discard: () => {
        control.closed = true
        s.sinks.delete(control)
      }
    })
    return { ok: true, url: s.page.currentUrl(), title: s.page.title(), outline: '', notes: [], secret: { requestId, origin: originOf(s.page.currentUrl()) } }
  }

  private filled(s: Session): FilledField[] {
    return [...s.typed.values()]
  }

  private entered(s: Session): boolean {
    const host = hostOf(s.page.currentUrl())
    return [...s.entered].some((entry) => hostMatches(entry, host))
  }

  private async submitSnapshot(s: Session, id: number, probe: ControlProbe, facts: ControlFacts): Promise<BrowserReply> {
    const card = submissionCard({ origin: originOf(s.page.currentUrl()), pageTitle: s.page.title(), control: facts, filled: this.filled(s) })
    const snapshotId = this.snapshotId(s, { kind: 'submit', nodeId: id, facts: this.fingerprintOf(s, probe), fields: card.fields.length + card.moreFields })
    return { ...this.reply(s, ''), snapshot: { id: snapshotId, card, pageHost: facts.pageHost, enteredBlocked: this.entered(s), role: probe.role } } as BrowserReply
  }

  /** 057 AC-6.17: the card of one acting call of a Do run. Nothing reaches the page. */
  private async actSnapshot(s: Session, acting: PageActions, request: Extract<BrowserActionRequest, { action: 'browser.act.snapshot' }>, info: { role: string }): Promise<BrowserReply> {
    const origin = originOf(s.page.currentUrl())
    const card = (control: string) => ({ origin, pageTitle: s.page.title(), control, destinationHost: hostOf(s.page.currentUrl()), otherSite: false, fields: [], moreFields: 0 })
    const signedIn = s.persistent === true
    if (request.act === 'press') {
      const focus = await acting.focusInfo()
      info.role = focus.role
      const id = this.snapshotId(s, { kind: 'act', nodeId: -1, facts: JSON.stringify([s.page.currentUrl(), focus.role, focus.name]), fields: 0 })
      return { ...this.reply(s, ''), snapshot: { id, card: card(focus.name), pageHost: hostOf(s.page.currentUrl()), enteredBlocked: this.entered(s), role: focus.role, signedIn } } as BrowserReply
    }
    const target = await this.resolve(s, acting, request.ref ?? '', true)
    if ('reply' in target) return target.reply
    info.role = target.probe.role
    const id = this.snapshotId(s, { kind: 'act', nodeId: target.id, facts: this.fingerprintOf(s, target.probe), fields: 0 })
    return { ...this.reply(s, ''), snapshot: { id, card: card(target.probe.name), pageHost: hostOf(s.page.currentUrl()), enteredBlocked: this.entered(s), role: target.probe.role, signedIn } } as BrowserReply
  }

  /** A press acts on the focused control: the card was for that control on that page. */
  private takePressSnapshot(s: Session, snapshotId: string, focus: { role: string; name: string }): boolean {
    const snapshot = s.snapshots.get(snapshotId)
    s.snapshots.delete(snapshotId)
    return snapshot?.kind === 'act' && snapshot.nodeId === -1 && snapshot.facts === JSON.stringify([s.page.currentUrl(), focus.role, focus.name])
  }

  private snapshotId(s: Session, snapshot: Snapshot): string {
    const id = `snap-${this.deps.newId?.() ?? ++this.counter}`
    s.snapshots.clear()
    s.snapshots.set(id, snapshot)
    return id
  }

  /** The approval covered the control, the form and the values that were shown, and no other (037 AC-2.4). Used once, never retried (AC-2.3). */
  private takeSnapshot(s: Session, snapshotId: string, kind: Snapshot['kind'], id: number, probe: ControlProbe): Snapshot | undefined {
    const snapshot = s.snapshots.get(snapshotId)
    s.snapshots.delete(snapshotId)
    if (!snapshot || snapshot.kind !== kind || snapshot.nodeId !== id || snapshot.facts !== this.fingerprintOf(s, probe)) return undefined
    return snapshot
  }

  private async submit(s: Session, acting: PageActions, snapshotId: string, id: number, probe: ControlProbe): Promise<BrowserReply> {
    const snapshot = this.takeSnapshot(s, snapshotId, 'submit', id, probe)
    if (!snapshot) return fail('page-changed')
    s.page.setStatus('browser.status.submit')
    const reply = await this.clicked(s, acting, id, true).catch(() => fail('act-failed'))
    return reply
  }

  private async uploadSnapshot(s: Session, id: number, probe: ControlProbe, facts: ControlFacts, file: { attachmentId?: string; path?: string; workspace?: string }): Promise<BrowserReply> {
    const { attachments, workspaceOf, realPath } = this.deps
    if (!attachments) return fail('no-actions')
    const threadId = s.run.threadId
    let path: string
    if (file.attachmentId !== undefined) {
      const stored = attachments.has(threadId, file.attachmentId) ? attachments.pathOf(threadId, file.attachmentId) : undefined
      if (!stored) return fail('upload-missing')
      path = stored
    } else {
      // The working folder comes from the coordinator's own context, never from the model.
      const folder = file.workspace ?? workspaceOf?.(threadId)
      if (!file.path || !folder) return fail('upload-missing')
      const workspace = await (realPath?.(folder) ?? Promise.resolve(folder))
      const real = await (realPath?.(file.path) ?? Promise.resolve(file.path)).catch(() => file.path as string)
      const verdict = decideUpload({ path: real }, { workspace, attachmentIds: attachments.ids(threadId) })
      if (!verdict.ok) return fail(verdict.why === 'outside' ? 'upload-outside' : verdict.why === 'secret-name' ? 'upload-secret-name' : verdict.why === 'executable' ? 'upload-executable' : 'upload-missing')
      path = real
    }
    if (probe.type !== 'file') return fail('act-failed')
    const stat = await attachments.info(path).catch(() => undefined)
    if (!stat) return fail('upload-missing')
    const card = submissionCard({ origin: originOf(s.page.currentUrl()), pageTitle: s.page.title(), control: { ...facts, formDestinationHost: undefined } as ControlFacts, filled: [] })
    const snapshotId = this.snapshotId(s, { kind: 'upload', nodeId: id, facts: this.fingerprintOf(s, probe), fields: 0, path, size: stat.size })
    return { ...this.reply(s, ''), snapshot: { id: snapshotId, card, pageHost: facts.pageHost, enteredBlocked: this.entered(s), role: probe.role, file: { name: stat.name, size: stat.size } } } as BrowserReply
  }

  private async upload(s: Session, acting: PageActions, snapshotId: string, id: number, probe: ControlProbe): Promise<BrowserReply> {
    const snapshot = this.takeSnapshot(s, snapshotId, 'upload', id, probe)
    if (!snapshot?.path) return fail('page-changed')
    s.actions++
    s.page.setStatus('browser.status.upload')
    const path = snapshot.path
    const done = await this.send(s, async (signal) => {
      if (signal.aborted) throw new Error(CANCELLED)
      await acting.setFiles(id, path)
    })
    this.deps.audit({ action: 'browser.upload', actor: 'agent', target: hostOf(s.page.currentUrl()), outcome: 'code' in done ? 'error' : 'ok', detail: { host: hostOf(s.page.currentUrl()), kind: 'upload', size: snapshot.size ?? 0 } })
    return 'code' in done ? fail(done.code) : this.result(s, true)
  }

  /** A download the engine allowed: judged on its bytes and saved to the attachment store, or cancelled with the reason (037 AC-5.1, AC-5.4). */
  private async downloaded(s: Session, file: { name: string; bytes: Uint8Array } | { name: string; tooBig: number }): Promise<void> {
    const host = hostOf(s.page.currentUrl())
    const verdict = 'bytes' in file ? decideDownload(file) : ({ save: false, why: 'size' } as const)
    if (!verdict.save || !('bytes' in file) || !this.deps.attachments) {
      s.notes.push('download-refused')
      const size = 'bytes' in file ? file.bytes.length : file.tooBig
      this.deps.audit({ action: 'browser.download', actor: 'agent', target: host, outcome: 'denied', detail: { host, kind: 'download', size, outcome: verdict.save ? 'no-store' : verdict.why } })
      return
    }
    const saved = await this.deps.attachments.save(s.run.threadId, file)
    s.downloads.push(saved)
    s.page.setStatus('browser.status.downloaded', { name: saved.name, size: sizeLabel(saved.size) })
    this.deps.audit({ action: 'browser.download', actor: 'agent', target: host, outcome: 'ok', detail: { host, kind: 'download', size: saved.size, outcome: 'ok' } })
  }

  // ---------------------------------------------------------------------------------------------

  private async create(run: BrowserRun): Promise<Session> {
    // The persistent partition is shared: a session does not start while the last one's cleaning is still deleting (057 plan 7).
    await this.cleaning
    const config = this.deps.settings().browser
    // Only an attended run, with «Keep logins» on, in a build that encrypts cookies, gets the persistent session (037 AC-4.1, AC-4.2, AC-4.6, AC-4.10).
    const build = this.deps.buildFacts?.() ?? { cookieEncryption: false }
    const canPersist = this.deps.engine.persistentStorage !== undefined
    // A Do run gets it only with a saved site the person flagged for recommended tasks (057 AC-6.22); a routine or a follow-up never does.
    const persistent = canPersist && (run.do ? doUsesPersistent(config.saved, build, config.keepLogins) : run.kind === 'attended' && config.keepLogins && canKeepLogins(build))
    const partition = persistent ? PERSISTENT_PARTITION : `alma-browser-${this.deps.now()}-${++this.counter}`
    const live: { s?: Session } = {}
    const rules: EngineRules = {
      current: () => {
        const { blocked: own, allowed, saved } = this.deps.settings().browser
        const blocked = persistent && run.do ? [...own, ...doClosedHosts(saved)] : own
        return { blocked, allowed, entered: live.s?.entered ?? new Set() }
      },
      note: (kind) => {
        if (live.s && !live.s.personCmd) live.s.notes.push(kind)
      },
      refused: (reason, host) => {
        const s = live.s
        if (!s) return
        // What the person's own command runs into is shown in the panel, never put in Alma's next result (AC-4.7).
        if (reason === 'external-protocol' || reason === 'scheme') {
          if (!s.personCmd) s.notes.push('protocol')
        } else if (reason === 'non-get-navigation') {
          if (s.personCmd) s.page.setStatus('browser.status.reloadRefused')
          else s.notes.push('non-get')
        } else {
          s.refusal = { reason, host }
          s.page.setStatus('browser.status.blocked', { reason })
        }
      },
      submitting: () => live.s?.submitting === true,
      downloadsOn: () => run.kind === 'attended' && this.deps.settings().browser.actions,
      downloaded: async (file) => {
        if (live.s) await this.downloaded(live.s, file)
      }
    }
    const page = await this.deps.engine.create(partition, rules, run.kind === 'attended', persistent)
    const s: Session = {
      run,
      page,
      partition,
      persistent,
      pages: 0,
      entered: new Set(),
      notes: [],
      hasPage: false,
      pageGen: 0,
      actions: 0,
      typed: new Map(),
      typedUrl: '',
      snapshots: new Map(),
      submitting: false,
      handoff: { kind: 'idle' },
      handoffHosts: new Set(),
      sinks: new Set(),
      downloads: [],
      usedLogin: new Set(),
      keepAsked: new Set(),
      keepProviders: new Set(),
      hiddenIds: new Set(),
      personCmd: false,
      approvals: 0
    }
    live.s = s
    // Audio is off in Alma's browser; only the YouTube tool turns it on, for its own page (036 §3, 046 AC-7.3).
    page.setAudio?.(false)
    const closeSinks = (): void => {
      for (const sink of s.sinks) sink.close()
      s.sinks.clear()
    }
    const stop = (): void => {
      closeSinks()
      s.personLoad?.abort()
      if (s.inflight) {
        s.inflight.reason = 'stop'
        s.inflight.controller.abort()
      }
      this.transition(s, { type: 'stop' })
      this.deps.stopRun?.(run.threadId)
    }
    const close = (): void => {
      closeSinks()
      if (s.inflight) {
        s.inflight.reason = 'closed'
        s.inflight.controller.abort()
      }
      this.destroy(s)
    }
    const take = (): void => this.transition(s, { type: 'person-takes', now: this.deps.now() })
    const give = (): void => this.transition(s, { type: 'give-back' })
    s.controls = { stop, close, take, give }
    page.onStop(stop)
    page.onClosedByPerson(close)
    page.onTakeControl?.(take)
    page.onGiveBack?.(give)
    page.onPanelEvent?.((event) => {
      if (event.kind === 'navigated') {
        this.syncAudio(s)
        this.touch(s)
      }
      else void this.personAction(s, event)
    })
    this.session = s
    this.touch(s)
    return s
  }

  private touch(s: Session): void {
    s.cancelIdle?.()
    // The person's time with the browser has its own limit (037 AC-3.7).
    if (s.handoff.kind === 'person') return
    // A Do run waiting for an approval keeps its browser for as long as the card can wait (057 AC-6.20).
    if (s.approvals > 0) return
    s.cancelIdle = this.deps.after(BROWSER_LIMITS.idleMs, () => this.destroy(s))
  }

  private destroy(s: Session): void {
    s.cancelIdle?.()
    s.cancelSound?.()
    s.cancelHandoffTimer?.()
    for (const sink of s.sinks) sink.close()
    s.sinks.clear()
    s.personResolve?.('cancelled')
    s.personLoad?.abort()
    if (this.session === s) this.session = undefined
    s.page.destroy()
    // What was not saved goes with the run (037 AC-4.2); the rest of the persistent session stays.
    if (s.persistent) this.cleaning = this.clean(s).catch(() => {})
  }

  private async clean(s: Session): Promise<void> {
    const storage = this.deps.engine.persistentStorage?.()
    if (!storage) return
    const plan = cleaningPlan({ hosts: await storage.hosts() }, this.deps.settings().browser.saved, { keepProviders: [...s.keepProviders], enteredBlocked: [...s.entered] })
    if (plan.delete.length) await storage.deleteHosts(plan.delete)
  }

  // ---------------------------------------------------------------------------------------------
  // The person in the panel (spec 055)

  /** What the panel may ask of the live session; `undefined` when there is none (AC-5.3). */
  panelCommands(): PanelCommands | undefined {
    const s = this.session
    const controls = s?.controls
    if (!s || !controls) return undefined
    return {
      ...controls,
      back: () => this.personAction(s, { kind: 'back' }),
      forward: () => this.personAction(s, { kind: 'forward' }),
      reload: () => this.personAction(s, { kind: 'reload' }),
      stopLoading: () => void this.personAction(s, { kind: 'stop-loading' }),
      navigate: (address) => this.personAction(s, { kind: 'navigate', address }),
      answerEntry: (allow) => s.page.surface?.answerEntry(allow),
      answerKeep: (keep) => s.page.surface?.answerKeep(keep),
      setSlot: (raw) => s.page.surface?.setSlot(raw),
      focusPage: () => s.page.surface?.focusPage(),
      state: () => s.page.surface?.state() ?? null
    }
  }

  /** Everything the person does with the address box and the history buttons. Nothing of it reaches Alma's results (AC-4.7). */
  private async personAction(s: Session, event: Exclude<PanelEvent, { kind: 'navigated' }>): Promise<void> {
    if (this.session !== s) return
    if (event.kind === 'stop-loading') {
      if (!s.personLoad) return
      s.personLoad.abort()
      s.page.stopLoading?.()
      return
    }
    // While one of Alma's calls runs the commands wait; while the person has the browser they work (AC-4.9).
    if (s.inflight && s.handoff.kind !== 'person') return
    s.personLoad?.abort()
    const controller = new AbortController()
    s.personLoad = controller
    s.personCmd = true
    s.refusal = undefined
    s.page.setAddressNote?.(null)
    try {
      if (event.kind === 'navigate') await this.personNavigate(s, event.address, controller.signal)
      else {
        await s.page[event.kind === 'back' ? 'goBack' : event.kind === 'forward' ? 'goForward' : 'reload']?.()
        const refusal = this.takeRefusal(s)
        if (refusal) s.page.setAddressNote?.({ key: refusalKey(refusal.reason) })
      }
    } finally {
      if (s.personLoad === controller) {
        s.personLoad = undefined
        s.personCmd = false
      }
      if (this.session === s) this.touch(s)
    }
  }

  /** What the request filter refused while a panel command ran, read once. */
  private takeRefusal(s: Session): Session['refusal'] {
    const refusal = s.refusal
    s.refusal = undefined
    return refusal
  }

  private async personNavigate(s: Session, raw: string, signal: AbortSignal): Promise<void> {
    const typed = normalizeTypedAddress(raw)
    if (!typed.ok) {
      const key = ADDRESS_REFUSAL[typed.reason]
      if (key) s.page.setAddressNote?.({ key })
      return
    }
    const host = hostOf(typed.url)
    const audit = (outcome: string, result: 'ok' | 'denied' | 'error'): void =>
      this.deps.audit({ action: 'browser.person.navigate', actor: 'user', target: host, outcome: result, detail: { host, outcome } })
    const config = this.deps.settings().browser
    const verdict = classifySite(host, config)
    // The person's own typing is their request (AC-4.6): the card is still asked, never skipped.
    const decision = decideEntry(verdict, s.entered, s.run, true, host)
    if (decision === 'blocked') {
      const why = verdict.blocked ? verdict.why.kind : 'private'
      s.page.setAddressNote?.({ key: whyKey(why) })
      return audit(why, 'denied')
    }
    if (decision === 'needs-card') {
      const category = verdict.blocked && verdict.why.kind === 'category' ? verdict.why.category : ''
      const aborted = new Promise<'deny'>((resolve) => signal.addEventListener('abort', () => resolve('deny')))
      const answer = await Promise.race([s.page.askEntry(host, category, true), aborted])
      if (answer === 'deny') return audit('entry-denied', 'denied')
      s.entered.add(host)
      this.deps.audit({ action: 'browser.blocked.override', actor: 'user', target: host, outcome: 'ok', detail: { host, category } })
    }
    s.page.setStatus('browser.status.opening', { host })
    let loaded: Awaited<ReturnType<EnginePage['load']>>
    try {
      loaded = await s.page.load(typed.url, signal)
    } catch {
      loaded = { failed: 'other' }
    }
    s.page.setStatus('browser.status.idle')
    if (signal.aborted) return audit('cancelled', 'error')
    if ('failed' in loaded) {
      const refusal = this.takeRefusal(s)
      s.page.setAddressNote?.({ key: refusal ? refusalKey(refusal.reason) : 'browser.dock.refused.loadFailed' })
      return audit('load-failed', 'error')
    }
    const landing = hostOf(loaded.finalUrl)
    const final = classifySite(landing, config)
    if (final.blocked && !(final.why.kind === 'category' && [...s.entered].some((entry) => hostMatches(entry, landing)))) {
      s.page.setAddressNote?.({ key: whyKey(final.why.kind) })
      return audit(final.why.kind, 'denied')
    }
    // Alma's references to the earlier page are stale, and she sees this one only when she reads (AC-4.7).
    s.hasPage = true
    s.fingerprint = undefined
    s.typed.clear()
    s.snapshots.clear()
    audit('ok', 'ok')
  }

  private writeAudit(request: BrowserHostRequest, reply: BrowserReply): void {
    const host = request.action === 'browser.open' ? (checkUrl(request.url).ok ? hostOf(request.url) : '') : this.session ? hostOf(this.session.page.currentUrl()) : ''
    const outcome = reply.ok ? 'ok' : reply.code
    this.deps.audit({
      action: request.action,
      actor: 'agent',
      target: host,
      outcome: reply.ok ? 'ok' : DENIED.includes(reply.code) ? 'denied' : 'error',
      detail: { host, outcome, kind: request.run.kind }
    })
  }
}

const secretIds = (tree: AxNode[]): Set<number> => {
  const ids = new Set<number>()
  const walk = (node: AxNode): void => {
    if (node.secret && node.id !== undefined) ids.add(node.id)
    for (const child of node.children) walk(child)
  }
  for (const root of tree) walk(root)
  return ids
}

const CANCELLED = 'cancelled'
const ACTIONS = new Set(['browser.click', 'browser.type', 'browser.press', 'browser.select', 'browser.handoff', 'browser.secret.begin', 'browser.submit.snapshot', 'browser.submit', 'browser.upload.snapshot', 'browser.upload', 'browser.act.snapshot'])
function isActionRequest(request: AnyBrowserRequest): request is Exclude<BrowserActionRequest, { action: 'browser.session.erase' | 'browser.window' | 'browser.approval' }> {
  return ACTIONS.has(request.action)
}
