// The local model server Alma hosts (spec 061): one downloaded program in a folder Alma owns, with the shape of the managed
// Home Assistant engine. Every collaborator comes in through `OllamaDeps`, so nothing here touches the disk, the network or a process by itself.
import { join } from 'node:path'
import { type MessageKey, translateText } from '../../shared/i18n/messages'
import { isAllowedDownloadHost, PINNED, pickArtifact, releaseApiUrl, releaseAssetUrl, signerMatches } from '../../shared/ollama/artifact'
import { contextTokensFor } from '../../shared/ollama/context'
import { OLLAMA_PORT, OLLAMA_START_TIMEOUT_SECONDS, ollamaOrigin } from '../../shared/ollama/constants'
import { serverEnv } from '../../shared/ollama/env'
import { buttonsFor, nextState, type OllamaButtons } from '../../shared/ollama/status'
import { checkMachine, OLLAMA_PROGRAM_DISK_NEED } from '../../shared/ollama/requirements'
import type { OllamaStatus } from '../../shared/ollama/status'
import type { OllamaFailure, OllamaState } from '../../shared/ollama/types'
import { isIdle } from '../../shared/ollama/idle'
import { shouldEmitProgress, type ProgressMark } from '../../shared/ollama/throttle'
import { ProviderConfigError } from '../providers/types'
import type { OllamaModelView } from '../../shared/ollama/capability'
import { checkModelName, type NameVerdict } from '../../shared/ollama/model-name'
import { CURATED_MODELS } from '../../shared/ollama/models'
import { runPull } from './pull'
import { createOllamaApi, OllamaApiError, type OllamaApi } from './api'
import type { OllamaSettings } from '../../shared/ollama/settings'
import { DownloadError } from '../managed/download'
import type { OllamaDeps, ServerProcess } from './deps'

/** A step of the install ended the way the person should be told about; `failure` picks the text. */
class Declined extends Error {}

class InstallFailure extends Error {
  constructor(
    readonly failure: OllamaFailure,
    readonly params?: Record<string, string | number>
  ) {
    super(failure)
  }
}

const IDLE_CHECK_MS = 60_000
const FREE_CACHE_MS = 5000
const DOWNLOAD_MARGIN_BYTES = 1024 * 1024

export const PINNED_VERSION = PINNED.x64.version

interface InstallRecord {
  version: string
  arch: string
  installedAt: number
}

export class OllamaServer {
  private state: OllamaState = 'not-installed'
  private step: string | undefined
  private progress: number | undefined
  private free: { at: number; value: number } | null = null
  private error: string | undefined
  private failure: OllamaFailure | undefined
  private serverVersion: string | undefined
  private installed: InstallRecord | null = null
  private archiveBytes: number | null = null
  private busy = false
  private process: ServerProcess | null = null
  private lastActivity = 0
  private runs = 0
  private pulls = 0
  private pullRun: { controller: AbortController; stopped: { reason: 'cancel' | 'died' | 'disk' | null } } | null = null
  private startedContext: number | null = null
  private stopIdle: (() => void) | null = null
  private stopHealth: (() => void) | null = null
  private readonly diedListeners = new Set<() => void>()
  private startPromise: Promise<void> | null = null
  /** Set by stop() while a start is still before its spawn; every await of runStart checks it. */
  private startToken: { cancelled: boolean } | null = null
  private abort: AbortController | null = null

  constructor(protected readonly deps: OllamaDeps) {}

  protected get dir(): string {
    return join(this.deps.dataDir, 'ollama')
  }
  protected get programDir(): string {
    return join(this.dir, 'program')
  }
  protected get exePath(): string {
    return join(this.programDir, 'ollama.exe')
  }
  protected get recordPath(): string {
    return join(this.dir, 'install.json')
  }

  /** A status is built on every progress tick and every card refresh; the disk is read at most every few seconds (not per chunk). */
  private cachedFree(): number {
    const now = this.deps.clock.now()
    if (!this.free || now - this.free.at >= FREE_CACHE_MS) this.free = { at: now, value: this.deps.platform.freeBytes(this.deps.dataDir) }
    return this.free.value
  }

