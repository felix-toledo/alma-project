import * as z from 'zod/v4'
import type { AuditEvent } from '../shared/audit'
import type { SaveAccountAnswer } from '../shared/desktop-api'
import { mailPort } from '../shared/mail/accounts'
import type { PublicSettings, Settings } from '../shared/types'
import { mainError } from './messages'
import type { SettingsStore } from './settings'

// The four channels that change the mail accounts (spec 049). A password travels only through `setPassword`, never through `settings:update` (AC-7.2).

const accountInput = z.object({ label: z.string(), address: z.string().trim(), imapHost: z.string().trim(), imapPort: mailPort, smtpHost: z.string().trim(), smtpPort: mailPort })

export interface MailChannelDeps {
  settings: Pick<SettingsStore, 'get' | 'getPublic' | 'saveMailAccount' | 'removeMailAccount' | 'setMailDefault' | 'setMailPassword'>
  audit(event: AuditEvent): void
  /** Hands the new settings to the coordinator and the rest of main. */
  push(settings: Settings): void
}

/** The trail carries key names and account ids only: never an address, a label or a password (AC-7.4). */
export function mailChannels({ settings, audit, push }: MailChannelDeps): {
  saveAccount(id: unknown, input: unknown): SaveAccountAnswer
  removeAccount(id: unknown): PublicSettings
  setDefault(id: unknown): PublicSettings
  setPassword(id: unknown, password: unknown): PublicSettings
} {
  const invalid = (): Error => new Error(mainError(settings.get().language, 'invalid-account'))
  const known = (id: unknown): string => {
    if (typeof id !== 'string' || !settings.get().mailAccounts.some((a) => a.id === id)) throw new Error(mainError(settings.get().language, 'unknown-account'))
    return id
  }
  const changed = (target: string): void => {
    push(settings.get())
    audit({ action: 'settings.update', actor: 'user', target, outcome: 'ok' })
  }
  return {
    saveAccount(id, input) {
      const parsed = accountInput.safeParse(input)
      if (!parsed.success || (id !== null && typeof id !== 'string')) throw invalid()
      const saved = settings.saveMailAccount(id, parsed.data)
      if (!saved.ok) return saved
      changed('mailAccounts')
      return { ok: true, id: saved.id, settings: settings.getPublic() }
    },
    removeAccount(id) {
      settings.removeMailAccount(known(id))
      changed('mailAccounts')
      return settings.getPublic()
    },
    setDefault(id) {
      settings.setMailDefault(known(id))
      changed('mailDefaultId')
      return settings.getPublic()
    },
    setPassword(id, password) {
      const account = known(id)
      if (typeof password !== 'string') throw invalid()
      push(settings.setMailPassword(account, password))
      audit({ action: password.trim() ? 'secret.set' : 'secret.clear', actor: 'user', target: `email:${account}`, outcome: 'ok' })
      return settings.getPublic()
    }
  }
}
