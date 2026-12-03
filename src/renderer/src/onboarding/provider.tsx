import { useEffect, useState } from 'react'
import { PROVIDER_NAMES } from '../../../shared/defaults'
import { agentsAfterProviderChoice, ONBOARDING_PROVIDERS, PROVIDER_KEY_PAGE, providerStepsKey } from '../../../shared/onboarding/providers'
import { useT } from '../i18n/useT'
import { request } from '../lib/coordinator'
import { Head, Tile, useText } from './parts'
import type { ScreenProps } from './types'

export function ProviderIntroScreen(): React.JSX.Element {
  return <Head title="onboarding.key.whatIs.title" body="onboarding.key.whatIs.body" />
}

export function ProviderChooseScreen({ settings, draft, setDraft }: ScreenProps): React.JSX.Element {
  const t = useT()
  return (
    <>
      <Head title="onboarding.provider.title" body="onboarding.provider-choose.body" />
      <div className="ob-tiles" role="radiogroup" aria-label={t('onboarding.provider.title')}>
        {ONBOARDING_PROVIDERS.map((provider) => (
          <Tile key={provider} role="radio" checked={draft.provider === provider} onToggle={() => setDraft({ provider })}>
            {PROVIDER_NAMES[provider]}
            {(settings.providers[provider].hasKey || settings.providers[provider].fromEnv) && <span className="badge ok">{'✓'}</span>}
          </Tile>
        ))}
      </div>
    </>
  )
}

type Test = { kind: 'idle' } | { kind: 'testing' } | { kind: 'ok' } | { kind: 'failed'; message: string }

export function ProviderKeyScreen({ settings, draft, register, onSettings, update, advance }: ScreenProps): React.JSX.Element {
  const t = useT()
  const text = useText()
  const provider = draft.provider
  const [key, setKey] = useState('')
  const [test, setTest] = useState<Test>({ kind: 'idle' })
  const saved = settings.providers[provider].hasKey || settings.providers[provider].fromEnv
  const page = PROVIDER_KEY_PAGE[provider]

  // A different provider starts clean.
  useEffect(() => {
    setKey('')
    setTest({ kind: 'idle' })
  }, [provider])

  // Only through the sealed channel; the field is emptied once it is saved.
  const save = async (): Promise<boolean> => {
    if (!key.trim()) return true
    onSettings(await window.desktop.settings.setApiKey(provider, key))
    setKey('')
    return true
  }

  const probe = async (): Promise<void> => {
    setTest({ kind: 'testing' })
    try {
      await save()
      // The coordinator learns the new key a moment after main does.
      await new Promise((resolve) => setTimeout(resolve, 250))
      await request<string[]>({ method: 'models.list', provider })
      setTest({ kind: 'ok' })
      const latest = await window.desktop.settings.get()
      const change = agentsAfterProviderChoice(latest, provider, true)
      if (change) await update(change)
    } catch (error) {
      setTest({ kind: 'failed', message: (error as Error).message })
    }
  }

  useEffect(() => {
    // Next saves a typed key without testing it: testing is optional (Q6).
    register(async () => ((await save()), {}))
  })

  return (
    <>
      <Head title="onboarding.provider-key.title" body="onboarding.provider-key.body" />
      <p className="ob-small">{PROVIDER_NAMES[provider]}</p>
      {saved && !key && <p className="ob-small ob-ok">{t('onboarding.provider.key.saved')}</p>}
      <input type="password" autoComplete="off" value={key} placeholder={t('onboarding.provider.key.placeholder')} aria-label={t('onboarding.provider-key.title')} onChange={(e) => setKey(e.target.value)} />
      <p className="ob-small">{text('onboarding.provider.key.privacy')}</p>
      <div className="row">
        <button type="button" className="primary" disabled={test.kind === 'testing' || (!key.trim() && !saved)} aria-busy={test.kind === 'testing'} onClick={() => void probe()}>
          {test.kind === 'testing' ? t('onboarding.provider.testing') : t('onboarding.provider.test')}
        </button>
      </div>
      {test.kind === 'ok' && (
        <p className="ob-ok" role="status">
          {t('onboarding.provider.testOk')}
        </p>
      )}
      {test.kind === 'failed' && (
        <div role="alert">
          <p className="ob-error">{t('onboarding.provider.testFailed')}</p>
          <p className="ob-small">{test.message}</p>
          <button type="button" className="ghost" onClick={advance}>
            {t('onboarding.provider.saveAnyway')}
          </button>
        </div>
      )}
      <h2 className="ob-small">{t('onboarding.provider.where')}</h2>
      <p className="ob-steps">{text(providerStepsKey(provider))}</p>
      <p>
        {page ? (
          <a href={page} target="_blank" rel="noreferrer">
            {t('onboarding.provider.openPage', { provider: PROVIDER_NAMES[provider] })}
          </a>
        ) : (
          <span className="ob-small">{t('onboarding.provider.noPage', { provider: PROVIDER_NAMES[provider] })}</span>
        )}
      </p>
    </>
  )
}