  status(): OllamaStatus {
    const machine = checkMachine({ arch: this.deps.platform.arch(), ramBytes: this.deps.platform.totalmem(), freeBytes: this.cachedFree(), archiveBytes: this.archiveBytes })
    return {
      state: this.state,
      ...(this.step !== undefined ? { step: this.step } : {}),
      ...(this.progress !== undefined ? { progress: this.progress } : {}),
      ...(this.error !== undefined ? { error: this.error } : {}),
      ...(this.failure !== undefined ? { failure: this.failure } : {}),
      ...(this.serverVersion !== undefined ? { version: this.serverVersion } : {}),
      ...(this.installed ? { installedVersion: this.installed.version } : {}),
      pinnedVersion: PINNED_VERSION,
      updateAvailable: !!this.installed && this.installed.version !== PINNED_VERSION,
      machine
    }
  }

  /** A crash between the two renames of an update leaves `program.old` (the working one) and maybe `program.new`. */
  private repairInterruptedSwap(): void {
    const old = `${this.programDir}.old`
    try {
      if (!this.deps.files.exists(this.exePath) && this.deps.files.exists(old)) {
        this.deps.files.rm(this.programDir)
        this.deps.files.rename(old, this.programDir)
      }
      this.deps.files.rm(old)
      this.deps.files.rm(`${this.programDir}.new`)
    } catch (error) {
      this.deps.record('reconcile.swap', error)
    }
  }

  /** Reads the files and settles the state. No network and no process: this is what runs at start-up (AC-5.3). */
  reconcile(): void {
    this.repairInterruptedSwap()
    const record = this.readRecord()
    const present = record !== null && this.deps.files.exists(this.exePath)
    this.installed = present ? record : null
    const flag = this.deps.settings().ollama
    if (flag.installed !== present) this.deps.patchSettings({ ollama: { ...flag, installed: present } })
    if (this.state === 'installing' || this.state === 'starting' || this.state === 'running') return
    this.state = present ? 'stopped' : 'not-installed'
    this.publish()
  }

  async install(): Promise<void> {
    if (this.installed || (this.state !== 'not-installed' && this.state !== 'error')) return
    // AC-1.2: a fresh install ends with the server running
    if (await this.runInstall('install')) await this.start()
  }

  /** Stops the server, removes the program, and the models only when the person asked (AC-3.8). Agent profiles are never touched (BR-18). */
  async uninstall(options: { deleteModels: boolean }): Promise<void> {
    if (this.busy || (this.state === 'not-installed' && !this.installed)) return
    await this.stop()
    for (const name of ['program', 'home', 'downloads', 'install.json', 'server.json']) this.deps.files.rm(join(this.dir, name))
    if (options.deleteModels) this.deps.files.rm(join(this.dir, 'models'))
    const current = this.deps.settings().ollama
    this.deps.patchSettings({ ollama: { installed: false, defaultModel: options.deleteModels ? '' : current.defaultModel } })
    this.installed = null
    this.set('not-installed')
  }

  /** Replaces an older program with the one this Alma pins, asking the native dialog again (AC-1.9, BR-17). */
  async update(): Promise<void> {
    if (!this.status().updateAvailable || (this.state !== 'stopped' && this.state !== 'error')) return
    if (await this.runInstall('update')) await this.start()
  }

