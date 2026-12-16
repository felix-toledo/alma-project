// WhatsApp channel: Alma linked to the user's own number as a device (like WhatsApp Web, via Baileys). The user talks to
// her in "Mensajes para mí"; she can message contacts only through send_whatsapp, which the user approves every time.
// Not an official API: WhatsApp may ban numbers it sees misbehaving, so nothing here sends unprompted or in bulk.
import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import makeWASocket, { Browsers, DisconnectReason, downloadMediaMessage, fetchLatestBaileysVersion, jidNormalizedUser, useMultiFileAuthState, type WAMessage } from 'baileys'
import { toDataURL } from 'qrcode'
import { bareAnswerTarget } from '../../shared/contacts/request'
import type { SpaceKey } from '../../shared/contacts/space'
import type { ContactsPort } from '../contacts/service'
import { type PacedSocket, sendPaced } from '../contacts/paced-sender'
import type { LiveEvent, Settings, Thread, WhatsAppSettings, WhatsAppStatus } from '../../shared/types'
import { type MessageKey, type ParamsArg, translate } from '../../shared/i18n/messages'
import { parseYesNo } from '../../shared/i18n/vocab'
import { ToolError } from '../tools/types'
import { splitForTelegram } from './telegram'
import type { InputRequestSpec } from '../../shared/input/request'
import { approvalPrompt, inputPromptText } from './texts'

/** Alma's messages in the self chat start with this, so they're easy to tell apart (and never answered). */
const MARK = '🤖 '
const RECENT_LIMIT = 300
/** Messages older than this when they arrive are history being synced, not something to answer. */
const STALE_MS = 2 * 60_000

export interface WhatsAppDeps {
  settings(): Settings
  dataDir: string
  /** Where the linked session lives (one per number: the user's, and each company's). */
  authDir?: string
  /** On/off and the conversation it talks to; defaults to the user's WhatsApp settings. */
  config?(): { enabled: boolean; threadId: string | null }
  patch(patch: Partial<WhatsAppSettings>): void
  conversation(fresh?: boolean): Thread
  ask(threadId: string, text: string): Promise<void>
  lastAnswer(threadId: string): string
  transcribe?(audio: ArrayBuffer, mime: string): Promise<string>
  onEvent(listener: (event: LiveEvent) => void): () => void
  respondApproval(approvalId: string, decision: 'allow' | 'deny'): void
  onStatus(status: WhatsAppStatus): void
  /** Which number this is for the contacts rules (spec 043): `whatsapp:personal` or `whatsapp:company:<id>`. */
  space?: SpaceKey
  /** Spec 043: who wrote decides what happens; without it every message in the self chat is the owner's, as before. */
  contacts?: ContactsPort
  /** Spec 054 AC-5.2: a number in the self chat may answer an open choice. */
  inputs?: { offerWhatsAppText(text: string): Promise<'consumed' | 'ordinary'> }
}

export interface RecentMessage {
  chat: string
  from: string
  text: string
  at: number
}

const silent = {
  level: 'silent',
  child: () => silent,
  trace: () => {},
  debug: () => {},
  info: () => {},
  warn: () => {},
  error: () => {}
}

type Socket = ReturnType<typeof makeWASocket>

function rawTextOf(message: WAMessage): string {
  const m = message.message
  return m?.conversation ?? m?.extendedTextMessage?.text ?? m?.imageMessage?.caption ?? m?.videoMessage?.caption ?? ''
}

function textOf(message: WAMessage): string {
  return rawTextOf(message).trim()
}

/** "+54 9 11 1234-5678" → "5491112345678". */
export function phoneDigits(text: string): string {
  return text.replace(/\D/g, '')
}

export class WhatsAppChannel {
  private socket: Socket | null = null
  private running = false
  private status: WhatsAppStatus = { state: 'off' }
  private sent = new Set<string>()
  private names = new Map<string, string>()
  private recent: RecentMessage[] = []
  private pendingApproval: string | null = null
  private offEvents: (() => void) | null = null
  private retry: ReturnType<typeof setTimeout> | null = null
  /** Ends every paced reply still waiting when the channel stops: a reply is never sent late (spec 043 AC-6.6). */
  private halt = new AbortController()

  constructor(private deps: WhatsAppDeps) {}

  /** What the code says, in the app language of the moment. */
  private text<K extends MessageKey>(key: K, ...params: ParamsArg<K>): string {
    return translate(this.deps.settings().language, key, ...params)
  }

  currentStatus(): WhatsAppStatus {
    return this.status
  }

  private setStatus(status: WhatsAppStatus): void {
    this.status = status
    this.deps.onStatus(status)
  }

