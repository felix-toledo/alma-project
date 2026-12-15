// Telegram channel: the bot runs inside the coordinator (long polling, no server or open port needed).
import { Bot, InlineKeyboard, InputFile, Keyboard, type Context } from 'grammy'
import { audit } from '../../shared/audit'
import { canAnswerFrom } from '../../shared/companyAuthoring'
import { emptySpace } from '../../shared/contacts/space'
import { classifySender } from '../../shared/contacts/tier'
import type { HomeSnapshot, HomeThing } from '../../shared/home'
import type { Language } from '../../shared/i18n/language'
import { type MessageKey, type ParamsArg, translate } from '../../shared/i18n/messages'
import type { LiveEvent, PendingApproval, Settings, TelegramSettings, TelegramStatus, Thread } from '../../shared/types'
import {
  camerasView,
  confirmView,
  HomeTokens,
  homeRoot,
  isHomeOpenText,
  parseHomeCallback,
  roomView,
  scenesView,
  sensitiveActions,
  toggleControl,
  type MenuView
} from './home-menu'
import type { Answer as InitiativeAnswer } from '../../shared/initiative/feedback'
import type { ContactsPort } from '../contacts/service'
import type { MessageRef, TelegramPromptPort } from '../input/broker'
import type { InputRequestSpec } from '../../shared/input/request'
import { APPROVAL_INPUT_LIMIT, approvalButtons, approvalPrompt, approvalToast, describeTelegramError, type InputStatus, inputPromptText, inputStatusLine } from './texts'

const TELEGRAM_LIMIT = 4096
/** Initiative messages remembered so an answer can edit them (spec 035). */
const INITIATIVE_MESSAGES_KEEP = 50
const STATUS_EDIT_MS = 1500
const INITIATIVE_ANSWERS = ['useful', 'notNow', 'never'] as const

export interface TelegramDeps {
  settings(): Settings
  token(): string
  patch(patch: Partial<TelegramSettings>): void
  /** The conversation Telegram talks to; `fresh` starts a new one. */
  conversation(fresh?: boolean): Thread
  /** Runs the agent on the conversation and resolves when it finishes (rejects if one is already running). */
  ask(threadId: string, text: string): Promise<void>
  /** The agent's last answer in the conversation. */
  lastAnswer(threadId: string): string
  /** Turns a voice note into text, or throws if voice isn't set up. */
  transcribe?(audio: ArrayBuffer, mime: string): Promise<string>
  /** Saves a picture the user sent where the agents can look at it; returns its path. */
  saveImage?(bytes: Buffer, name: string): string
  onEvent(listener: (event: LiveEvent) => void): () => void
  respondApproval(approvalId: string, decision: 'allow' | 'deny' | 'always'): void
  /** Records the answer to an initiative (spec 035 AC-4.1); false when the id is unknown or already answered. */
  initiativeFeedback?(id: string, answer: InitiativeAnswer): boolean
  onStatus(status: TelegramStatus): void
  /** Spec 043: what every private chat that is not the owner's is handed to (the external inbox); without it strangers are ignored. */
  contacts?: ContactsPort
  /** Spec 043 AC-3.9: the owner's answer to a contact's request from the buttons; false when it was already answered. */
  answerRequest?(id: string, answer: 'allow' | 'refuse'): Promise<boolean>
  /** Requests for input (spec 054): the owner's text goes here before it becomes a turn. */
  inputs?: {
    offerTelegramText(chatId: number, ref: MessageRef, text: string): Promise<'consumed' | 'ordinary'>
    cancelFromTelegram(requestId: string): void
    answerChoice(requestId: string, index: number): Promise<void>
    closeTelegram(reason: 'cancelled'): void
  }
  /** The house behind the /home panel; snapshot() is null while it is off or still connecting. */
  home?: {
    enabled(): boolean
    snapshot(): HomeSnapshot | null
    status(): string
    control(entityId: string, service: string, data?: Record<string, unknown>): Promise<void>
    cameraPhoto(entityId: string): Promise<Buffer>
  }
}

/** Splits text at paragraph or line breaks so every piece fits in one Telegram message. */
export function splitForTelegram(text: string, limit = TELEGRAM_LIMIT): string[] {
  const pieces: string[] = []
  let rest = text.trim()
  while (rest.length > limit) {
    const window = rest.slice(0, limit)
    const cut = Math.max(window.lastIndexOf('\n\n'), window.lastIndexOf('\n'), window.lastIndexOf('. ') + 1)
    const at = cut > limit * 0.5 ? cut : limit
    pieces.push(rest.slice(0, at).trim())
    rest = rest.slice(at).trim()
  }
  if (rest) pieces.push(rest)
  return pieces
}