  private async runInstall(kind: 'install' | 'update'): Promise<boolean> {
    if (this.busy) return false
    this.busy = true
    const abort = new AbortController()
    this.abort = abort
    const downloads = join(this.dir, 'downloads')
    const next = `${this.programDir}.new`
    try {
      const program = pickArtifact(this.deps.platform.arch())
      if (!program) throw new InstallFailure('unsupported')
      this.set('installing', { step: this.text('settings.ollama.step.size'), progress: 0 })
      const bytes = await this.readAssetSize(releaseAssetUrl(program), program.file, abort.signal)
      this.archiveBytes = bytes
      const need = OLLAMA_PROGRAM_DISK_NEED(bytes, program)
      const free = this.deps.platform.freeBytes(this.deps.dataDir)
      if (free < need) throw new InstallFailure('noDisk', { need: (need / 1e9).toFixed(1), free: (free / 1e9).toFixed(1) })

      this.set('installing', { step: this.text('settings.ollama.step.confirm'), progress: 0 })
      const reply = await this.deps.host.request({ action: 'ollama.confirm', kind, arch: program === PINNED.arm64 ? 'arm64' : 'x64', bytes })
      if (!reply.ok) throw new Declined()

      this.deps.files.mkdir(downloads)
      let done = 0
      const archive = join(downloads, program.file)
      let lastMark: ProgressMark | null = null
      this.set('installing', { step: this.text('settings.ollama.step.download'), progress: 0 })
      const fetched = await this.deps.download(releaseAssetUrl(program), archive, {
        signal: abort.signal,
        // the size read at the click, plus a margin: a longer body is not the pinned file
        maxBytes: bytes + DOWNLOAD_MARGIN_BYTES,
        onBytes: (n) => {
          done += n
          const progress = Math.min(0.8, (done / bytes) * 0.8)
          const mark = { at: this.deps.clock.now(), value: progress, step: 'download' }
          if (!shouldEmitProgress(lastMark, mark)) return
          lastMark = mark
          this.set('installing', { step: this.text('settings.ollama.step.download'), progress })
        }
      })
      this.set('installing', { step: this.text('settings.ollama.step.unzip'), progress: 0.8 })
      this.deps.files.rm(next)
      this.deps.files.mkdir(next)
      // The hash of the archive is the integrity check that always applies (BR-3); a file that does not match is never opened
      if (fetched.sha256 !== program.zipSha256) throw new InstallFailure('untrusted')
      await this.deps.unzip(archive, next, abort.signal).catch((error) => {
        if (!abort.signal.aborted) this.deps.record('install.unzip', error)
        throw new InstallFailure('unzip')
      })
      this.set('installing', { step: this.text('settings.ollama.step.verify'), progress: 0.9 })
      const exe = join(next, 'ollama.exe')
      if ((await this.deps.hashFile(exe)) !== program.exeSha256) throw new InstallFailure('untrusted')
      const signature = await this.deps.signature(exe, abort.signal)
      // A file with no signature at all is not a failure (spec 061 BR-3): the pinned hash already named the exact file
      if (!signature.unsigned && (!signature.valid || !signerMatches(signature.subject, program))) throw new InstallFailure('untrusted')
      this.set('installing', { step: this.text('settings.ollama.step.finish'), progress: 0.95 })
      const old = `${this.programDir}.old`
      this.deps.files.rm(old)
      if (this.deps.files.exists(this.programDir)) this.deps.files.rename(this.programDir, old)
      try {
        this.deps.files.rename(next, this.programDir)
      } catch (error) {
        // put the old program back: an update that cannot finish keeps what worked (D4)
        this.deps.record('install.swap', error)
        if (this.deps.files.exists(old)) this.deps.files.rename(old, this.programDir)
        throw error
      }
      try {
        this.deps.files.rm(old)
      } catch (error) {
        this.deps.record('install.cleanup', error)
      }
      this.deps.files.writeJson(this.recordPath, { version: program.version, arch: this.deps.platform.arch(), installedAt: this.deps.clock.now() } satisfies InstallRecord)
      this.deps.files.rm(downloads)
      for (const folder of ['models', 'home']) this.deps.files.mkdir(join(this.dir, folder))
      this.installed = this.readRecord()
      this.deps.patchSettings({ ollama: { ...this.deps.settings().ollama, installed: true } })
      this.set('stopped')
      return true
    } catch (error) {
      this.deps.files.rm(downloads)
      this.deps.files.rm(next)
      if (abort.signal.aborted) {
        // cancel, feature off or quit: a first install goes back to not installed, an update keeps the old program (D4)
        this.set(nextState('installing', { type: 'cancelled', hadProgram: this.installed !== null }))
      } else if (error instanceof Declined) {
        // nothing was written and nothing changes: back to where the person was
        this.set(this.installed ? 'stopped' : 'not-installed')
      } else {
        const failure = this.failureOf(error)
        // a failed update keeps the old program: stopped, with the reason shown and the update still offered (D4)
        this.set(this.installed ? 'stopped' : 'error', { failure: failure.failure, error: this.text(`settings.ollama.error.${failure.failure}` as MessageKey, failure.params) })
      }
    } finally {
      this.archiveBytes = null
      this.abort = null
      this.busy = false
    }
    return false
  }

  /** Starts the installed program. Alma checks the hash of the executable first, every time, and shows no dialog (AC-2.8). */
  start(): Promise<void> {
    this.startPromise ??= this.runStart().finally(() => {
      this.startPromise = null
    })
    return this.startPromise
  }

