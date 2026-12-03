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

// The browser window's bar is this same bundle at its own route (spec 036 AC-2.1); it has its own bridge and none of the app's providers.
const isBrowserBar = window.location.hash === '#browser-bar'
if (isBrowserBar) document.documentElement.classList.add('browser-bar-root')

const root = createRoot(document.getElementById('root')!)

// Each route loads only its own modules: the app's talk to window.desktop the moment they are imported, and the bar's bridge is another one.
if (isBrowserBar) {
  void import('./browser-bar/BrowserBar').then(({ BrowserBar }) =>
    root.render(
      <StrictMode>
        <BrowserBar />
      </StrictMode>
    )
  )
} else {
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
}