const normalizeUser = (name: string): string => name.trim().replace(/^@/, '').toLowerCase()

/**
 * Who may talk to the bot: only private chats; the first allowed user binds their chat, and from then on only that
 * chat is accepted (a username can be changed or taken by someone else, a chat id can't).
 */
export function authorizeChat(
  telegram: TelegramSettings,
  chat: { id: number; type: string } | undefined,
  username: string | undefined,
  /** The sender's numeric id (spec 043 AC-1.2): once stored, both it and the chat must match. In a private chat it equals the chat id when unknown. */
  userId?: number
): 'ok' | 'bind' | 'denied' {
  if (!chat || chat.type !== 'private') return 'denied'
  if (telegram.chatId !== null) {
    const tier = classifySender({ channel: 'telegram', chatType: chat.type, chatId: chat.id, fromId: userId ?? chat.id }, { settings: emptySpace(), ownerChatId: telegram.chatId, ownerUserId: telegram.ownerUserId })
    return tier === 'owner' ? 'ok' : 'denied'
  }
  if (username && telegram.allowedUsers.map(normalizeUser).includes(username.toLowerCase())) return 'bind'
  return 'denied'
}

/** A menu view as an inline keyboard; views without buttons (an empty house) send no keyboard. */
function toInlineKeyboard(view: MenuView): InlineKeyboard | undefined {
  if (!view.buttons.length) return undefined
  const keyboard = new InlineKeyboard()
  view.buttons.forEach((row, index) => {
    if (index) keyboard.row()
    for (const button of row) keyboard.text(button.label, button.data)
  })
  return keyboard
}

export class TelegramChannel {
  private bot: Bot | null = null
  private runningToken = ''
  private status: TelegramStatus = { state: 'off' }
  private approvalMessages = new Map<string, { chatId: number; messageId: number; text: string }>()
  private initiativeMessages = new Map<string, { chatId: number; messageId: number; text: string }>()
  private offApprovals: (() => void) | null = null
  private homeTokens = new HomeTokens()
  /** The messages of open requests for input, to edit them and to answer a question about a failed deletion. */
  private inputMessages = new Map<string, { ref: MessageRef; text: string; keep?: { ref: MessageRef; answer(answer: 'keep' | 'cancel' | 'none'): void } }>()
  private boundChat: number | null | undefined

  constructor(private deps: TelegramDeps) {}

  /** What the code says, in the app language of the moment. */
  private text<K extends MessageKey>(key: K, ...params: ParamsArg<K>): string {
    return translate(this.deps.settings().language, key, ...params)
  }

  currentStatus(): TelegramStatus {
    return this.status
  }

  private setStatus(status: TelegramStatus): void {
    this.status = status
    this.deps.onStatus(status)
  }

  /** Starts, restarts or stops the bot to match settings (call on every settings change). */
  async sync(): Promise<void> {
    const chat = this.deps.settings().telegram.chatId
    if (this.boundChat != null && chat !== this.boundChat) this.deps.inputs?.closeTelegram('cancelled')
    this.boundChat = chat
    const token = this.deps.settings().telegram.enabled ? this.deps.token() : ''
    if (token === this.runningToken) return
    await this.stop()
    this.runningToken = token
    if (!token) return this.setStatus({ state: 'off' })
    await this.start(token)
  }

  private async start(token: string): Promise<void> {
    this.setStatus({ state: 'connecting' })
    const bot = new Bot(token)
    this.wire(bot)
    try {
      await bot.init()
    } catch (error) {
      if (this.runningToken === token) this.setStatus({ state: 'error', error: this.describe(error) })
      return
    }
    if (this.runningToken !== token) return
    this.bot = bot
    this.offApprovals = this.deps.onEvent((event) => this.onEvent(event))
    void bot
      .start({ drop_pending_updates: true, onStart: () => this.setStatus({ state: 'online', username: bot.botInfo.username }) })
      .catch((error) => {
        if (this.bot === bot) this.setStatus({ state: 'error', error: this.describe(error) })
      })
  }

