// The only bridge of the browser window's bar (spec 036 AC-2.1): its own channels, never the main window's `window.desktop`.
import { contextBridge, ipcRenderer } from 'electron'
import type { BrowserBarApi, BrowserBarState } from '../shared/browser/bar'

const api: BrowserBarApi = {
  state: () => ipcRenderer.invoke('browserbar:state') as Promise<BrowserBarState>,
  onState(listener) {
    const handler = (_event: Electron.IpcRendererEvent, state: BrowserBarState): void => listener(state)
    ipcRenderer.on('browserbar:state', handler)
    return () => void ipcRenderer.removeListener('browserbar:state', handler)
  },
  stop: () => ipcRenderer.send('browserbar:stop'),
  answerEntry: (allow) => ipcRenderer.send('browserbar:answer', allow),
  takeControl: () => ipcRenderer.send('browserbar:take'),
  giveBack: () => ipcRenderer.send('browserbar:give'),
  answerKeep: (keep) => ipcRenderer.send('browserbar:keep', keep)
}
contextBridge.exposeInMainWorld('browserBar', api)
