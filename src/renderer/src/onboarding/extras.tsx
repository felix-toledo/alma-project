import { useEffect, useState } from 'react'
import { PROVIDER_NAMES } from '../../../shared/defaults'
import { ECONOMY_MODELS } from '../../../shared/dream/model'
import type { DreamStatusView } from '../../../shared/dream/settings'
import { MAIL_ACCOUNT_LIMIT, MAIL_LABEL_MAX, type MailAccountError } from '../../../shared/mail/accounts'
import { mailAppPasswordLink, mailPresetFor, mailProviderOf } from '../../../shared/mail/presets'
import { dreamSwitchPatch, initiativesSwitchPatch } from '../../../shared/onboarding/flow'
import { acceptRecommendationPatch } from '../../../shared/recommendation/settings'
import { useT } from '../i18n/useT'
import { request } from '../lib/coordinator'
import { Head, useText } from './parts'
import type { ScreenProps } from './types'

function Switch({ on, label, onToggle }: { on: boolean; label: string; onToggle(): void }): React.JSX.Element {
  return (
    <div className="row">
      <button type="button" className="switch" role="switch" aria-checked={on} aria-label={label} onClick={onToggle}>
        <span className="switch-knob" />
      </button>
      <span>{label}</span>
    </div>
  )
}

export function VaultScreen({ settings, update, advance }: ScreenProps): React.JSX.Element {
  const t = useT()
  const [path, setPath] = useState('')
  const [error, setError] = useState('')
  useEffect(() => {
    void window.desktop.defaultVaultPath().then(setPath)
  }, [])
  const use = async (folder: string, init: boolean): Promise<void> => {
    setError('')
    try {
      // The proposed folder is created or opened as the Vault view does; a folder the person picked is only opened.
      if (init) await request({ method: 'vault.init', path: folder })
      await update({ activeVault: folder, vaults: [...new Set([...settings.vaults, folder])] })
      advance()
    } catch (e) {
      setError((e as Error).message)
    }
  }
  const active = settings.activeVault
  return (
    <>
      <Head title="onboarding.vault.title" body="onboarding.vault.body" />
      {active ? (
        <p className="ob-ok" role="status">
          {t('onboarding.vault.ready', { path: active })}
        </p>
      ) : (
        <div className="row">
          <button type="button" className="primary" disabled={!path} onClick={() => void use(path, true)}>
            {t('onboarding.vault.use', { path })}
          </button>
          <button
            type="button"
            onClick={async () => {
              const folder = await window.desktop.pickFolder()
              if (folder) await use(folder, false)
            }}
          >
            {t('onboarding.vault.choose')}
          </button>
        </div>
      )}
      {error && (
        <p className="ob-error ob-small" role="alert">
          {error}
        </p>
      )}
    </>
  )
}

export function MailAddressScreen({ settings, draft, setDraft, register, skipStep }: ScreenProps): React.JSX.Element {
  const t = useT()
  const accounts = settings.mailAccounts
  const unknown = draft.mailAddress.includes('@') && mailProviderOf(draft.mailAddress) === 'other'
  useEffect(() => {
    register(async () => {
      // Nothing typed, an address Alma cannot fill in by itself, or accounts that already exist: the step ends here (AC-3.5).
      const address = draft.mailAddress.trim()
      if (accounts.length || !address || !address.includes('@') || mailProviderOf(address) === 'other') {
        skipStep('mail')
        return false
      }
      return {}
    })
  })
  return (
    <>
      <Head title="onboarding.mail-address.title" body="onboarding.mail-address.body" />
      {accounts.length > 0 ? (
        <p>{t('onboarding.mail.existing', { accounts: accounts.map((a) => `${a.label} (${a.address})`).join(', ') })}</p>
      ) : (
        <input type="email" value={draft.mailAddress} placeholder={t('onboarding.mail-address.placeholder')} aria-label={t('onboarding.mail-address.title')} onChange={(e) => setDraft({ mailAddress: e.target.value })} />
      )}
      {unknown && (
        <p className="ob-small" role="status">
          {t('onboarding.mail.unknown')}
        </p>
      )}
    </>
  )
}

