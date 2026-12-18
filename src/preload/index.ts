import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { BrowserBarState } from '../shared/browser/bar'
import type { PanelCommand, Rect } from '../shared/browser/dock'
import type { DesktopApi, PathInfo, PathRead, SaveAccountAnswer } from '../shared/desktop-api'
import type { MailAccountInput } from '../shared/mail/accounts'
import type { UiPrefsPatch } from '../shared/settings-registry'
import type { InputOutcome } from '../shared/input/request'
import type { AudioEnvelope, CoordinatorMessage, InputRequestView, InstagramStatus, McpServerStatus, PublicSettings, RequestEnvelope, SecretProviderId } from '../shared/types'

const panelCommand = (command: PanelCommand): void => ipcRenderer.send('browserpanel:cmd', command)
const on = <A extends unknown[]>(channel: string, listener: (...args: A) => void): (() => void) => {
  const handler = (_event: Electron.IpcRendererEvent, ...args: unknown[]): void => listener(...(args as A))
  ipcRenderer.on(channel, handler)
  return () => void ipcRenderer.removeListener(channel, handler)
}

// MessagePorts can't cross the context bridge, so the preload keeps the port and relays messages.
let port: MessagePort | null = null
const queue: RequestEnvelope[] = []
const listeners = new Set<(message: CoordinatorMessage) => void>()
const connectionListeners = new Set<() => void>()

ipcRenderer.on('coordinator:port', (event) => {
  port?.close()
  port = event.ports[0]
  port.onmessage = (e) => {
    for (const listener of listeners) listener(e.data as CoordinatorMessage)
  }
  port.start()
  for (const message of queue.splice(0)) port.postMessage(message)
  for (const listener of connectionListeners) listener()
})

// The window's first show can come before React listens (the greeting landing at start, spec 033 BR-29): the request is kept for it.
let unopened: string | null = null
const openListeners = new Set<(threadId: string) => void>()
ipcRenderer.on('app:openThread', (_event, threadId: string) => {
  if (openListeners.size) for (const listener of openListeners) listener(threadId)
  else unopened = threadId
})

ipcRenderer.on('coordinator:restarted', () => ipcRenderer.send('coordinator:connect'))
ipcRenderer.send('coordinator:connect')

