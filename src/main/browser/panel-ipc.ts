// The commands of the browser panel that come from the main window (spec 055 AC-5.3): one channel, a validated payload, the window's own trusted-sender check.
// No `electron` import: the shell hands in an `IpcLike`.
import type { BrowserBarState } from '../../shared/browser/bar'
import { type PanelCommand, PanelCommandSchema } from '../../shared/browser/dock'

/** One method per member of `PanelCommandSchema`, plus the state the panel reads when it mounts. */
export interface PanelCommands {
  stop(): void
  take(): void
  give(): void
  close(): void
  back(): void | Promise<void>
  forward(): void | Promise<void>
  reload(): void | Promise<void>
  stopLoading(): void
  navigate(address: string): void | Promise<void>
  answerEntry(allow: boolean): void
  answerKeep(keep: boolean): void
  setSlot(raw: unknown): void
  focusPage(): void
  state(): BrowserBarState | null
}

export interface IpcLike {
  on(channel: string, fn: (event: unknown, ...args: unknown[]) => void): void
  handle(channel: string, fn: (event: unknown, ...args: unknown[]) => unknown): void
  removeListener(channel: string, fn: unknown): void
  removeHandler(channel: string): void
}

const CMD = 'browserpanel:cmd'
const STATE = 'browserpanel:state'

function dispatch(command: PanelCommand, commands: PanelCommands): void | Promise<void> {
  switch (command.cmd) {
    case 'stop':
      return commands.stop()
    case 'take':
      return commands.take()
    case 'give':
      return commands.give()
    case 'close':
      return commands.close()
    case 'back':
      return commands.back()
    case 'forward':
      return commands.forward()
    case 'reload':
      return commands.reload()
    case 'stop-loading':
      return commands.stopLoading()
    case 'focus-page':
      return commands.focusPage()
    case 'answer-entry':
      return commands.answerEntry(command.value)
    case 'answer-keep':
      return commands.answerKeep(command.value)
    case 'navigate':
      return commands.navigate(command.address)
    case 'slot':
      return commands.setSlot(command.slot)
  }
}

/** Untrusted, malformed or no-session: nothing happens; an untrusted sender is also reported to the audit (AC-5.3). Returns the function that removes every listener. */
export function registerPanelChannels(ipc: IpcLike, deps: { trusted(event: unknown): boolean; reject(channel: string): void; commands(): PanelCommands | undefined }): () => void {
  const onCommand = (event: unknown, payload: unknown): void => {
    if (!deps.trusted(event)) return deps.reject(CMD)
    const parsed = PanelCommandSchema.safeParse(payload)
    const commands = deps.commands()
    if (!parsed.success || !commands) return
    try {
      void Promise.resolve(dispatch(parsed.data, commands)).catch(() => {})
    } catch {
      /* a command that fails never reaches the sender */
    }
  }
  ipc.on(CMD, onCommand)
  ipc.handle(STATE, (event) => {
    if (!deps.trusted(event)) {
      deps.reject(STATE)
      throw new TypeError('rejected')
    }
    return deps.commands()?.state() ?? null
  })
  return () => {
    ipc.removeListener(CMD, onCommand)
    ipc.removeHandler(STATE)
  }
}