  private async runStart(): Promise<void> {
    if (this.process || (this.state !== 'stopped' && this.state !== 'error')) return
    const record = this.readRecord()
    if (!record) return
    const program = pickArtifact(record.arch)
    const fail = (failure: OllamaFailure, params?: Record<string, string | number>): void =>
      this.set('error', { failure, error: this.text(`settings.ollama.error.${failure}` as MessageKey, params) })
    if (!program || record.version !== program.version || record.version !== PINNED_VERSION) return fail('notPinned')
    if (!this.deps.files.exists(this.exePath)) return fail('missingFiles')
    const token = { cancelled: false }
    this.startToken = token
    const cancelled = (): boolean => {
      if (!token.cancelled) return false
      if (this.state === 'starting') this.set('stopped')
      return true
    }
    this.set('starting')
    try {
      if ((await this.deps.hashFile(this.exePath)) !== program.exeSha256) return cancelled() ? undefined : fail('untrusted')
      if (cancelled()) return
      const taken = await this.deps.probe(OLLAMA_PORT)
      if (cancelled()) return
      if (taken !== 'free') return fail(taken === 'ollama' ? 'portTakenOllama' : 'portTakenOther', { port: OLLAMA_PORT })
    } finally {
      if (this.startToken === token) this.startToken = null
    }

    const context = contextTokensFor(this.deps.platform.totalmem()).tokens
    const env = serverEnv({
      base: this.deps.platform.baseEnv(),
      modelsDir: join(this.dir, 'models'),
      homeDir: join(this.dir, 'home'),
      contextTokens: context
    })
    const child = this.deps.spawn(this.exePath, ['serve'], { cwd: this.programDir, env })
    this.process = child
    child.onExit(() => this.handleExit(child))
    this.deps.files.writeJson(join(this.dir, 'server.json'), { pid: child.pid, exe: this.exePath, startedAt: this.deps.clock.now() })
    const version = await this.waitHealthy()
    // stopped or crashed while waiting: that path has already set the state
    if (this.process !== child) return
    if (version === null) {
      await this.deps.killTree(child.pid).catch((error) => this.deps.record('server.kill', error))
      this.process = null
      this.deps.files.rm(join(this.dir, 'server.json'))
      return fail('startTimeout')
    }
    this.serverVersion = version
    this.startedContext = context
    this.set('running')
    this.lastActivity = this.deps.clock.now()
    this.stopIdle = this.deps.clock.setInterval(() => {
      if (isIdle({ nowMs: this.deps.clock.now(), lastActivityMs: this.lastActivity, runs: this.runs, pulls: this.pulls })) void this.stop()
    }, IDLE_CHECK_MS)
  }

  /** The server's version once it answers its health check, or null when it does not within the start timeout (AC-2.6). */
  private waitHealthy(): Promise<string | null> {
    return new Promise((resolve) => {
      const began = this.deps.clock.now()
      let busy = false
      let done = false
      const finish = (version: string | null): void => {
        if (done) return
        done = true
        this.stopHealth = null
        stop()
        resolve(version)
      }
      const check = async (): Promise<void> => {
        if (done || busy) return
        busy = true
        try {
          const response = await this.deps.http.fetch(`${ollamaOrigin()}/api/version`, { signal: AbortSignal.timeout(2000) })
          const body = (await response.json()) as { version?: unknown }
          if (response.ok && typeof body.version === 'string') finish(body.version)
        } catch {
          // not up yet
        } finally {
          busy = false
        }
        if (!done && this.deps.clock.now() - began >= OLLAMA_START_TIMEOUT_SECONDS * 1000) finish(null)
      }
      const stop = this.deps.clock.setInterval(() => void check(), 500)
      this.stopHealth = () => finish(null)
      void check()
    })
  }

  /** Ends the server and every process it started. No restart, ever (BR-13). */
  async stop(): Promise<void> {
    const child = this.process
    if (!child) {
      // a start that has not spawned yet: cancel it and wait until it has seen the flag
      if (this.startToken) {
        this.startToken.cancelled = true
        await this.startPromise?.catch(() => {})
      }
      return
    }
    // forget the child first: its own exit after this is not a crash
    this.process = null
    this.clearIdle()
    this.stopHealth?.()
    if (this.pullRun) {
      this.pullRun.stopped.reason = 'died'
      this.pullRun.controller.abort()
    }
    await this.deps.killTree(child.pid).catch((error) => this.deps.record('server.kill', error))
    this.deps.files.rm(join(this.dir, 'server.json'))
    this.set('stopped')
  }

