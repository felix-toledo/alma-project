// Channel strategies of the initiative engine (spec 035 §9 item 2): one per channel, so the policy never learns how a channel delivers.
import type { Language } from '../../shared/i18n/language'
import { translate } from '../../shared/i18n/messages'
import { type Candidate, dayKey } from '../../shared/initiative/candidate'
import type { ChatMessage } from '../../shared/types'
import { greetingThreadTitle } from '../generated'
import type { InitiativeChannelStrategy } from './service'
import type { InitiativeStore } from './store'

export interface DesktopDeps {
  store: InitiativeStore
  language(): Language
  now(): Date
  /** Today's greeting conversation (the dream's or the code-built one), when it exists. */
  greetingThread(): string | undefined
  createThread(title: string): string
  /** False when the conversation is gone. */
  append(threadId: string, message: ChatMessage): boolean
  notify(title: string, body: string, threadId: string): void
}

const replyOnly = (candidate: Candidate): boolean => candidate.kind === 'approval-expired' || (candidate.kind === 'followup-result' && candidate.asked !== false)

/** The line goes into the day's conversation (Q12, plan §10 G5); the notification is sent only when the routine or house notice did not already send its own (plan §12 O-9). */
export function desktopChannel(deps: DesktopDeps): InitiativeChannelStrategy {
  const line = (candidate: Candidate): ChatMessage => ({
    role: 'assistant',
    content: [{ type: 'text', text: candidate.text }],
    ts: deps.now().getTime(),
    // Its words come from outside: later turns read it as data (plan §12).
    automatic: true,
    // An asked-for follow-up's result and an approval's expiry are replies: nothing to silence (plan §12 O-8).
    ...(replyOnly(candidate) ? {} : { initiative: { id: candidate.id, category: candidate.category, why: candidate.why, ...(candidate.kind === 'notable' ? { notable: true } : {}) } })
  })
  return {
    name: 'desktop',
    available: () => true,
    async deliver(candidate) {
      const now = deps.now()
      const today = dayKey(now)
      // A follow-up result goes back to the conversation it came from; if that is gone, to a new one (plan §10 G10).
      if (candidate.threadId) {
        let target = candidate.threadId
        if (!deps.append(target, line(candidate))) {
          target = deps.createThread(translate(deps.language(), 'initiative.category.followup'))
          deps.append(target, line(candidate))
        }
        if (!candidate.desktopAlreadyNotified) deps.notify(translate(deps.language(), 'initiative.notify.title'), candidate.text, target)
        return { threadId: target }
      }
      const known = deps.greetingThread() ?? (deps.store.state.dayThread?.day === today ? deps.store.state.dayThread.threadId : undefined)
      let threadId = known
      if (!threadId || !deps.append(threadId, line(candidate))) {
        threadId = deps.createThread(greetingThreadTitle(deps.language(), now))
        deps.store.update((s) => ({ ...s, dayThread: { day: today, threadId: threadId as string } }))
        deps.append(threadId, line(candidate))
      }
      if (!candidate.desktopAlreadyNotified) deps.notify(translate(deps.language(), 'initiative.notify.title'), candidate.text, threadId)
      return { threadId }
    }
  }
}

export interface TelegramStrategyDeps {
  /** The bot is connected and a chat is bound. */
  available(): boolean
  /** Sends the message with its buttons; false when there is no bound chat. */
  notify(initiative: { id: string; text: string; why: string; buttons: boolean }): Promise<boolean>
  /** Appends the line to the Telegram conversation, as the greeting does, so the person's reply has its context. */
  appendLine(text: string): void
}

/** Telegram (spec 035 AC-3.8): the text, the why line and the three buttons; a reply has no buttons (plan §12 O-8). */
export function telegramChannel(deps: TelegramStrategyDeps): InitiativeChannelStrategy {
  return {
    name: 'telegram',
    available: () => deps.available(),
    async deliver(candidate, why) {
      if (!(await deps.notify({ id: candidate.id, text: candidate.text, why, buttons: !replyOnly(candidate) }))) throw new UnboundChat()
      deps.appendLine(`${candidate.text}\n\n${why}`)
    }
  }
}

export interface PhoneStrategyDeps {
  /** Remote access is on with the History scope (Q13). */
  available(): boolean
  /** The content-free push: one fixed code, no text. */
  notify(): Promise<void>
}

/** The phone (spec 035 AC-3.8, AC-8.15): a push with one fixed code and nothing of the candidate. */
export function phoneChannel(deps: PhoneStrategyDeps): InitiativeChannelStrategy {
  return {
    name: 'phone',
    available: () => deps.available(),
    async deliver() {
      await deps.notify()
    }
  }
}

export interface WhatsAppStrategyDeps {
  /** WhatsApp is on and online on some number. */
  available(): boolean
  /** Writes to the owner's own self chat of that number, with the robot mark and no pacing: it is not a message to anyone else (spec 043 AC-9.8). Throws when that number is offline. */
  send(space: string, text: string): Promise<void>
  /** Appends the line to the WhatsApp conversation so a reply has its context. */
  appendLine(space: string, text: string): void
}

/** WhatsApp (spec 043 AC-9.8): the text and its why line, only to the owner's own self chat of the right number; never to anyone else. */
export function whatsappChannel(deps: WhatsAppStrategyDeps): InitiativeChannelStrategy {
  return {
    name: 'whatsapp',
    available: () => deps.available(),
    async deliver(candidate, why) {
      // An item of the Telegram bot or of nothing in particular belongs to the personal number.
      const space = candidate.space?.startsWith('whatsapp:') ? candidate.space : 'whatsapp:personal'
      const text = `${candidate.text}\n\n${why}`
      await deps.send(space, text)
      deps.appendLine(space, text)
    }
  }
}

/** Thrown to the engine, which logs only its name. */
class UnboundChat extends Error {}
