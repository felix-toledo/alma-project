// The browser's brain in main (spec 036): one browser run at a time, every rule applied here, the engine behind an interface so a test fakes it.
// No `electron` import: only engine.ts, window.ts and the Electron parts of index.ts touch it.
import type { AuditEvent } from '../../shared/audit'
import type { BrowserHostRequest, BrowserRun } from '../../shared/browser/host'
import { BROWSER_LIMITS } from '../../shared/browser/limits'
import { buildOutline, findInOutline, isStale, type AxNode, type Outline } from '../../shared/browser/outline'
import type { BrowserErrorCode, BrowserNote, BrowserReply } from '../../shared/browser/reply'
import type { RequestVerdict } from '../../shared/browser/request'
import { waitUntilSettled } from '../../shared/browser/settle'
import { classifySite, decideEntry } from '../../shared/browser/sites'
import { checkUrl, hostMatches, type LoadFailure } from '../../shared/browser/url'
import type { Settings } from '../../shared/types'

export type Refusal = Extract<RequestVerdict, { allow: false }>['reason']

/** What the engine's session asks the manager: the live rules, and what happened that the next result must say. */
export interface EngineRules {
  current(): { blocked: string[]; allowed: string[]; entered: ReadonlySet<string> }
  note(kind: BrowserNote): void
  refused(reason: Refusal, host: string): void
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
  askEntry(host: string, category: string): Promise<'allow' | 'deny'>
  onClosedByPerson(cb: () => void): void
  onStop(cb: () => void): void
  destroy(): void
}

export interface Engine {
  create(partitionName: string, rules: EngineRules, showWindow: boolean): Promise<EnginePage>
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
}

interface Session {
  run: BrowserRun
  page: EnginePage
  partition: string
  pages: number
  entered: Set<string>
  notes: BrowserNote[]
  hasPage: boolean
  outline?: Outline
  fingerprint?: string
  pageGen: number
  refusal?: { reason: Refusal; host: string }
  inflight?: { controller: AbortController; reason?: 'stop' | 'timeout' | 'closed' }
  cancelIdle?: () => void
}

const DENIED: BrowserErrorCode[] = ['private', 'category', 'own-list', 'entry-denied', 'limit', 'switch-off', 'bad-url', 'in-use']
const fail = (code: BrowserErrorCode, category?: string): BrowserReply => ({ ok: false, code, ...(category ? { category } : {}) })
const hostOf = (url: string): string => {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^\[|\]$/g, '')
  } catch {
    return ''
  }
}
const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, Math.floor(value)))

export class BrowserManager {
  private session: Session | undefined
  private counter = 0

  constructor(private readonly deps: ManagerDeps) {}

  async handle(request: BrowserHostRequest): Promise<{ ok: boolean; message: string }> {
    const reply = await this.dispatch(request)
    this.writeAudit(request, reply)
    const session = this.session
    if (session && session.run.threadId === request.run.threadId && request.action !== 'browser.close') this.touch(session)
    return { ok: reply.ok, message: JSON.stringify(reply) }
  }

  closeAll(): void {
    if (this.session) this.destroy(this.session)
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
    // A second look at where the load ended: nothing the filter missed is read.
    const finalVerdict = classifySite(hostOf(result.finalUrl), config)
    if (finalVerdict.blocked && !(finalVerdict.why.kind === 'category' && [...s.entered].some((e) => hostMatches(e, hostOf(result.finalUrl))))) return this.blockedReply(finalVerdict.why, finalVerdict)
    s.hasPage = true
    s.fingerprint = undefined
    const maxChars = clamp(request.maxChars, BROWSER_LIMITS.outlineMin, BROWSER_LIMITS.outlineMax)
    s.page.setStatus('browser.status.reading')
    const outline = await this.guarded(s, undefined, (signal) => this.snapshot(s, signal, maxChars))
    return 'code' in outline ? fail(outline.code) : this.reply(s, outline.value.text)
  }