  private get authDir(): string {
    return this.deps.authDir ?? join(this.deps.dataDir, 'whatsapp-auth')
  }

  private config(): { enabled: boolean; threadId: string | null } {
    return this.deps.config?.() ?? this.deps.settings().whatsapp
  }

  async sync(): Promise<void> {
    const enabled = this.config().enabled
    if (enabled === this.running) return
    this.running = enabled
    if (enabled) await this.start()
    else this.stop()
  }

  private async start(): Promise<void> {
    this.setStatus({ state: 'connecting' })
    try {
      const { state, saveCreds } = await useMultiFileAuthState(this.authDir)
      const version = await fetchLatestBaileysVersion()
        .then((v) => v.version)
        .catch(() => undefined)
      if (!this.running) return
      const socket = makeWASocket({ auth: state, version, logger: silent, browser: Browsers.windows('Chrome'), syncFullHistory: false, markOnlineOnConnect: false })
      this.socket = socket
      socket.ev.on('creds.update', saveCreds)
      socket.ev.on('connection.update', (update) => void this.onConnection(socket, update))
      socket.ev.on('messages.upsert', ({ messages }) => {
        for (const message of messages) void this.onMessage(socket, message)
      })
      socket.ev.on('contacts.upsert', (contacts) => contacts.forEach((c) => this.learnName(c.id, c.name ?? c.notify)))
      socket.ev.on('contacts.update', (contacts) => contacts.forEach((c) => c.id && this.learnName(c.id, c.name ?? c.notify)))
      socket.ev.on('messaging-history.set', ({ contacts }) => contacts.forEach((c) => this.learnName(c.id, c.name ?? c.notify)))
      this.offEvents ??= this.deps.onEvent((event) => this.onEvent(event))
    } catch (error) {
      this.setStatus({ state: 'error', error: (error as Error).message })
    }
  }

  private stop(): void {
    if (this.retry) clearTimeout(this.retry)
    this.retry = null
    this.offEvents?.()
    this.offEvents = null
    this.halt.abort()
    this.halt = new AbortController()
    this.socket?.end(undefined)
    this.socket = null
    this.setStatus({ state: 'off' })
  }

  /** Unlinks Alma from the phone and shows a fresh QR. */
  async logout(): Promise<void> {
    await this.socket?.logout().catch(() => {})
    this.socket = null
    await rm(this.authDir, { recursive: true, force: true })
    if (this.running) await this.start()
  }

  private async onConnection(socket: Socket, update: { connection?: string; qr?: string; lastDisconnect?: { error?: Error } }): Promise<void> {
    if (socket !== this.socket) return
    if (update.qr) this.setStatus({ state: 'qr', qr: await toDataURL(update.qr, { margin: 1, width: 280 }) })
    if (update.connection === 'open') this.setStatus({ state: 'online', number: socket.user?.id.split(':')[0].split('@')[0] })
    if (update.connection === 'close') {
      this.socket = null
      const code = (update.lastDisconnect?.error as { output?: { statusCode?: number } } | undefined)?.output?.statusCode
      if (code === DisconnectReason.loggedOut) {
        // Unlinked from the phone: forget the session so the next start shows a QR.
        await rm(this.authDir, { recursive: true, force: true })
        this.setStatus({ state: 'error', error: this.text('wa.unlinked') })
      }
      if (this.running) this.retry = setTimeout(() => void this.start(), code === DisconnectReason.restartRequired ? 0 : 3000)
    }
  }

  private learnName(jid: string, name?: string | null): void {
    if (name) this.names.set(jidNormalizedUser(jid), name)
  }

  private isSelfChat(socket: Socket, jid: string): boolean {
    const me = socket.user
    if (!me) return false
    const chat = jidNormalizedUser(jid)
    return chat === jidNormalizedUser(me.id) || (!!me.lid && chat === jidNormalizedUser(me.lid))
  }