const api: DesktopApi = {
  platform: process.platform,
  refocus: () => ipcRenderer.send('window:refocus'),
  coordinator: {
    send(message: RequestEnvelope): void {
      if (port) port.postMessage(message)
      else queue.push(message)
    },
    /**
     * Microphone audio: dropped (not queued) while the coordinator is reconnecting; it's live anyway.
     * Copied, not transferred: a port to a utility process silently drops messages with ArrayBuffers in the transfer list.
     */
    sendAudio(pcm: ArrayBuffer): void {
      port?.postMessage({ kind: 'audio', pcm } satisfies AudioEnvelope)
    },
    onMessage(listener: (message: CoordinatorMessage) => void): () => void {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    onConnected(listener: () => void): () => void {
      connectionListeners.add(listener)
      return () => connectionListeners.delete(listener)
    }
  },
  mail: {
    saveAccount: (id: string | null, input: MailAccountInput): Promise<SaveAccountAnswer> => ipcRenderer.invoke('mail:saveAccount', id, input),
    removeAccount: (id: string): Promise<PublicSettings> => ipcRenderer.invoke('mail:removeAccount', id),
    setDefault: (id: string): Promise<PublicSettings> => ipcRenderer.invoke('mail:setDefault', id),
    setPassword: (id: string, password: string): Promise<PublicSettings> => ipcRenderer.invoke('mail:setPassword', id, password)
  },
  mcp: {
    stageSecrets: (threadId: string, server: string, values: Record<string, string>): Promise<void> => ipcRenderer.invoke('mcp:stageSecrets', threadId, server, values),
    dropSecrets: (threadId: string, server: string): Promise<void> => ipcRenderer.invoke('mcp:dropSecrets', threadId, server)
  },
  settings: {
    get: (): Promise<PublicSettings> => ipcRenderer.invoke('settings:get'),
    update: (patch: Partial<PublicSettings>): Promise<PublicSettings> => ipcRenderer.invoke('settings:update', patch),
    setApiKey: (provider: SecretProviderId, apiKey: string): Promise<PublicSettings> =>
      ipcRenderer.invoke('settings:setApiKey', provider, apiKey),
    setCompanySecret: (companyId: string, secret: string): Promise<PublicSettings> => ipcRenderer.invoke('settings:setCompanySecret', companyId, secret),
    onChanged(listener: () => void): () => void {
      const handler = (): void => listener()
      ipcRenderer.on('settings:changed', handler)
      return () => ipcRenderer.removeListener('settings:changed', handler)
    }
  },
  ui: {
    onPrefs(listener: (patch: UiPrefsPatch) => UiPrefsPatch): () => void {
      const handler = (_event: unknown, request: { id: string; patch: UiPrefsPatch }): void => ipcRenderer.send('ui:prefs.applied', { id: request.id, previous: listener(request.patch) })
      ipcRenderer.on('ui:prefs.apply', handler)
      return () => ipcRenderer.removeListener('ui:prefs.apply', handler)
    }
  },
  instagram: {
    status: (): Promise<InstagramStatus> => ipcRenderer.invoke('instagram:status'),
    connect: (): Promise<InstagramStatus> => ipcRenderer.invoke('instagram:connect'),
    disconnect: (): Promise<InstagramStatus> => ipcRenderer.invoke('instagram:disconnect')
  },
  catalog: {
    list: (statuses: McpServerStatus[]) => ipcRenderer.invoke('catalog:list', statuses),
    switchOn: (id: string, answers?: Record<string, string>, secrets?: Record<string, string>) => ipcRenderer.invoke('catalog:switch-on', id, answers, secrets),
    switchOff: (id: string) => ipcRenderer.invoke('catalog:switch-off', id),
    remove: (id: string) => ipcRenderer.invoke('catalog:remove', id)
  },
  skills: {
    setEnabled: (name: string, on: boolean): Promise<void> => ipcRenderer.invoke('skills:set-enabled', name, on),
    review: (kind: 'folder' | 'zip') => ipcRenderer.invoke('skills:review', kind),
    confirmImport: (reviewId: string, resolution: 'create' | 'rename' | 'replace', newName?: string) => ipcRenderer.invoke('skills:confirm-import', reviewId, resolution, newName),
    discardReview: (reviewId: string): Promise<void> => ipcRenderer.invoke('skills:discard-review', reviewId),
    restoreStarters: (): Promise<void> => ipcRenderer.invoke('skills:restore-starters'),
    restoreOriginal: (name: string): Promise<void> => ipcRenderer.invoke('skills:restore-original', name),
    showNewVersion: (name: string): Promise<string> => ipcRenderer.invoke('skills:show-new-version', name),
    remove: (name: string) => ipcRenderer.invoke('skills:delete', name)
  },
  browser: {
    forget: (target: { host: string; provider?: string } | 'all'): Promise<void> => ipcRenderer.invoke('browser:forget', target),
    // The docked panel (spec 055): one channel for every command, main validates each payload.
    panel: {
      state: (): Promise<BrowserBarState | null> => ipcRenderer.invoke('browserpanel:state'),
      onState: (listener: (state: BrowserBarState | null) => void) => on('browserpanel:state', listener),
      stop: () => panelCommand({ cmd: 'stop' }),
      close: () => panelCommand({ cmd: 'close' }),
      takeControl: () => panelCommand({ cmd: 'take' }),
      giveBack: () => panelCommand({ cmd: 'give' }),
      answerEntry: (allow: boolean) => panelCommand({ cmd: 'answer-entry', value: allow }),
      answerKeep: (keep: boolean) => panelCommand({ cmd: 'answer-keep', value: keep }),
      navigate: (address: string) => panelCommand({ cmd: 'navigate', address }),
      back: () => panelCommand({ cmd: 'back' }),
      forward: () => panelCommand({ cmd: 'forward' }),
      reload: () => panelCommand({ cmd: 'reload' }),
      stopLoading: () => panelCommand({ cmd: 'stop-loading' }),
      setSlot: (slot: Rect | null) => panelCommand({ cmd: 'slot', slot }),
      focusPage: () => panelCommand({ cmd: 'focus-page' }),
      onFocusAddress: (listener: () => void) => on('browserpanel:focus-address', listener),
      onFocusChat: (listener: () => void) => on('browserpanel:focus-chat', listener)
    }
  },
  remote: {
    moveExclusions: (from: string, to: string): Promise<void> => ipcRenderer.invoke('remote:moveExclusions', { from, to })
  },
  attach: {
    // Only a real File (dropped from the computer) has a path; the grant is sent before any inspect or read of it.
    pathOf(file: File): string {
      const path = webUtils.getPathForFile(file)
      if (path) ipcRenderer.send('attach:grant', path)
      return path
    },
    pick: (): Promise<string[]> => ipcRenderer.invoke('attach:pick'),
    inspect: (path: string): Promise<PathInfo> => ipcRenderer.invoke('attach:inspect', path),
    read: (path: string): Promise<PathRead> => ipcRenderer.invoke('attach:read', path)
  },
  onInputRequest(listener: (request: InputRequestView) => void): () => void {
    const handler = (_event: unknown, request: InputRequestView): void => listener(request)
    ipcRenderer.on('input:request', handler)
    return () => ipcRenderer.removeListener('input:request', handler)
  },
  onInputClosed(listener: (requestId: string, why: InputOutcome | 'answeredElsewhere') => void): () => void {
    const handler = (_event: unknown, requestId: string, why: InputOutcome | 'answeredElsewhere'): void => listener(requestId, why)
    ipcRenderer.on('input:closed', handler)
    return () => ipcRenderer.removeListener('input:closed', handler)
  },
  answerInput: (requestId: string, answer: { value: string } | { cancel: true }): Promise<void> => ipcRenderer.invoke('input:answer', requestId, answer),
  onOpenThread(listener: (threadId: string) => void): () => void {
    openListeners.add(listener)
    if (unopened) listener(unopened)
    unopened = null
    return () => openListeners.delete(listener)
  },
  onReminder(listener: (reminder: { title: string; body: string }) => void): () => void {
    const handler = (_event: unknown, reminder: { title: string; body: string }): void => listener(reminder)
    ipcRenderer.on('app:reminder', handler)
    return () => ipcRenderer.removeListener('app:reminder', handler)
  },
  onWindowShown: (listener: (shown: boolean) => void): (() => void) => on('app:shown', listener),
  pickFolder: (): Promise<string | null> => ipcRenderer.invoke('dialog:pickFolder'),
  openPath: (path: string): Promise<string> => ipcRenderer.invoke('shell:openPath', path),
  defaultVaultPath: (): Promise<string> => ipcRenderer.invoke('vault:defaultPath')
}

contextBridge.exposeInMainWorld('desktop', api)