  private blockedReply(why: Extract<ReturnType<typeof classifySite>, { blocked: true }>['why'], _verdict: unknown): BrowserReply {
    if (why.kind === 'private') return fail('private')
    if (why.kind === 'own-list') return fail('own-list')
    return fail('category', why.category)
  }

  private failure(s: Session, failed: LoadFailure | 'file'): BrowserReply {
    if (s.refusal) {
      const { reason, host } = s.refusal
      if (reason === 'private' || reason === 'dns-private') return fail('private')
      if (reason === 'own-list') return fail('own-list')
      const verdict = classifySite(host, this.deps.settings().browser)
      return fail('category', verdict.blocked && verdict.why.kind === 'category' ? verdict.why.category : undefined)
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
    return { ok: true, url: s.page.currentUrl(), title: s.page.title(), outline, notes: [...new Set(s.notes.splice(0))] }
  }

  /** The tree after the page stopped changing; the numbering restarts when the page is not the one the last outline came from (AC-1.12). */
  private async snapshot(s: Session, signal: AbortSignal, maxChars: number): Promise<Outline> {
    const url = (): string => s.page.currentUrl()
    await waitUntilSettled({
      sample: async () => JSON.stringify(await s.page.tree()),
      now: this.deps.now,
      sleep: (ms) => new Promise<void>((resolve) => this.deps.after(ms, resolve)),
      signal
    }, { maxMs: BROWSER_LIMITS.settleMs })
    const tree = await s.page.tree()
    const fingerprint = `${url()}\n${JSON.stringify(tree)}`
    if (fingerprint !== s.fingerprint) {
      s.fingerprint = fingerprint
      s.pageGen++
    }
    s.outline = buildOutline(tree, { maxChars, generation: s.pageGen })
    return s.outline
  }

  /** Runs `work` so that Stop, the closing of the window or a time limit ends the wait at once. */
  private async guarded<T>(s: Session, limitMs: number | undefined, work: (signal: AbortSignal) => Promise<T>): Promise<{ value: T } | { code: 'cancelled' | 'timeout' }> {
    const controller = new AbortController()
    const flight: NonNullable<Session['inflight']> = { controller }
    s.inflight = flight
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
    }
  }

  private async create(run: BrowserRun): Promise<Session> {
    const partition = `alma-browser-${this.deps.now()}-${++this.counter}`
    const live: { s?: Session } = {}
    const rules: EngineRules = {
      current: () => {
        const { blocked, allowed } = this.deps.settings().browser
        return { blocked, allowed, entered: live.s?.entered ?? new Set() }
      },
      note: (kind) => live.s?.notes.push(kind),
      refused: (reason, host) => {
        const s = live.s
        if (!s) return
        if (reason === 'external-protocol' || reason === 'scheme') s.notes.push('protocol')
        else if (reason === 'non-get-navigation') s.notes.push('non-get')
        else {
          s.refusal = { reason, host }
          s.page.setStatus('browser.status.blocked', { reason })
        }
      }
    }
    const page = await this.deps.engine.create(partition, rules, run.kind === 'attended')
    const s: Session = { run, page, partition, pages: 0, entered: new Set(), notes: [], hasPage: false, pageGen: 0 }
    live.s = s
    page.onStop(() => {
      if (s.inflight) {
        s.inflight.reason = 'stop'
        s.inflight.controller.abort()
      }
      this.deps.stopRun?.(run.threadId)
    })
    page.onClosedByPerson(() => {
      if (s.inflight) {
        s.inflight.reason = 'closed'
        s.inflight.controller.abort()
      }
      this.destroy(s)
    })
    this.session = s
    this.touch(s)
    return s
  }

  private touch(s: Session): void {
    s.cancelIdle?.()
    s.cancelIdle = this.deps.after(BROWSER_LIMITS.idleMs, () => this.destroy(s))
  }

  private destroy(s: Session): void {
    s.cancelIdle?.()
    if (this.session === s) this.session = undefined
    s.page.destroy()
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