  private async onMessage(socket: Socket, message: WAMessage): Promise<void> {
    const jid = message.key.remoteJid
    if (!jid || !message.message || jid === 'status@broadcast') return
    const at = Number(message.messageTimestamp ?? 0) * 1000
    const ageMs = at ? Date.now() - at : 0
    if (at && ageMs > STALE_MS) return
    if (!message.key.fromMe) {
      // Someone else wrote to the user: remember it (since Alma started) so the agent can be asked about it.
      const text = textOf(message)
      if (text) {
        this.learnName(message.key.participant ?? jid, message.pushName)
        this.recent.push({ chat: jid, from: message.pushName || this.names.get(jidNormalizedUser(message.key.participant ?? jid)) || jid.split('@')[0], text, at: at || Date.now() })
        if (this.recent.length > RECENT_LIMIT) this.recent.shift()
      }
      // A private message from anyone else goes to the contacts rules: stored for the owner, never answered (spec 043 AC-4.1).
      if (!jid.endsWith('@g.us') && !this.isSelfChat(socket, jid)) void this.handOver(message, jid, ageMs, text)
      return
    }
    if (!this.isSelfChat(socket, jid) || this.sent.has(message.key.id ?? '')) return
    let text = textOf(message)
    if (text.startsWith(MARK.trim())) return
    // Only the linked account's own self chat is an owner turn, on any number (spec 043 AC-1.1).
    if (this.deps.contacts) {
      const verdict = await this.deps.contacts.inbound(this.space, { inbound: { channel: 'whatsapp', space: this.space, jid, isGroup: false, fromSelfAccount: true, ageMs, markedByAlma: false }, text: '', media: false })
      if (verdict !== 'owner') return
    }
    if (!text && message.message.audioMessage) {
      if (!this.deps.transcribe) return void this.reply(jid, this.text('chan.noVoice'))
      try {
        const audio = (await downloadMediaMessage(message, 'buffer', {})) as Buffer
        text = (await this.deps.transcribe(audio.buffer.slice(audio.byteOffset, audio.byteOffset + audio.byteLength) as ArrayBuffer, message.message.audioMessage.mimetype ?? 'audio/ogg')).trim()
        if (!text) return void this.reply(jid, this.text('chan.noAudio'))
        await this.reply(jid, `🎙️ «${text}»`)
      } catch (error) {
        return void this.reply(jid, this.text('chan.audioFailed', { error: (error as Error).message }))
      }
    }
    if (!text) return
    // Exact text, not trimmed: "1 " is an ordinary message (spec 054 AC-5.2).
    if (this.deps.inputs && (await this.deps.inputs.offerWhatsAppText(rawTextOf(message))) === 'consumed') return
    // A bare yes or no decides a contact's request only when it is the one thing waiting (spec 043 AC-3.9); with more, it says so and decides nothing.
    const bare = parseYesNo(text)
    const requestIds = bare ? (this.deps.contacts?.pendingRequestIds?.() ?? []) : []
    if (bare && requestIds.length > 0) {
      const target = bareAnswerTarget({ approvals: this.pendingApproval ? 1 : 0, requests: requestIds.length })
      if (target.kind === 'many') return void this.reply(jid, this.text('contacts.request.useApp'))
      if (target.kind === 'request') return void (await this.deps.contacts?.answerRequest?.(requestIds[0], bare === 'yes' ? 'allow' : 'refuse'))
    }
    if (this.pendingApproval) {
      const answer = parseYesNo(text)
      if (answer) {
        this.deps.respondApproval(this.pendingApproval, answer === 'yes' ? 'allow' : 'deny')
        this.pendingApproval = null
        return
      }
    }
    if (/^\/nuevo\b/i.test(text)) {
      this.deps.conversation(true)
      return void this.reply(jid, this.text('chan.newDone'))
    }
    const thread = this.deps.conversation()
    let answer: string
    try {
      await this.deps.ask(thread.id, text)
      answer = this.deps.lastAnswer(thread.id) || this.text('chan.done')
    } catch (error) {
      answer = this.text('chan.failed', { error: (error as Error).message })
    }
    await this.reply(jid, answer)
  }

  private get space(): SpaceKey {
    return this.deps.space ?? 'whatsapp:personal'
  }

  private async handOver(message: WAMessage, jid: string, ageMs: number, text: string): Promise<void> {
    const m = message.message
    const media = !text && !!(m?.imageMessage || m?.audioMessage || m?.videoMessage || m?.documentMessage || m?.stickerMessage)
    if (!text && !media) return
    try {
      await this.deps.contacts?.inbound(this.space, {
        inbound: { channel: 'whatsapp', space: this.space, jid, ...(message.key.participant ? { participant: message.key.participant } : {}), isGroup: false, fromSelfAccount: false, ageMs, markedByAlma: text.startsWith(MARK.trim()) },
        text,
        media,
        send: (reply) => this.sendPacedTo(jid, reply, message.key.id ? { remoteJid: jid, id: message.key.id, ...(message.key.participant ? { participant: message.key.participant } : {}) } : undefined)
      })
    } catch (error) {
      console.error('[whatsapp] contacts:', (error as Error).name)
    }
  }