  private wire(bot: Bot): void {
    // Without this, any error thrown in a handler stops polling for good (ALMA's bot went silent that way).
    bot.catch((error) => console.error('[telegram]', error.error))
    // grammY handles updates one by one, so a handler that waits for a whole run would hold the queue while the run
    // waits for an approval button press that is queued behind it. Runs start detached; the callbacks stay awaited.
    const detach = (work: Promise<void>): void => void work.catch((error) => console.error('[telegram]', error))
    bot.command('start', (ctx) => this.onStart(ctx))
    bot.command('nuevo', (ctx) => this.onNew(ctx))
    bot.on('message:text', (ctx) => detach(this.onTextMessage(ctx)))
    bot.on(['message:voice', 'message:audio'], (ctx) => detach(this.onVoice(ctx)))
    bot.on('message:photo', (ctx) => detach(this.onPhoto(ctx)))
    bot.on('callback_query:data', (ctx) => this.onCallback(ctx))
  }

  async stop(): Promise<void> {
    const bot = this.bot
    this.bot = null
    this.offApprovals?.()
    this.offApprovals = null
    this.approvalMessages.clear()
    this.initiativeMessages.clear()
    this.deps.inputs?.closeTelegram('cancelled')
    this.inputMessages.clear()
    if (bot?.isRunning()) await bot.stop().catch(() => {})
  }

  /** Delivers a reminder (or any notice) to the bound chat, if there is one. */
  async notify(text: string): Promise<boolean> {
    const chatId = this.deps.settings().telegram.chatId
    if (!this.bot || chatId === null) return false
    for (const piece of splitForTelegram(text)) await this.bot.api.sendMessage(chatId, piece)
    return true
  }

  /** An initiative with its why line and, unless it is a reply, the three feedback buttons (spec 035 AC-4.1). False when there is no bound chat. */
  async notifyInitiative(initiative: { id: string; text: string; why: string; buttons?: boolean }): Promise<boolean> {
    const chatId = this.deps.settings().telegram.chatId
    if (!this.bot || chatId === null) return false
    const text = `${initiative.text}

${initiative.why}`.slice(0, TELEGRAM_LIMIT)
    const keyboard = new InlineKeyboard()
    if (initiative.buttons !== false) {
      for (const answer of INITIATIVE_ANSWERS) keyboard.text(this.text(`initiative.feedback.${answer}`), `in:${initiative.id}:${answer}`)
    }
    const message = await this.bot.api.sendMessage(chatId, text, initiative.buttons === false ? undefined : { reply_markup: keyboard })
    if (initiative.buttons !== false) {
      this.initiativeMessages.set(initiative.id, { chatId, messageId: message.message_id, text })
      // Only to edit the message once answered; a message from long ago just keeps its buttons removed another way.
      for (const old of [...this.initiativeMessages.keys()].slice(0, Math.max(0, this.initiativeMessages.size - INITIATIVE_MESSAGES_KEEP))) this.initiativeMessages.delete(old)
    }
    return true
  }

  /** A contact's request with Allow and Refuse beside it (spec 043 AC-3.4, AC-3.9). The words are the contact's: the line says so. */
  async notifyRequest(id: string, text: string): Promise<boolean> {
    const chatId = this.deps.settings().telegram.chatId
    if (!this.bot || chatId === null) return false
    const keyboard = new InlineKeyboard().text(this.text('contacts.request.allow'), `cr:${id}:allow`).text(this.text('contacts.request.refuse'), `cr:${id}:refuse`)
    await this.bot.api.sendMessage(chatId, text, { reply_markup: keyboard })
    return true
  }

  /** Sends a picture (a camera still) to the bound chat. */
  async notifyPhoto(jpeg: Buffer, caption: string): Promise<boolean> {
    const chatId = this.deps.settings().telegram.chatId
    if (!this.bot || chatId === null) return false
    await this.bot.api.sendPhoto(chatId, new InputFile(jpeg, 'alma.jpg'), { caption: caption.slice(0, 1000) })
    return true
  }

  /** True for the owner. The first allowed user binds their chat and numeric id; an old bind gets its id filled in once (spec 043 AC-1.2, AC-1.5). */
  private check(ctx: Context): boolean {
    const telegram = this.deps.settings().telegram
    const verdict = authorizeChat(telegram, ctx.chat, ctx.from?.username, ctx.from?.id)
    if (verdict === 'bind') {
      audit({ action: 'channel.bind', actor: 'remote', target: 'telegram', outcome: 'ok' })
      this.deps.patch({ chatId: ctx.chat!.id, ...(typeof ctx.from?.id === 'number' ? { ownerUserId: ctx.from.id } : {}) })
    } else if (verdict === 'ok' && (telegram.ownerUserId ?? null) === null && typeof ctx.from?.id === 'number') {
      audit({ action: 'channel.bind', actor: 'remote', target: 'telegram', outcome: 'ok', detail: { filled: 'userId' } })
      this.deps.patch({ ownerUserId: ctx.from!.id })
    }
    // Strangers can write to a bot at will: one line a minute, and only the kind of chat (no names, no text).
    if (verdict === 'denied') audit({ action: 'channel.denied', actor: 'remote', target: 'telegram', outcome: 'denied', detail: { chat: ctx.chat?.type ?? 'unknown' }, throttle: true })
    return verdict !== 'denied'
  }

