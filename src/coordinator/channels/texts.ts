// What the code itself says on Telegram and WhatsApp (the agent's own answers follow the person's language, not
// this). Pure and in the app language of the moment, so both channels share it and the tests can read it.
import { APPROVAL_INPUT_LIMIT, canAnswerFrom } from '../../shared/companyAuthoring'
import { sizeLabel } from '../../shared/browser/files'
import type { BrowserSubmitView } from '../../shared/browser/submit'
import { type DoActCard, hostOfOrigin } from '../../shared/recommendation/browser'
import type { Language } from '../../shared/i18n/language'
import { translate, translateText } from '../../shared/i18n/messages'
import type { InputRequestSpec } from '../../shared/input/request'
import type { PendingApproval } from '../../shared/types'

export { APPROVAL_INPUT_LIMIT }

/** What a browser submission or upload would send, as lines: the site, the control, where it goes and every value as the card shows it (spec 037 AC-2.2, AC-5.2). */
function browserSubmitText(language: Language, view: BrowserSubmitView): string {
  const host = new URL(view.origin).hostname
  return [
    translate(language, view.kind === 'upload' ? 'browser.submit.upload.title' : 'browser.submit.title', { host }),
    translate(language, 'browser.submit.page', { title: view.pageTitle }),
    translate(language, 'browser.submit.control', { name: view.control }),
    view.kind === 'upload' && view.fileName !== undefined ? translate(language, 'browser.submit.file', { name: view.fileName, size: sizeLabel(view.fileSize ?? 0) }) : '',
    translate(language, 'browser.submit.destination', { host: view.destinationHost }),
    view.otherSite ? translate(language, 'browser.submit.otherSite') : '',
    ...(view.kind === 'submit' && view.fields.length === 0 ? [translate(language, 'browser.submit.noFields')] : []),
    ...view.fields.map((field) => `${field.label}: ${field.value}`),
    view.moreFields > 0 ? translate(language, 'browser.submit.more', { count: view.moreFields }) : ''
  ]
    .filter(Boolean)
    .join('\n')
}

/** One acting call of a Do run, as lines: the site, the page, the control, the value as the card shows it and that it is signed in (spec 057 AC-6.17, AC-6.26). */
function browserActText(language: Language, view: DoActCard): string {
  return [
    translate(language, 'recommendation.act.title', { host: hostOfOrigin(view.origin) }),
    translate(language, 'browser.submit.page', { title: view.pageTitle }),
    translate(language, 'recommendation.act.control', { name: view.control }),
    view.value !== undefined ? translate(language, 'recommendation.act.value', { value: view.value }) : '',
    view.signedIn ? translate(language, 'recommendation.act.signedIn') : ''
  ]
    .filter(Boolean)
    .join('\n')
}

/** The approval question as plain text; WhatsApp adds how to answer it. A company proposal that does not fit is not cut: it is left to the desktop (spec 029 BR-23). */
export function approvalPrompt(language: Language, approval: PendingApproval, options: { askYesNo?: boolean } = {}): string {
  const input = JSON.stringify(approval.input, null, 1)
  const shown = !canAnswerFrom('telegram', approval, APPROVAL_INPUT_LIMIT)
    ? translate(language, 'chan.seeOnDesktop')
    : input.length > APPROVAL_INPUT_LIMIT
      ? `${input.slice(0, APPROVAL_INPUT_LIMIT)}…`
      : input
  return [
    translate(language, approval.flagged ? 'chan.flagged' : 'chan.allowQuestion'),
    approval.reason ?? '',
    translate(language, 'chan.tool', { name: approval.toolName }),
    approval.webRead ? translate(language, 'browser.approval.read') : '',
    approval.preview?.browserSubmit ? browserSubmitText(language, approval.preview.browserSubmit) : approval.preview?.browserAct ? browserActText(language, approval.preview.browserAct) : shown,
    options.askYesNo ? translate(language, 'wa.yesNo') : ''
  ]
    .filter(Boolean)
    .join('\n')
}

export function approvalButtons(language: Language): { allow: string; always: string; deny: string } {
  return { allow: translate(language, 'tg.allow'), always: translate(language, 'tg.always'), deny: translate(language, 'tg.deny') }
}

/** The line Telegram shows briefly after a button press. */
export function approvalToast(language: Language, decision: 'allow' | 'always' | 'deny'): string {
  return translate(language, decision === 'deny' ? 'tg.toastDenied' : 'tg.toastAllowed')
}

/** A Telegram failure in words the person can act on; anything else keeps its own message. */
export function describeTelegramError(language: Language, error: unknown): string {
  const message = error instanceof Error ? error.message : String(error)
  if (/401|unauthorized/i.test(message)) return translate(language, 'tg.tokenInvalid')
  if (/409|conflict/i.test(message)) return translate(language, 'tg.conflict')
  return message
}

export type InputStatus = 'answeredElsewhere' | 'answered' | 'expired' | 'cancelled'

/** The request message for a person on Telegram: what it is for, where it goes, how to answer, and what Telegram cannot protect (spec 054 AC-2.5, AC-2.6). */
export function inputPromptText(language: Language, spec: InputRequestSpec): string {
  const destination = spec.destination.slot ? `${spec.destination.host} (${spec.destination.slot})` : spec.destination.host
  const how = { secret: 'input.tg.secretHow', choice: 'input.tg.choiceHow', value: 'input.tg.valueHow' } as const
  return [
    translate(language, 'input.tg.purpose', { purpose: translateText(language, spec.label) }),
    translate(language, 'input.tg.destination', { destination }),
    translate(language, how[spec.kind]),
    spec.kind === 'choice' ? '' : translate(language, 'input.tg.orDesktop'),
    spec.kind === 'secret' ? `${translate(language, 'input.tg.notEncrypted')} ${translate(language, 'input.tg.willDelete')}` : ''
  ]
    .filter(Boolean)
    .join('\n')
}

export const inputStatusLine = (language: Language, status: InputStatus): string => translate(language, `input.tg.${status}`)