  /** What `coordinator/index.ts` calls when Alma quits: an install under way is aborted and the server ends (AC-2.4). */
  async shutdown(): Promise<void> {
    this.cancel()
    await this.stop()
  }

  /** The context length the running server was started with (BR-16); null when it is not running. */
  contextTokens(): number | null {
    return this.state === 'running' ? this.startedContext : null
  }

  settings(): OllamaSettings {
    return this.deps.settings().ollama
  }

  private clearIdle(): void {
    this.stopIdle?.()
    this.stopIdle = null
  }

  /** The server's HTTP API; every call counts as activity (D6). */
  api(): OllamaApi {
    return createOllamaApi({ fetch: this.deps.http.fetch, touch: () => this.touch() })
  }

  /** The installed models, from the server that is running; never starts it (AC-4.6). */
  async models(signal: AbortSignal): Promise<OllamaModelView[]> {
    if (this.state !== 'running') throw new OllamaApiError('unreachable', this.text(this.installed ? 'settings.ollama.error.notRunning' : 'settings.ollama.error.notInstalled'))
    try {
      // The card's list and test are not a run: they leave the idle clock alone (plan §10)
      return await createOllamaApi({ fetch: this.deps.http.fetch, touch: () => {} }).models(signal)
    } catch (error) {
      if (error instanceof OllamaApiError) throw new OllamaApiError(error.kind, this.text(error.kind === 'malformed' ? 'settings.ollama.error.badAnswer' : 'settings.ollama.error.notRunning'))
      throw error
    }
  }