  /** Read, wait, composing, send (spec 043 AC-6.1); dropped when the channel stops or reconnects on the way. */
  private async sendPacedTo(jid: string, text: string, readKey?: { remoteJid: string; id: string; participant?: string }): Promise<'sent' | 'dropped'> {
    const sleep = (ms: number, signal: AbortSignal): Promise<boolean> =>
      new Promise((resolve) => {
        const timer = setTimeout(() => resolve(!signal.aborted), ms)
        signal.addEventListener('abort', () => (clearTimeout(timer), resolve(false)), { once: true })
      })
    const outcome = await sendPaced({ socket: () => this.socket as unknown as PacedSocket | null, sleep, random: Math.random }, { jid, text, readKey, signal: this.halt.signal })
    if (outcome.result !== 'sent') return 'dropped'
    if (outcome.id) this.sent.add(outcome.id)
    return 'sent'
  }

  /** The owner pressed send on a drafted answer (spec 043 AC-3.6): the same pacing, no inbound message to mark read. */
  sendToContact(handle: string, text: string): Promise<'sent' | 'dropped'> {
    return this.sendPacedTo(`${handle}@s.whatsapp.net`, text)
  }

  private async reply(jid: string, text: string): Promise<void> {
    if (!this.socket) return
    for (const piece of splitForTelegram(text, 4000)) {
      const sent = await this.socket.sendMessage(jid, { text: MARK + piece })
      if (sent?.key.id) this.sent.add(sent.key.id)
    }
  }

  /** The numbered options of a choice, in the self chat (spec 054 AC-5.2). */
  async sendInputPrompt(spec: InputRequestSpec): Promise<void> {
    const socket = this.socket
    if (!socket?.user) return
    const language = this.deps.settings().language
    const options = (spec.options ?? []).map((option, i) => `${i + 1}. ${option}`).join('\n')
    await this.reply(jidNormalizedUser(socket.user.id), `${inputPromptText(language, spec)}\n${options}\n${this.text('input.wa.choiceHow')}`)
  }

  /** Approvals for the WhatsApp conversation are asked in the self chat ("sí" / "no"); they also show in the app. */
  private onEvent(event: LiveEvent): void {
    const socket = this.socket
    if (!socket?.user) return
    if (event.type === 'approval.request' && event.approval.threadId === this.config().threadId) {
      this.pendingApproval = event.approval.approvalId
      void this.reply(jidNormalizedUser(socket.user.id), approvalPrompt(this.deps.settings().language, event.approval, { askYesNo: true }))
    }
    if (event.type === 'approval.resolved' && event.approvalId === this.pendingApproval) this.pendingApproval = null
  }

  // ---------------------------------------------------------------------------
  // For the agent's tools

  /** The owner's own self chat on this number, with the robot mark and no pacing: not a message to anyone else (spec 043 AC-9.8). False when offline. */
  async notifyOwner(text: string): Promise<boolean> {
    const socket = this.socket
    if (!socket?.user || this.status.state !== 'online') return false
    await this.reply(jidNormalizedUser(socket.user.id), text)
    return true
  }

  /** `to`: a phone number with country code, or a contact name WhatsApp told us about. */
  async resolve(to: string): Promise<{ jid: string; label: string }> {
    const socket = this.requireSocket()
    const digits = phoneDigits(to)
    if (digits.length >= 8 && !/[a-záéíóúñ]/i.test(to)) {
      const [found] = (await socket.onWhatsApp(digits)) ?? []
      if (!found?.exists) throw new ToolError('tool.wa.noNumber', { number: digits })
      return { jid: found.jid, label: this.names.get(jidNormalizedUser(found.jid)) ?? `+${digits}` }
    }
    const wanted = to.trim().toLowerCase()
    const matches = [...this.names].filter(([, name]) => name.toLowerCase().includes(wanted))
    if (matches.length === 1) return { jid: matches[0][0], label: matches[0][1] }
    if (matches.length > 1) throw new ToolError('tool.wa.several', { to, names: matches.slice(0, 8).map(([, n]) => n).join(', ') })
    throw new ToolError('tool.wa.unknown', { to })
  }

  async send(jid: string, text: string): Promise<void> {
    const sent = await this.requireSocket().sendMessage(jid, { text })
    if (sent?.key.id) this.sent.add(sent.key.id)
  }

  recentMessages(from?: string, limit = 30): RecentMessage[] {
    const wanted = from?.trim().toLowerCase() ?? ''
    const digits = phoneDigits(wanted)
    const list = wanted ? this.recent.filter((m) => m.from.toLowerCase().includes(wanted) || (digits.length >= 6 && m.chat.includes(digits))) : this.recent
    return list.slice(-limit)
  }

  private requireSocket(): Socket {
    if (!this.socket || this.status.state !== 'online') throw new ToolError('tool.wa.notConnected')
    return this.socket
  }
}
