import type { Company } from '../types'
import { isComplete, type MailAccount } from './accounts'

/** The mail settings as stored: the list, the default and the opened passwords by account id. */
export interface MailSettingsPart {
  mailAccounts: MailAccount[]
  mailDefaultId: string
  mailSecrets: Record<string, string>
}

export type ResolvedAccount = MailAccount & { password: string }
/** What the tools receive; it carries passwords, so it never reaches the window. */
export interface MailView {
  accounts: ReadonlyArray<ResolvedAccount>
  defaultId: string
}

export function personalView(settings: MailSettingsPart): MailView {
  return { accounts: settings.mailAccounts.map((a) => ({ ...a, password: settings.mailSecrets[a.id] ?? '' })), defaultId: settings.mailDefaultId }
}

/**
 * The mail settings a company agent works with (016 BR-10, spec 049 Q5): its own mailbox as the only account; with an address
 * but no password nothing; with no address only the person's default account. Never any other personal account.
 */
export function companyMail(company: Pick<Company, 'id' | 'email'>, settings: MailSettingsPart, secret: string): MailSettingsPart {
  const { address, imapHost, imapPort, smtpHost, smtpPort } = company.email
  if (address) {
    if (!secret) return { mailAccounts: [], mailDefaultId: '', mailSecrets: {} }
    const id = `company:${company.id}`
    return { mailAccounts: [{ id, label: address, address, imapHost, imapPort, smtpHost, smtpPort }], mailDefaultId: id, mailSecrets: { [id]: secret } }
  }
  const main = settings.mailAccounts.find((a) => a.id === settings.mailDefaultId)
  if (!main) return { mailAccounts: [], mailDefaultId: '', mailSecrets: {} }
  return { mailAccounts: [main], mailDefaultId: main.id, mailSecrets: { [main.id]: settings.mailSecrets[main.id] ?? '' } }
}

export const companyView = (company: Pick<Company, 'id' | 'email'>, settings: MailSettingsPart, secret: string): MailView => personalView(companyMail(company, settings, secret))

/** Complete accounts only: an incomplete one is kept but never used (BR-4). */
export const usable = (view: MailView): MailView => ({ ...view, accounts: view.accounts.filter((a) => isComplete(a, !!a.password)) })

export const labelsOf = (view: MailView): string[] => view.accounts.map((a) => a.label)
