import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { playUISound } from './umbra/useUISound'
import './styles.css'
import './umbra/base.css'
import './umbra/plain-app.css'
import './vault/vault.css'

// Global sounds: any button/link/tab fires hover and select (audio files in umbra/sounds.config.ts)
const INTERACTIVE = 'button:not(:disabled), [role="button"], [role="tab"], a[href]'
document.addEventListener('pointerover', (e) => {
  const el = (e.target as Element).closest(INTERACTIVE)
  if (el && !el.contains(e.relatedTarget as Node | null)) playUISound('hover')
})
document.addEventListener('click', (e) => {
  if ((e.target as Element).closest(INTERACTIVE)) playUISound('select')
})

// A native confirm/alert leaves Electron's window deaf to clicks on Windows until it is blurred and focused again.
for (const name of ['confirm', 'alert'] as const) {
  const native = window[name].bind(window) as (message?: string) => unknown
  window[name] = ((message?: string) => {
    try {
      return native(message)
    } finally {
      window.desktop.refocus()
    }
  }) as never
}

const root = createRoot(document.getElementById('root')!)

// The modules of the app talk to window.desktop the moment they are imported, so they load after the page is ready.
void Promise.all([import('./App'), import('./i18n/I18nProvider'), import('./umbra/FocusManager')]).then(([{ App }, { I18nProvider }, { FocusProvider }]) =>
  root.render(
    <StrictMode>
      <I18nProvider>
        <FocusProvider>
          <App />
        </FocusProvider>
      </I18nProvider>
    </StrictMode>
  )
)
