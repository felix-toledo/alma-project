import type { ReadFailure } from './attach/rules'
import type { BrowserPanelApi } from './browser/bar'
import type { MailAccountError, MailAccountInput } from './mail/accounts'
import type { UiPrefsPatch } from './settings-registry'
import type { SkillProblem, SkillReview, ZipProblem } from './skills'
import type { CatalogRow, SwitchResult } from './mcp-catalog'
import type { InputOutcome } from './input/request'
import type { CoordinatorMessage, InputRequestView, InstagramStatus, McpServerStatus, PublicSettings, RequestEnvelope, SecretProviderId } from './types'

/** What `mail.saveAccount` answers: the account's id and the new settings, or why it was refused (spec 049 AC-1.3, AC-1.4). */
/** The window's doors into the skills folder (spec 056 §3.8): every write is main's. */
export interface SkillsDesktopApi {
  setEnabled(name: string, on: boolean): Promise<void>
  /** Opens a native picker and reads the choice into a review; nothing is copied before `confirmImport`. undefined = cancelled. */
  review(kind: 'folder' | 'zip'): Promise<SkillReview | { ok: false; problems: ZipProblem[] } | undefined>
  confirmImport(reviewId: string, resolution: 'create' | 'rename' | 'replace', newName?: string): Promise<{ ok: true } | { ok: false; problems: SkillProblem[] }>
  discardReview(reviewId: string): Promise<void>
  restoreStarters(): Promise<void>
  restoreOriginal(name: string): Promise<void>
  showNewVersion(name: string): Promise<string>
  remove(name: string): Promise<{ ok: true } | { ok: false; problems: SkillProblem[] }>
}

/** The bundled MCP catalog (spec 056 S5). The window sends the live statuses; it starts or ends a sign-in itself after a switch. */
export interface CatalogDesktopApi {
  list(statuses: McpServerStatus[]): Promise<CatalogRow[]>
  switchOn(id: string, answers?: Record<string, string>, secrets?: Record<string, string>): Promise<SwitchResult>
  switchOff(id: string): Promise<{ ok: boolean }>
  remove(id: string): Promise<{ ok: boolean }>
}

export type SaveAccountAnswer = { ok: true; id: string; settings: PublicSettings } | { ok: false; error: MailAccountError }

/** What `attach.inspect` says about a path the page holds (spec 030 AC-1.9). */
export type PathInfo =
  | { kind: 'file'; name: string; size: number }
  | { kind: 'folder'; name: string; files: { path: string; name: string; size: number }[]; skipped: number }
  | { kind: 'failed'; reason: ReadFailure }

/** What `attach.read` answers: the bytes of a granted path, or why not (spec 030 AC-2.4). */
export type PathRead = { ok: true; name: string; size: number; base64: string } | { ok: false; reason: ReadFailure | 'too-big' }

/** The API the preload exposes to the renderer as `window.desktop`. */
export interface DesktopApi {
  platform: string
  /** Gives the window its keyboard and mouse back after a native confirm/alert (Electron leaves it dead on Windows). */
  refocus(): void
  coordinator: {
    send(message: RequestEnvelope): void
    /** 80 ms of mono 16 kHz Int16 microphone audio for the voice assistant. */
    sendAudio(pcm: ArrayBuffer): void
    onMessage(listener: (message: CoordinatorMessage) => void): () => void
    onConnected(listener: () => void): () => void
  }
  /** The mail accounts (spec 049). The password goes only through `setPassword`; an unknown id throws and stores nothing. */
  mail: {
    saveAccount(id: string | null, input: MailAccountInput): Promise<SaveAccountAnswer>
    removeAccount(id: string): Promise<PublicSettings>
    setDefault(id: string): Promise<PublicSettings>
    setPassword(id: string, password: string): Promise<PublicSettings>
  }
  /** The password fields of a connect card (spec 052): the values go to main's memory and are used once by the apply, never to the coordinator. */
  mcp: {
    stageSecrets(threadId: string, server: string, values: Record<string, string>): Promise<void>
    dropSecrets(threadId: string, server: string): Promise<void>
  }
  settings: {
    get(): Promise<PublicSettings>
    update(patch: Partial<PublicSettings>): Promise<PublicSettings>
    setApiKey(provider: SecretProviderId, apiKey: string): Promise<PublicSettings>
    setCompanySecret(companyId: string, secret: string): Promise<PublicSettings>
    onChanged(listener: () => void): () => void
  }
  /** The interface preferences live in the window (spec 041 AC-5.4): main asks it to apply a change from the chat; the listener returns the values it replaced. */
  ui: {
    onPrefs(listener: (patch: UiPrefsPatch) => UiPrefsPatch): () => void
  }
  instagram: {
    status(): Promise<InstagramStatus>
    /** Opens Instagram's login page in the app's browser; resolves when that window closes. */
    connect(): Promise<InstagramStatus>
    disconnect(): Promise<InstagramStatus>
  }
  skills: SkillsDesktopApi
  catalog: CatalogDesktopApi
  browser: {
    /** «Forget» in Settings (spec 037 AC-4.4): the cookies and storage of a saved site, a sign-in provider or (`'all'`) every site go at once. */
    forget(target: { host: string; provider?: string } | 'all'): Promise<void>
    /** The docked panel of Alma's browser (spec 055). */
    panel: BrowserPanelApi
  }
  remote: {
    /** After a successful rename or move in the vault view: the folder's remote exclusions follow it (no dialog). */
    moveExclusions(from: string, to: string): Promise<void>
  }
  /** Files for the chat composer (spec 030). The page never reads the disk: main answers only for paths it granted. */
  attach: {
    /** Preload only: the disk path of a dropped or pasted `File` ('' when it has none, like a pasted screenshot). Grants it once. */
    pathOf(file: File): string
    /** Native dialog, several files, no type filter. Grants the returned paths; cancelling returns `[]`. */
    pick(): Promise<string[]>
    /** A granted path: its size, or for a folder its direct regular files (granted) and how many entries were skipped. */
    inspect(path: string): Promise<PathInfo>
    /** The bytes of a granted path (size checked before reading); the grant is used up. */
    read(path: string): Promise<PathRead>
  }
  /** Requests for input raised by an agent (spec 054). The value of an answer goes to main only, never to the coordinator. */
  onInputRequest(listener: (request: InputRequestView) => void): () => void
  onInputClosed(listener: (requestId: string, why: InputOutcome | 'answeredElsewhere') => void): () => void
  answerInput(requestId: string, answer: { value: string } | { cancel: true }): Promise<void>
  /** A notification was clicked: show this thread. */
  onOpenThread(listener: (threadId: string) => void): () => void
  /** A reminder fired: shown inside the app too, since OS toasts can be dropped. */
  onReminder(listener: (reminder: { title: string; body: string }) => void): () => void
  /** The main window was shown (true) or hidden or minimized (false); the page visibility API cannot tell, because the window keeps `backgroundThrottling: false`. */
  onWindowShown(listener: (shown: boolean) => void): () => void
  pickFolder(): Promise<string | null>
  openPath(path: string): Promise<string>
  /** Documents\Alma\Vault: where a new vault goes by default. */
  defaultVaultPath(): Promise<string>
}