  /** Someone who is not the owner: no reply, ever (spec 043 AC-4.2). A private chat goes to the external inbox; a group is ignored. */
  private async deny(ctx: Context, content: { text?: string; media?: boolean } = {}): Promise<void> {
    if (ctx.chat?.type !== 'private' || !ctx.from || !this.deps.contacts) return
    // Not awaited: a contact's turn (a model run and a paced reply) must not hold up the owner's own updates.
    void this.deps.contacts.inbound('telegram', {
      inbound: { channel: 'telegram', chatType: ctx.chat.type, chatId: ctx.chat.id, fromId: ctx.from.id },
      text: content.text ?? '',
      media: content.media ?? false,
      send: async (reply) => {
        try {
          for (const piece of splitForTelegram(reply)) await ctx.reply(piece)
          return 'sent'
        } catch {
          return 'dropped'
        }
      }
    }).catch((error: Error) => console.error('[telegram] contacts:', error.name))
  }

  /** The owner pressed send on a drafted answer (spec 043 AC-3.6): a private chat's id is the person's id. */
  async sendToContact(handle: string, text: string): Promise<'sent' | 'dropped'> {
    if (!this.bot) return 'dropped'
    try {
      for (const piece of splitForTelegram(text)) await this.bot.api.sendMessage(Number(handle), piece)
      return 'sent'
    } catch {
      return 'dropped'
    }
  }

  private async onStart(ctx: Context): Promise<void> {
    // A one-time code from the desktop re-binds the bot to this chat (AC-1.4). Any other /start is an ordinary message.
    const code = typeof ctx.match === 'string' ? ctx.match.trim() : ''
    if (code && ctx.chat?.type === 'private' && ctx.from && this.deps.contacts?.redeemBind(code)) {
      audit({ action: 'channel.bind', actor: 'remote', target: 'telegram', outcome: 'ok', detail: { via: 'code' } })
      this.deps.patch({ chatId: ctx.chat.id, ownerUserId: ctx.from.id })
      return void (await ctx.reply(this.text('tg.start'), { reply_markup: new Keyboard().text(this.text('tg.homeButton')).resized() }))
    }
    // An invite code from the owner makes the sender a trusted contact, bound by its numeric id (AC-2.5). A wrong code is an ordinary message.
    if (code && ctx.chat?.type === 'private' && ctx.from && authorizeChat(this.deps.settings().telegram, ctx.chat, ctx.from.username, ctx.from.id) === 'denied' && this.deps.contacts?.redeemInvite?.('telegram', code, { id: ctx.from.id })) {
      audit({ action: 'channel.bind', actor: 'remote', target: 'telegram', outcome: 'ok', detail: { via: 'invite' } })
      return void (await ctx.reply(this.text('chan.contact.invited')))
    }
    if (!this.check(ctx)) return this.deny(ctx, { text: ctx.message?.text ?? '' })
    await ctx.reply(this.text('tg.start'), { reply_markup: new Keyboard().text(this.text('tg.homeButton')).resized() })
  }

  /** The Casa panel: rooms, scenes and cameras as buttons, from the same snapshot the Home window shows. */
  private async onHome(ctx: Context): Promise<void> {
    if (!this.check(ctx)) return this.deny(ctx, { text: ctx.message?.text ?? '' })
    const home = this.deps.home
    if (!home?.enabled()) return void (await ctx.reply(this.text('tg.homeOff')))
    const snapshot = home.snapshot()
    if (!snapshot) return void (await ctx.reply(this.text('tg.homeNotReady', { status: home.status() })))
    const view = homeRoot(snapshot, this.deps.settings().language, this.homeTokens)
    await ctx.reply(view.text, { reply_markup: toInlineKeyboard(view) })
  }

  private async onNew(ctx: Context): Promise<void> {
    if (!this.check(ctx)) return this.deny(ctx, { text: ctx.message?.text ?? '' })
    this.deps.conversation(true)
    await ctx.reply(this.text('chan.newDone'))
  }