  /** "Probar conexión": the count of installed models or the error, like the other providers' cards (005 AC-1.3). */
  async testConnection(): Promise<{ ok: true; models: number } | { ok: false; error: string }> {
    try {
      return { ok: true, models: (await this.models(AbortSignal.timeout(10_000))).length }
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : this.text('settings.ollama.error.notRunning') }
    }
  }

  /** Starts one model download in the background and answers at once; progress and the end arrive as `ollama.pull` events (AC-3.2). */
  async pull(model: string): Promise<{ ok: true } | { ok: false; reason: Exclude<NameVerdict, { ok: true }>['reason'] | 'busy' | 'notRunning' }> {
    const verdict = checkModelName(model, CURATED_MODELS.map((m) => m.name))
    if (!verdict.ok) return verdict
    if (this.state !== 'running') return { ok: false, reason: 'notRunning' }
    if (this.pullRun) return { ok: false, reason: 'busy' }
    const run = { controller: new AbortController(), stopped: { reason: null as 'cancel' | 'died' | 'disk' | null } }
    this.pullRun = run
    this.pulls++
    const gone = this.onDied(() => {
      run.stopped.reason = 'died'
      run.controller.abort()
    })
    void runPull(
      {
        fetch: this.deps.http.fetch,
        touch: () => this.touch(),
        freeBytes: () => this.deps.platform.freeBytes(this.deps.dataDir),
        now: () => this.deps.clock.now(),
        emit: (pull) => this.deps.emit({ type: 'ollama.pull', pull }),
        message: (failure, params) => this.text(`settings.ollama.pull.${failure}` as MessageKey, params),
        controller: run.controller,
        stopped: run.stopped
      },
      model.trim()
    ).finally(() => {
      gone()
      this.pulls--
      this.pullRun = null
      this.touch()
    })
    return { ok: true }
  }

  pullCancel(): void {
    if (!this.pullRun) return
    this.pullRun.stopped.reason = 'cancel'
    this.pullRun.controller.abort()
  }

  /** Deletes a model from disk. A profile that names it is left as it is and fails at its next run (AC-3.6, BR-18). */
  async remove(model: string): Promise<{ ok: true } | { ok: false; error: string }> {
    if (this.state !== 'running') return { ok: false, error: this.text('settings.ollama.error.notRunning') }
    try {
      await this.api().remove(model, AbortSignal.timeout(30_000))
    } catch {
      return { ok: false, error: this.text('settings.ollama.error.badAnswer') }
    }
    const current = this.deps.settings().ollama
    if (current.defaultModel === model) this.deps.patchSettings({ ollama: { ...current, defaultModel: '' } })
    return { ok: true }
  }

  /** The model an empty profile field uses (AC-4.5); '' clears it. */
  setDefault(model: string): { ok: boolean } {
    if (model !== '' && !checkModelName(model, CURATED_MODELS.map((m) => m.name)).ok) return { ok: false }
    this.deps.patchSettings({ ollama: { ...this.deps.settings().ollama, defaultModel: model } })
    return { ok: true }
  }

  /** The server answered something Alma asked: the idle time starts over. Status reads for the card do not call this (D6). */
  touch(): void {
    this.lastActivity = this.deps.clock.now()
  }

  /** An agent run is going: the server is never idle until the returned function is called. */
  beginRun(): () => void {
    this.runs++
    this.touch()
    let ended = false
    return () => {
      if (ended) return
      ended = true
      this.runs--
      this.touch()
    }
  }

  /** What a run needs before its first request (AC-4.3): the server up, started on demand, never installed. */
  // The argument is the port's contract; the model changes nothing here because the context is set once at start (plan §10)
  async ensureRunning(_options?: { model: string; signal: AbortSignal }): Promise<void> {
    if (this.state === 'running') return this.touch()
    if (!this.installed) throw new ProviderConfigError(this.text('settings.ollama.error.notInstalled'))
    await this.start()
    if (this.status().state !== 'running') throw new ProviderConfigError(this.status().error ?? this.text('settings.ollama.error.startFailed'))
    this.touch()
  }

  /** Told when the server dies on its own, so a pull under way can fail (AC-2.3). */
  onDied(listener: () => void): () => void {
    this.diedListeners.add(listener)
    return () => void this.diedListeners.delete(listener)
  }

  private handleExit(child: ServerProcess): void {
    if (this.process !== child) return
    this.process = null
    this.clearIdle()
    this.stopHealth?.()
    this.deps.files.rm(join(this.dir, 'server.json'))
    this.set('error', { failure: 'crashed', error: this.text('settings.ollama.error.crashed', { detail: child.tail() }) })
    for (const listener of this.diedListeners) listener()
  }

  /** Aborts an install or update under way; harmless when there is none. */
  cancel(): void {
    this.abort?.abort()
  }

  private failureOf(error: unknown): InstallFailure {
    if (error instanceof InstallFailure) return error
    if (error instanceof DownloadError) return new InstallFailure(error.kind === 'host' ? 'untrusted' : 'download')
    // fetch rejects with a TypeError when the network is down
    return new InstallFailure(error instanceof TypeError ? 'offline' : 'download')
  }

  buttons(): OllamaButtons {
    const status = this.status()
    return buttonsFor(status, status.machine)
  }

  /** The size of the asset as the release lists it (AC-1.2): the dialog shows this one, never a pinned number. */
  private async readAssetSize(assetUrl: string, file: string, signal: AbortSignal): Promise<number> {
    const url = releaseApiUrl(PINNED_VERSION)
    if (!isAllowedDownloadHost(url) || !isAllowedDownloadHost(assetUrl)) throw new InstallFailure('sizeUnreadable')
    const response = await this.deps.http.fetch(url, { signal, headers: { accept: 'application/vnd.github+json' } })
    if (!response.ok) throw new InstallFailure('sizeUnreadable')
    const body = (await response.json().catch(() => ({}))) as { assets?: Array<{ name?: unknown; size?: unknown }> }
    const size = Array.isArray(body.assets) ? body.assets.find((a) => a.name === file)?.size : undefined
    if (typeof size !== 'number' || !Number.isInteger(size) || size <= 0) throw new InstallFailure('sizeUnreadable')
    return size
  }

  protected readRecord(): InstallRecord | null {
    const value = this.deps.files.readJson(this.recordPath) as Partial<InstallRecord> | null
    return value && typeof value.version === 'string' && typeof value.arch === 'string' ? { version: value.version, arch: value.arch, installedAt: Number(value.installedAt) || 0 } : null
  }

  protected set(state: OllamaState, extra: { step?: string; progress?: number; failure?: OllamaFailure; error?: string } = {}): void {
    this.state = state
    this.step = extra.step
    this.progress = extra.progress
    this.failure = extra.failure
    this.error = extra.error
    if (state !== 'running') this.serverVersion = undefined
    this.publish()
  }

  protected publish(): void {
    this.deps.emit({ type: 'ollama.status', status: this.status() })
  }

  protected text(key: MessageKey, params?: Record<string, string | number>): string {
    return translateText(this.deps.settings().language, { key, ...(params ? { params } : {}) })
  }
}