export function MailPasswordScreen({ draft, register, onSettings, skipStep }: ScreenProps): React.JSX.Element {
  const t = useT()
  const text = useText()
  const [password, setPassword] = useState('')
  const [accountId, setAccountId] = useState('')
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  const provider = mailProviderOf(draft.mailAddress) ?? 'other'
  const link = mailAppPasswordLink(provider)

  const errorText = (e: MailAccountError): string => {
    if (e === 'limit') return t('mail.accounts.limit', { max: MAIL_ACCOUNT_LIMIT })
    if (e === 'label.tooLong') return t('mail.accounts.labelTooLong', { max: MAIL_LABEL_MAX })
    if (e === 'label.taken') return t('mail.accounts.labelTaken')
    return t('onboarding.mail.error')
  }

  // One account through the same channels as the Mail tab: the label is the address, the servers come from the known provider (BR-14).
  const add = async (): Promise<boolean> => {
    if (accountId) return true
    const preset = mailPresetFor(provider)
    const address = draft.mailAddress.trim()
    const saved = await window.desktop.mail.saveAccount(null, {
      label: address.slice(0, MAIL_LABEL_MAX),
      address,
      imapHost: preset.imapHost ?? '',
      imapPort: preset.imapPort ?? 993,
      smtpHost: preset.smtpHost ?? '',
      smtpPort: preset.smtpPort ?? 465
    })
    if (!saved.ok) {
      setMessage({ ok: false, text: errorText(saved.error) })
      return false
    }
    onSettings(await window.desktop.mail.setPassword(saved.id, password))
    setPassword('')
    setAccountId(saved.id)
    return true
  }

  const probe = async (): Promise<void> => {
    setMessage(null)
    if (!(await add())) return
    const id = accountId || (await window.desktop.settings.get()).mailAccounts.find((a) => a.address === draft.mailAddress.trim())?.id
    if (!id) return
    await new Promise((resolve) => setTimeout(resolve, 250))
    const result = await request<{ ok: boolean; kind: string; text: string }>({ method: 'email.test', accountId: id })
    setMessage({ ok: result.ok, text: result.ok ? t('onboarding.mail.testOk') : `${t('onboarding.mail.testFailed')} ${result.text}` })
  }

  useEffect(() => {
    register(async () => {
      if (accountId) return {}
      // No password: the account is not created and the step counts as skipped.
      if (!password.trim()) {
        skipStep('mail')
        return false
      }
      return (await add()) ? {} : false
    })
  })

  return (
    <>
      <Head title="onboarding.mail-password.title" body="onboarding.mail-password.body" />
      <input type="password" autoComplete="off" value={password} disabled={!!accountId} aria-label={t('onboarding.mail-password.title')} onChange={(e) => setPassword(e.target.value)} />
      <p className="ob-small">{text('onboarding.mail-password.privacy')}</p>
      {link && (
        <p>
          <a href={link} target="_blank" rel="noreferrer">
            {t('onboarding.provider.openPage', { provider: 'Google' })}
          </a>
        </p>
      )}
      <div className="row">
        <button type="button" className="primary" disabled={(!password.trim() && !accountId) || !draft.mailAddress.trim()} onClick={() => void probe()}>
          {accountId ? t('onboarding.mail.test') : t('onboarding.mail.add')}
        </button>
      </div>
      {message && (
        <p className={message.ok ? 'ob-ok' : 'ob-error'} role="status">
          {message.text}
        </p>
      )}
    </>
  )
}

export function TelegramBotScreen({ settings, register, onSettings, skipStep }: ScreenProps): React.JSX.Element {
  const t = useT()
  const text = useText()
  const [token, setToken] = useState('')
  const saved = settings.providers.telegram.hasKey || settings.providers.telegram.fromEnv
  useEffect(() => {
    register(async () => {
      if (token.trim()) {
        onSettings(await window.desktop.settings.setApiKey('telegram', token))
        setToken('')
        return {}
      }
      if (saved) return {}
      skipStep('telegram')
      return false
    })
  })
  return (
    <>
      <Head title="onboarding.telegram-bot.title" body="onboarding.telegram-bot.body" />
      <input type="password" autoComplete="off" value={token} placeholder={t('onboarding.telegram-bot.placeholder')} aria-label={t('onboarding.telegram-bot.title')} onChange={(e) => setToken(e.target.value)} />
      <p className="ob-small">{text('onboarding.telegram-bot.privacy')}</p>
      {saved && !token && <p className="ob-small ob-ok">{t('onboarding.provider.key.saved')}</p>}
    </>
  )
}

