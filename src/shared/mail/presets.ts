import { emailServersFor } from '../defaults'
import type { MessageKey } from '../i18n/messages'
import type { MailAccount } from './accounts'

export type MailProvider = 'gmail' | 'outlook' | 'icloud' | 'yahoo' | 'other'
export const MAIL_PROVIDERS: readonly MailProvider[] = ['gmail', 'outlook', 'icloud', 'yahoo', 'other']

type Servers = Partial<Pick<MailAccount, 'imapHost' | 'imapPort' | 'smtpHost' | 'smtpPort'>>

// BR-14: no new server; each preset is what `emailServersFor` already answers for that provider's own domain.
const SAMPLE_ADDRESS: Record<Exclude<MailProvider, 'other'>, string> = { gmail: 'x@gmail.com', outlook: 'x@outlook.com', icloud: 'x@icloud.com', yahoo: 'x@yahoo.com' }

export function mailPresetFor(provider: MailProvider): Servers {
  return provider === 'other' ? {} : emailServersFor(SAMPLE_ADDRESS[provider])
}

/** Guessed from the typed address with the same domains `emailServersFor` knows; undefined until there is an `@`. */
export function mailProviderOf(address: string): MailProvider | undefined {
  if (!address.includes('@')) return undefined
  const imapHost = emailServersFor(address).imapHost
  return MAIL_PROVIDERS.find((p) => p !== 'other' && mailPresetFor(p).imapHost === imapHost) ?? 'other'
}

/** BR-16: the only link on the forms is the one Alma already had (Gmail app passwords). */
export function mailAppPasswordLink(provider: MailProvider): string | undefined {
  return provider === 'gmail' ? 'https://myaccount.google.com/apppasswords' : undefined
}

/** Help keys carry no placeholders, so the window can show them as they come. */
export type MailHelpKey = Extract<MessageKey, `mail.help.${string}`>
export type MailHelpBlock = 'password' | 'servers' | 'fields' | 'test.next' | 'test.offline'

/** The dictionary keys of each block of help, in reading order. The renderer shows them as they come; every one exists in es and en (tests). */
export function mailHelpFor(provider: MailProvider, block: MailHelpBlock): MailHelpKey[] {
  switch (block) {
    case 'password':
      return ['mail.help.appPassword.what', 'mail.help.appPassword.why', `mail.help.appPassword.where.${provider}`]
    case 'servers':
      return ['mail.help.servers.what', 'mail.help.servers.where', 'mail.help.servers.unsure']
    case 'fields':
      return ['mail.help.field.label', 'mail.help.field.address', 'mail.help.field.password', 'mail.help.field.imapHost', 'mail.help.field.imapPort', 'mail.help.field.smtpHost', 'mail.help.field.smtpPort']
    case 'test.next':
      return ['mail.help.test.next']
    case 'test.offline':
      return ['mail.help.test.offline']
  }
}

/** AC-8.7: a refused login points to the app password, no connection to the network and the servers, success to nothing. */
export function mailHelpAfterTest(provider: MailProvider, kind: 'ok' | 'login' | 'connect'): MailHelpKey[] {
  if (kind === 'login') return mailHelpFor(provider, 'password')
  return kind === 'connect' ? mailHelpFor(provider, 'test.offline') : []
}