  private async onVoice(ctx: Context): Promise<void> {
    if (!this.check(ctx)) return this.deny(ctx, { media: true })
    const media = ctx.message?.voice ?? ctx.message?.audio
    if (!media || !this.deps.transcribe) {
      await ctx.reply(this.text('chan.noVoice'))
      return
    }
    try {
      const file = await ctx.getFile()
      const response = await fetch(`https://api.telegram.org/file/bot${this.runningToken}/${file.file_path}`)
      const text = await this.deps.transcribe(await response.arrayBuffer(), media.mime_type ?? 'audio/ogg')
      if (!text.trim()) return void (await ctx.reply(this.text('chan.noAudio')))
      await ctx.reply(`🎙️ «${text.trim()}»`)
      await this.onText(ctx, text)
    } catch (error) {
      await ctx.reply(this.text('chan.audioFailed', { error: this.describe(error) }))
    }
  }

  /** A photo becomes a file in the inbox, and the agent is told where it is (look_at_image reads it). */
  private async onPhoto(ctx: Context): Promise<void> {
    if (!this.check(ctx)) return this.deny(ctx, { media: true })
    if (!this.deps.saveImage) return void (await ctx.reply(this.text('tg.noPhotos')))
    try {
      const photo = ctx.message!.photo!.at(-1)!
      const file = await ctx.api.getFile(photo.file_id)
      const response = await fetch(`https://api.telegram.org/file/bot${this.runningToken}/${file.file_path}`)
      const path = this.deps.saveImage(Buffer.from(await response.arrayBuffer()), `telegram-${photo.file_unique_id}.jpg`)
      await this.onText(ctx, `[The user sent you an image: ${path}. Look at it with look_at_image.]${ctx.message!.caption ? `
${ctx.message!.caption}` : ''}`)
    } catch (error) {
      await ctx.reply(this.text('tg.photoFailed', { error: this.describe(error) }))
    }
  }

  /** A text message: the owner's reply to an open request for input is taken here, before it can become a turn (spec 054). Voice and photos reach `onText` directly and are never replies. */
  private async onTextMessage(ctx: Context): Promise<void> {
    const text = ctx.message?.text
    const chatId = ctx.chat?.id
    // authorizeChat alone (no binding, no audit): a request can only be open in a chat that is already bound
    if (text !== undefined && chatId !== undefined && this.deps.inputs && authorizeChat(this.deps.settings().telegram, ctx.chat, ctx.from?.username, ctx.from?.id) === 'ok') {
      if ((await this.deps.inputs.offerTelegramText(chatId, { chatId, messageId: ctx.message!.message_id }, text)) === 'consumed') return
    }
    return this.onText(ctx, text ?? '')
  }

  private async onText(ctx: Context, text: string): Promise<void> {
    if (!this.check(ctx)) return this.deny(ctx, { text })
    // /home opens the panel instead of asking the agent. It is caught here (not with bot.command) because grammY
    // runs both a command handler and the text handler for a command, which would send the panel twice.
    if (isHomeOpenText(text, this.deps.settings().language)) return this.onHome(ctx)
    const chatId = ctx.chat!.id
    const thread = this.deps.conversation()
    const placeholder = await ctx.reply(this.text('chan.thinking'))
    let lastStatus = ''
    let lastEdit = 0
    const off = this.deps.onEvent((event) => {
      if (event.type !== 'stream.tool' || event.scope.threadId !== thread.id) return
      const status = this.text('chan.thinkingTool', { tool: event.name.replace(/^mcp__/, '').replace(/_/g, ' ') })
      const now = Date.now()
      if (status === lastStatus || now - lastEdit < STATUS_EDIT_MS) return
      lastStatus = status
      lastEdit = now
      void ctx.api.editMessageText(chatId, placeholder.message_id, status).catch(() => {})
    })
    let answer: string
    try {
      await this.deps.ask(thread.id, text)
      answer = this.deps.lastAnswer(thread.id) || this.text('chan.done')
    } catch (error) {
      answer = this.text('chan.failed', { error: this.describe(error) })
    } finally {
      off()
    }
    const [first, ...rest] = splitForTelegram(answer)
    await ctx.api.editMessageText(chatId, placeholder.message_id, first).catch(() => ctx.reply(first))
    for (const piece of rest) await ctx.reply(piece)
  }

  /** Approvals for the Telegram conversation also show up here, with buttons. */
  private onEvent(event: LiveEvent): void {
    const { threadId, chatId } = this.deps.settings().telegram
    if (!this.bot || chatId === null) return
    if (event.type === 'approval.request' && event.approval.threadId === threadId) void this.askApproval(chatId, event.approval)
    if (event.type === 'approval.resolved') {
      const sent = this.approvalMessages.get(event.approvalId)
      if (!sent) return
      this.approvalMessages.delete(event.approvalId)
      void this.bot.api.editMessageText(sent.chatId, sent.messageId, `${sent.text}\n\n${this.text(event.expired ? 'tg.expired' : 'tg.answered')}`).catch(() => {})
    }
  }