export function TelegramUserScreen({ settings, update, register }: ScreenProps): React.JSX.Element {
  const t = useT()
  const [user, setUser] = useState('')
  useEffect(() => {
    register(async () => {
      // The same rule as the Telegram tab: no @, no duplicates.
      const name = user.trim().replace(/^@/, '')
      if (name && !settings.telegram.allowedUsers.some((u) => u.toLowerCase() === name.toLowerCase())) {
        await update({ telegram: { ...settings.telegram, allowedUsers: [...settings.telegram.allowedUsers, name] } })
      }
      return {}
    })
  })
  return (
    <>
      <Head title="onboarding.telegram-user.title" body="onboarding.telegram-user.body" />
      <input value={user} placeholder={t('onboarding.telegram-user.placeholder')} aria-label={t('onboarding.telegram-user.title')} onChange={(e) => setUser(e.target.value)} />
      {settings.telegram.allowedUsers.length > 0 && <p className="ob-small">{settings.telegram.allowedUsers.map((u) => `@${u}`).join(', ')}</p>}
    </>
  )
}

export function VoiceScreen({ settings, voice, update }: ScreenProps): React.JSX.Element {
  const t = useT()
  const on = settings.voice.enabled
  return (
    <>
      <Head title="onboarding.voice.title" body="onboarding.voice.body" />
      <Switch on={on} label={t('onboarding.voice.switch')} onToggle={() => void update({ voice: { ...settings.voice, enabled: !on } })} />
      {on && voice.state === 'loading' && (
        <p className="ob-small" role="status">
          {t('onboarding.voice.downloading')} {voice.detail ?? ''}
        </p>
      )}
      <p className="ob-small">{t('onboarding.voice.training')}</p>
    </>
  )
}

export function DreamScreen({ settings, update }: ScreenProps): React.JSX.Element {
  const t = useT()
  const [status, setStatus] = useState<DreamStatusView | null>(null)
  useEffect(() => {
    void request<DreamStatusView>({ method: 'dream.status' }).then(setStatus, () => undefined)
  }, [])
  const on = settings.dream.enabled
  return (
    <>
      <Head title="onboarding.dream.title" />
      <p>{t('onboarding.dream.body', { cap: `$${settings.dream.capUsd.toFixed(2)}` })}</p>
      {status && (
        <p className="ob-small">
          {status.choice
            ? t('onboarding.dream.model', { model: status.choice.model, provider: PROVIDER_NAMES[status.choice.provider] })
            : t('onboarding.dream.noKey', { providers: [...new Set(ECONOMY_MODELS.map((r) => PROVIDER_NAMES[r.provider]))].join(', ') })}
        </p>
      )}
      <Switch on={on} label={t('onboarding.dream.switch')} onToggle={() => void update({ dream: { ...settings.dream, ...dreamSwitchPatch(!on).dream } })} />
    </>
  )
}

export function InitiativesScreen({ settings, update }: ScreenProps): React.JSX.Element {
  const t = useT()
  const on = settings.initiatives.enabled
  return (
    <>
      <Head title="onboarding.initiatives.title" />
      <p>{t('onboarding.initiatives.body', { from: settings.initiatives.quietHours.from, to: settings.initiatives.quietHours.to, limit: settings.initiatives.budgetPerChannel })}</p>
      <Switch on={on} label={t('onboarding.initiatives.switch')} onToggle={() => void update({ initiatives: { ...settings.initiatives, ...initiativesSwitchPatch(!on).initiatives } })} />
      <Switch
        on={settings.recommendations.enabled}
        label={t('recommendation.settings.switch')}
        onToggle={() => void update({ recommendations: acceptRecommendationPatch(settings.recommendations, { enabled: !settings.recommendations.enabled }) })}
      />
    </>
  )
}

export function RemoteScreen({ openLink }: ScreenProps): React.JSX.Element {
  const t = useT()
  return (
    <>
      <Head title="onboarding.remote.title" body="onboarding.remote.body" />
      <div className="row">
        <button type="button" onClick={() => openLink('remote')}>
          {t('onboarding.remote.open')}
        </button>
      </div>
    </>
  )
}
