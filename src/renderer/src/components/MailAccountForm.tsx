import { useState } from 'react'
import type { MailAccountError, PublicMailAccount } from '../../../shared/mail/accounts'
import { MAIL_ACCOUNT_LIMIT, MAIL_LABEL_MAX } from '../../../shared/mail/accounts'
import { MAIL_PROVIDERS, mailAppPasswordLink, type MailProvider, mailHelpFor, mailPresetFor, mailProviderOf } from '../../../shared/mail/presets'
import type { PublicSettings } from '../../../shared/types'
import { useT } from '../i18n/useT'

interface Props {
  /** The account being edited; none = a new one. */
  account?: PublicMailAccount
  onSaved(settings: PublicSettings, id: string): void
  onCancel(): void
}

/** Add or edit one mail account. No rule lives here: presets, the guess and the help come from `shared/mail/presets`. */
export function MailAccountForm({ account, onSaved, onCancel }: Props): React.JSX.Element {
  const t = useT()
  const [label, setLabel] = useState(account?.label ?? '')
  const [address, setAddress] = useState(account?.address ?? '')
  const [provider, setProvider] = useState<MailProvider>(account ? (mailProviderOf(account.address) ?? 'other') : 'other')
  // Once the person picks a provider by hand, typing the address no longer changes it.
  const [picked, setPicked] = useState(!!account)
  const [servers, setServers] = useState({ imapHost: account?.imapHost ?? '', imapPort: account?.imapPort ?? 993, smtpHost: account?.smtpHost ?? '', smtpPort: account?.smtpPort ?? 465 })
  const [password, setPassword] = useState('')
  const [error, setError] = useState<MailAccountError | null>(null)
  const [saving, setSaving] = useState(false)

  const choose = (next: MailProvider, byHand: boolean): void => {
    setProvider(next)
    if (byHand) setPicked(true)
    setServers((current) => ({ ...current, ...mailPresetFor(next) }))
  }
  const typeAddress = (value: string): void => {
    setAddress(value)
    const guess = mailProviderOf(value)
    if (!picked && guess && guess !== provider) choose(guess, false)
  }

  const save = async (): Promise<void> => {
    setSaving(true)
    setError(null)
    try {
      const saved = await window.desktop.mail.saveAccount(account?.id ?? null, { label, address: address.trim(), ...servers })
      if (!saved.ok) return setError(saved.error)
      const settings = password.trim() ? await window.desktop.mail.setPassword(saved.id, password) : saved.settings
      onSaved(settings, saved.id)
    } finally {
      setSaving(false)
    }
  }

  const errorText = (e: MailAccountError): string => {
    if (e === 'limit') return t('mail.accounts.limit', { max: MAIL_ACCOUNT_LIMIT })
    if (e === 'label.tooLong') return t('mail.accounts.labelTooLong', { max: MAIL_LABEL_MAX })
    if (e === 'label.empty') return t('mail.accounts.labelEmpty')
    if (e === 'label.taken') return t('mail.accounts.labelTaken')
    return t('mail.accounts.unknown')
  }
  const link = mailAppPasswordLink(provider)
  return (
    <div className="card">
      <h3>{account ? t('mail.accounts.edit') : t('mail.accounts.add')}</h3>

      <fieldset className="field">
        <legend>{t('mail.provider.label')}</legend>
        <div className="row" role="radiogroup" aria-label={t('mail.provider.label')}>
          {MAIL_PROVIDERS.map((id) => (
            <label key={id} className="check">
              <input type="radio" name="mail-provider" checked={provider === id} onChange={() => choose(id, true)} />
              {t(`mail.provider.${id}`)}
            </label>
          ))}
        </div>
      </fieldset>

      <label className="field">
        <span>{t('mail.accounts.label')}</span>
        <input value={label} maxLength={MAIL_LABEL_MAX} placeholder={t('mail.accounts.labelExample')} onChange={(e) => setLabel(e.target.value)} />
        <span className="muted small">{t('mail.help.field.label')}</span>
      </label>

      <label className="field">
        <span>{t('email.address')}</span>
        <input type="email" placeholder={t('email.addressExample')} value={address} onChange={(e) => typeAddress(e.target.value)} />
        <span className="muted small">{t('mail.help.field.address')}</span>
      </label>

      <label className="field">
        <span>{t('email.appPassword')}</span>
        <input type="password" autoComplete="off" placeholder={account?.hasPassword ? t('email.passwordSaved') : t('email.passwordExample')} value={password} onChange={(e) => setPassword(e.target.value)} />
        <span className="muted small">{t('mail.help.field.password')}</span>
      </label>
      <div className="small">
        {mailHelpFor(provider, 'password').map((key) => (
          <p key={key}>
            {t(key)}
            {key.endsWith('.gmail') && link && (
              <>
                {' '}
                <a href={link} target="_blank" rel="noreferrer">
                  {link.replace('https://', '')}
                </a>
              </>
            )}
          </p>
        ))}
      </div>

      <details key={provider === 'other' ? 'open' : 'closed'} open={provider === 'other'}>
        <summary>{t('mail.servers.section')}</summary>
        {mailHelpFor(provider, 'servers').map((key) => (
          <p key={key} className="muted small">
            {t(key)}
          </p>
        ))}
        <div className="row">
          <label className="field grow">
            <span>{t('email.imap')}</span>
            <input value={servers.imapHost} placeholder="imap.example.com" onChange={(e) => setServers({ ...servers, imapHost: e.target.value.trim() })} />
            <span className="muted small">{t('mail.help.field.imapHost')}</span>
          </label>
          <label className="field">
            <span>{t('email.port')}</span>
            <input type="number" value={servers.imapPort} onChange={(e) => setServers({ ...servers, imapPort: Number(e.target.value) || 993 })} />
            <span className="muted small">{t('mail.help.field.imapPort')}</span>
          </label>
        </div>
        <div className="row">
          <label className="field grow">
            <span>{t('email.smtp')}</span>
            <input value={servers.smtpHost} placeholder="smtp.example.com" onChange={(e) => setServers({ ...servers, smtpHost: e.target.value.trim() })} />
            <span className="muted small">{t('mail.help.field.smtpHost')}</span>
          </label>
          <label className="field">
            <span>{t('email.port')}</span>
            <input type="number" value={servers.smtpPort} onChange={(e) => setServers({ ...servers, smtpPort: Number(e.target.value) || 465 })} />
            <span className="muted small">{t('mail.help.field.smtpPort')}</span>
          </label>
        </div>
      </details>

      {error && <p className="small text-danger">{errorText(error)}</p>}
      <div className="row">
        <button className="primary" disabled={saving || !label.trim() || !address.includes('@')} aria-busy={saving} onClick={() => void save()}>
          {t('mail.accounts.save')}
        </button>
        <button className="ghost" onClick={onCancel}>
          {t('common.cancel')}
        </button>
      </div>
    </div>
  )
}