  /** An approval of an unattended run (spec 035 AC-5.1); the ids come back so a restart can edit the message. Null when there is no bound chat. */
  async sendApproval(approval: PendingApproval): Promise<{ chatId: number; messageId: number } | null> {
    const chatId = this.deps.settings().telegram.chatId
    if (!this.bot || chatId === null) return null
    return this.askApproval(chatId, approval)
  }

  /** A message an earlier run left behind: the fixed expired line, and no keyboard (spec 035 AC-5.4). */
  async expireMessage(chatId: number, messageId: number): Promise<void> {
    await this.bot?.api.editMessageText(chatId, messageId, this.text('tg.expired'))
  }

  private async askApproval(chatId: number, approval: PendingApproval): Promise<{ chatId: number; messageId: number }> {
    const language = this.deps.settings().language
    const text = approvalPrompt(language, approval)
    const buttons = approvalButtons(language)
    const keyboard = new InlineKeyboard()
    // Rechazar always stays; Permitir only when the whole input is on screen (spec 029 BR-23).
    if (canAnswerFrom('telegram', approval, APPROVAL_INPUT_LIMIT)) keyboard.text(buttons.allow, `ap:${approval.approvalId}:allow`)
    if (approval.allowAlways) keyboard.text(buttons.always, `ap:${approval.approvalId}:always`)
    keyboard.text(buttons.deny, `ap:${approval.approvalId}:deny`)
    const message = await this.bot!.api.sendMessage(chatId, text, { reply_markup: keyboard })
    this.approvalMessages.set(approval.approvalId, { chatId, messageId: message.message_id, text })
    return { chatId, messageId: message.message_id }
  }

  private async onCallback(ctx: Context): Promise<void> {
    const data = ctx.callbackQuery?.data ?? ''
    if (data.startsWith('ip:')) return this.onInputCallback(ctx, data)
    if (data.startsWith('hm:')) {
      if (!this.check(ctx)) return void (await ctx.answerCallbackQuery())
      return this.onHomeCallback(ctx, data)
    }
    const contactRequest = /^cr:([\w-]+):(allow|refuse)$/.exec(data)
    if (contactRequest) {
      // Only the bound chat and its numeric id decide (010 AC-6.4); anyone else's tap does nothing.
      if (!this.check(ctx)) return void (await ctx.answerCallbackQuery())
      const done = await this.deps.answerRequest?.(contactRequest[1], contactRequest[2] as 'allow' | 'refuse')
      return void (await ctx.answerCallbackQuery(done ? { text: this.text('tg.answered') } : undefined))
    }
    const initiative = /^in:([\w-]+):(useful|notNow|never)$/.exec(data)
    if (initiative) return this.onInitiativeCallback(ctx, initiative[1], initiative[2] as InitiativeAnswer)
    const match = /^ap:([\w-]+):(allow|always|deny)$/.exec(data)
    if (!match || !this.check(ctx)) return void (await ctx.answerCallbackQuery())
    this.deps.respondApproval(match[1], match[2] as 'allow' | 'always' | 'deny')
    await ctx.answerCallbackQuery({ text: approvalToast(this.deps.settings().language, match[2] as 'allow' | 'always' | 'deny') })
  }

  /** The request for input as a Telegram port: the broker decides, this only talks to the chat (spec 054). */
  readonly prompts: TelegramPromptPort = {
    send: (spec) => this.sendInput(spec),
    edit: (ref, status) => this.editInput(ref, status),
    deleteReply: async (ref) => {
      try {
        return Boolean(await this.bot?.api.deleteMessage(ref.chatId, ref.messageId))
      } catch {
        return false
      }
    },
    askKeep: (ref, requestId) => this.askKeep(ref, requestId)
  }

  private async sendInput(spec: InputRequestSpec): Promise<MessageRef | null> {
    const chatId = this.deps.settings().telegram.chatId
    if (!this.bot || chatId === null) return null
    const language = this.deps.settings().language
    const text = inputPromptText(language, spec)
    const keyboard = new InlineKeyboard()
    if (spec.kind === 'choice') spec.options?.forEach((option, index) => keyboard.text(option, `ip:${spec.requestId}:c${index}`).row())
    keyboard.text(this.text('input.tg.cancel'), `ip:${spec.requestId}:cancel`)
    const message = await this.bot.api.sendMessage(chatId, text, { reply_markup: keyboard })
    const ref = { chatId, messageId: message.message_id }
    this.inputMessages.set(spec.requestId, { ref, text })
    return ref
  }

