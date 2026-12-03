import { useEffect, useState } from 'react'
import { summaryOf } from '../../../shared/onboarding/flow'
import { ONBOARDING_PROVIDERS } from '../../../shared/onboarding/providers'
import { useT } from '../i18n/useT'
import { request } from '../lib/coordinator'
import { Head, useText } from './parts'
import type { ScreenProps } from './types'

export function SummaryScreen({ settings, openLink }: ScreenProps): React.JSX.Element {
  const t = useT()
  const text = useText()
  const [failed, setFailed] = useState(0)
  useEffect(() => {
    // The lines for the name and purpose are written now if they were waiting for a vault; a full file is reported here.
    void request<{ failed: string[] }>({ method: 'onboarding.writeProfile' }).then((r) => setFailed(r.failed.length), () => undefined)
  }, [])
  const items = summaryOf(settings.onboarding, {
    hasKey: ONBOARDING_PROVIDERS.some((p) => settings.providers[p].hasKey || settings.providers[p].fromEnv),
    vaultActive: !!settings.activeVault,
    mailAccounts: settings.mailAccounts.length,
    telegramOn: settings.providers.telegram.hasKey && settings.telegram.allowedUsers.length > 0,
    voiceOn: settings.voice.enabled,
    dreamOn: settings.dream.enabled,
    initiativesOn: settings.initiatives.enabled,
    memoryNotSaved: failed > 0
  })
  const state = { set: 'onboarding.summary.set', skipped: 'onboarding.summary.skipped', 'not-saved': 'onboarding.summary.notSaved' } as const
  return (
    <>
      <Head title="onboarding.summary.title" body="onboarding.summary.body" />
      <ul className="ob-summary">
        {items.map((item) => (
          <li key={item.step}>
            <span className="ob-grow">{text(`onboarding.summary.step.${item.step}`)}</span>
            <span className={item.state === 'set' ? 'badge ok' : 'badge'}>{t(state[item.state])}</span>
            {item.tab && (
              <button type="button" className="ghost small" onClick={() => openLink(item.tab!)}>
                {t('onboarding.summary.open')}
              </button>
            )}
          </li>
        ))}
      </ul>
    </>
  )
}
