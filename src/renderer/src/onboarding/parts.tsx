import type { ReactNode } from 'react'
import type { StepId } from '../../../shared/onboarding/screens'
import { type MessageKey, translateText } from '../../../shared/i18n/messages'
import { useLanguage, useT } from '../i18n/useT'

/** A choice the person can toggle (a purpose) or pick (a provider): a glass button with a role, 44 px, the app's focus halo. */
export function Tile({ checked, role = 'checkbox', onToggle, children }: { checked: boolean; role?: 'checkbox' | 'radio'; onToggle(): void; children: ReactNode }): React.JSX.Element {
  return (
    <button type="button" role={role} aria-checked={checked} data-focusable className="ob-tile" onClick={onToggle}>
      {children}
    </button>
  )
}

/** Where the person is among the steps that have a screen; the label says it for those who do not see the bar. */
export function StepDots({ steps, current }: { steps: readonly StepId[]; current: StepId }): React.JSX.Element {
  const t = useT()
  const at = Math.max(0, steps.indexOf(current))
  return (
    <div>
      <div className="ob-dots" role="progressbar" aria-valuemin={1} aria-valuemax={steps.length} aria-valuenow={at + 1} aria-valuetext={t(`onboarding.step.${current}`)}>
        {steps.map((step, i) => (
          <span key={step} className="ob-dot" data-done={i <= at} />
        ))}
      </div>
      <span className="ob-dots-label">{t('onboarding.progress', { current: at + 1, total: steps.length })}</span>
    </div>
  )
}

/** For keys that come from data (the screen list): the same dictionaries, read by name. */
export function useText(): (key: string, params?: Record<string, string | number>) => string {
  const language = useLanguage()
  return (key, params) => translateText(language, { key: key as MessageKey, ...(params ? { params } : {}) })
}

export function Head({ title, body }: { title: string; body?: string }): React.JSX.Element {
  const text = useText()
  return (
    <>
      <h1 data-autofocus tabIndex={-1}>
        {text(title)}
      </h1>
      {body && <p>{text(body)}</p>}
    </>
  )
}