  /** The request message says how it ended and loses its buttons; a pending Keep question is answered "none". */
  private async editInput(ref: MessageRef, status: InputStatus): Promise<void> {
    const found = [...this.inputMessages.entries()].find(([, entry]) => entry.ref.messageId === ref.messageId)
    if (!found) return
    const [requestId, entry] = found
    this.inputMessages.delete(requestId)
    entry.keep?.answer('none')
    await this.bot?.api.editMessageText(ref.chatId, ref.messageId, `${entry.text}\n\n${inputStatusLine(this.deps.settings().language, status)}`).catch(() => {})
  }

  /** After a failed deletion: the person confirms (Continue) or cancels. The wording never repeats the reply. */
  private async askKeep(_reply: MessageRef, requestId: string): Promise<'keep' | 'cancel' | 'none'> {
    const entry = this.inputMessages.get(requestId)
    if (!this.bot || !entry) return 'none'
    const keyboard = new InlineKeyboard().text(this.text('input.tg.keep'), `ip:${requestId}:keep`).text(this.text('input.tg.cancel'), `ip:${requestId}:drop`)
    const message = await this.bot.api.sendMessage(entry.ref.chatId, this.text('input.tg.deleteFailed'), { reply_markup: keyboard })
    return new Promise((resolve) => {
      entry.keep = { ref: { chatId: entry.ref.chatId, messageId: message.message_id }, answer: resolve }
    })
  }

  /** A tap on a request for input: only the bound chat answers, a stale button does nothing. */
  private async onInputCallback(ctx: Context, data: string): Promise<void> {
    const match = /^ip:([\w-]+):(cancel|keep|drop|c\d+)$/.exec(data)
    if (!match || !this.check(ctx)) return void (await ctx.answerCallbackQuery())
    const [, requestId, action] = match
    const entry = this.inputMessages.get(requestId)
    await ctx.answerCallbackQuery()
    if (!entry) return
    if (action === 'cancel') this.deps.inputs?.cancelFromTelegram(requestId)
    else if (action === 'keep' || action === 'drop') {
      const keep = entry.keep
      entry.keep = undefined
      keep?.answer(action === 'keep' ? 'keep' : 'cancel')
    } else await this.deps.inputs?.answerChoice(requestId, Number(action.slice(1)))
  }

  /** A tap on an initiative's buttons: only the bound chat answers, and the keyboard goes away once it is recorded. */
  private async onInitiativeCallback(ctx: Context, id: string, answer: InitiativeAnswer): Promise<void> {
    if (!this.check(ctx) || !this.deps.initiativeFeedback?.(id, answer)) return void (await ctx.answerCallbackQuery())
    await ctx.answerCallbackQuery({ text: this.text('tg.answered') })
    const sent = this.initiativeMessages.get(id)
    this.initiativeMessages.delete(id)
    // Not editing with a keyboard removes it; a message from before a restart is not in the map, so only its buttons go.
    if (sent) void this.bot?.api.editMessageText(sent.chatId, sent.messageId, `${sent.text}

${this.text('tg.answered')}`).catch(() => {})
    else void ctx.editMessageReplyMarkup().catch(() => {})
  }

  /** A tap on the Casa panel. Every action re-reads the live snapshot, so a tap always sees the house as it is now. */
  private async onHomeCallback(ctx: Context, data: string): Promise<void> {
    const parsed = parseHomeCallback(data)
    const home = this.deps.home
    if (!parsed || !home?.enabled()) return void (await ctx.answerCallbackQuery({ text: this.text('tg.homeExpired') }))
    if (parsed.action === 'close') {
      await ctx.answerCallbackQuery()
      return void (await ctx.deleteMessage().catch(() => undefined))
    }
    const language = this.deps.settings().language
    const snapshot = home.snapshot()
    if (!snapshot) return void (await ctx.answerCallbackQuery({ text: this.text('tg.homeNotReady', { status: home.status() }) }))
    try {
      switch (parsed.action) {
        case 'home':
        case 'scenes':
        case 'cams': {
          const view = parsed.action === 'home' ? homeRoot(snapshot, language, this.homeTokens) : parsed.action === 'scenes' ? scenesView(snapshot, language, this.homeTokens) : camerasView(snapshot, language, this.homeTokens)
          await this.editHome(ctx, view)
          return void (await ctx.answerCallbackQuery())
        }
        case 'room':
        case 'refresh': {
          const target = parsed.token ? this.homeTokens.resolve(parsed.token) : undefined
          if (!target || target.kind !== 'area') return void (await ctx.answerCallbackQuery({ text: this.text('tg.homeExpired') }))
          await this.editHome(ctx, roomView(snapshot, target.id, language, this.homeTokens))
          return void (await ctx.answerCallbackQuery())
        }
        case 'toggle': {
          const thing = this.homeThing(snapshot, parsed.token)
          const control = thing ? toggleControl(thing) : null
          if (!thing || !control) return void (await ctx.answerCallbackQuery({ text: this.text('tg.homeExpired') }))
          await home.control(thing.entityId, control.service, control.data)
          await ctx.answerCallbackQuery({ text: this.text('chan.done') })
          return this.refreshRoom(ctx, home, thing, language)
        }
        case 'scene': {
          const target = parsed.token ? this.homeTokens.resolve(parsed.token) : undefined
          const scene = target?.kind === 'scene' ? snapshot.scenes.find((s) => s.entityId === target.entityId) : undefined
          if (!scene) return void (await ctx.answerCallbackQuery({ text: this.text('tg.homeExpired') }))
          await home.control(scene.entityId, 'scene/turn_on')
          return void (await ctx.answerCallbackQuery({ text: this.text('tg.homeSceneOn', { name: scene.name }).slice(0, 190) }))
        }
        case 'cam': {
          const thing = this.homeThing(snapshot, parsed.token)
          if (!thing || thing.kind !== 'camera') return void (await ctx.answerCallbackQuery({ text: this.text('tg.homeExpired') }))
          await ctx.answerCallbackQuery()
          try {
            const jpeg = await home.cameraPhoto(thing.entityId)
            await ctx.replyWithPhoto(new InputFile(jpeg, 'alma.jpg'), { caption: thing.name.slice(0, 1000) })
          } catch (error) {
            await ctx.reply(this.text('tg.homePhotoFailed', { error: this.describe(error) }))
          }
          return
        }
        case 'ask': {
          const thing = this.homeThing(snapshot, parsed.token)
          if (!thing || !sensitiveActions(thing, language).length) return void (await ctx.answerCallbackQuery({ text: this.text('tg.homeExpired') }))
          await this.editHome(ctx, confirmView(thing, language, this.homeTokens))
          return void (await ctx.answerCallbackQuery())
        }
        case 'do': {
          const thing = this.homeThing(snapshot, parsed.token)
          const actions = thing ? sensitiveActions(thing, language) : []
          const action = parsed.arg ? actions.find((a) => a.id === parsed.arg) : actions[0]
          if (!thing || !action) return void (await ctx.answerCallbackQuery({ text: this.text('tg.homeExpired') }))
          await home.control(thing.entityId, action.service)
          audit({ action: 'home.control', actor: 'remote', target: thing.entityId, outcome: 'ok', detail: { service: action.service } })
          await ctx.answerCallbackQuery({ text: this.text('chan.done') })
          return this.refreshRoom(ctx, home, thing, language)
        }
        default:
          return void (await ctx.answerCallbackQuery({ text: this.text('tg.homeExpired') }))
      }
    } catch (error) {
      await ctx.answerCallbackQuery({ text: this.text('tg.homeFailed', { error: this.describe(error) }).slice(0, 190) }).catch(() => undefined)
    }
  }

  private homeThing(snapshot: HomeSnapshot, token: string | undefined): HomeThing | undefined {
    const target = token ? this.homeTokens.resolve(token) : undefined
    return target?.kind === 'thing' ? snapshot.things.find((t) => t.id === target.id) : undefined
  }

  /** Re-reads the room of a thing after acting on it, giving Home Assistant a moment to report the new state. */
  private async refreshRoom(ctx: Context, home: NonNullable<TelegramDeps['home']>, thing: HomeThing, language: Language): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve, 800))
    const snapshot = home.snapshot()
    const current = snapshot?.things.find((t) => t.id === thing.id)
    if (!snapshot) return
    await this.editHome(ctx, roomView(snapshot, current?.areaId ?? thing.areaId, language, this.homeTokens))
  }

  /** Refreshes the panel in place; falls back to a new message when Telegram won't edit it. */
  private async editHome(ctx: Context, view: MenuView): Promise<void> {
    const keyboard = toInlineKeyboard(view)
    try {
      await ctx.editMessageText(view.text, { reply_markup: keyboard })
    } catch (error) {
      if (/not modified/i.test((error as Error).message)) return
      await ctx.reply(view.text, { reply_markup: keyboard }).catch(() => undefined)
    }
  }

  private describe(error: unknown): string {
    return describeTelegramError(this.deps.settings().language, error)
  }
}
