// The contacts service (spec 043 §3.11): every private inbound message from a channel goes through `inbound` before any agent runs.
// A channel never decides a tier itself. Part A: owner turns continue as today; everything else is stored in the external inbox
// (memory only) or dropped, and nothing is ever sent back to a stranger.
import type { AuditEvent } from '../../shared/audit'
import { composeReply, composeTelegramReply } from '../../shared/contacts/reply'
import { type OwnerRequest, nextRequestState, REQUEST_KEEP_MS, requestExpired, REQUEST_LIFE_MS } from '../../shared/contacts/request'
import type { SpaceSettings } from '../../shared/contacts/settings'
import { type MessageKey, type ParamsArg, translate } from '../../shared/i18n/messages'
import { dayKey } from '../../shared/presence'
import { senderKey } from '../../shared/contacts/audit'
import { makeCode, redeemCode } from '../../shared/contacts/invite'
import { admitSender, cutIncoming, SENDER_RATE } from '../../shared/contacts/limits'
import { inQuietWindow, type ReplyVerdict, replyDecision } from '../../shared/contacts/pacing'
import type { ContactsSnapshot } from '../../shared/contacts/source'
import { channelOf, type Contact, emptySpace, type SpaceContacts, type SpaceKey } from '../../shared/contacts/space'
import { classifySender, handleOf, type Inbound } from '../../shared/contacts/tier'
import type { InboxView, OwnerRequestView } from '../../shared/contacts/view'
import type { LiveEvent, Settings } from '../../shared/types'
import type { ContactsStore } from './store'

/** What a channel hands over for a private message. `text` is empty for media. */
export interface ExternalMessage {
  inbound: Inbound
  text: string
  media: boolean
  /** How an automatic reply goes back to this chat (the paced sender on WhatsApp, plain on Telegram). Absent: nothing is answered. */
  send?: (text: string) => Promise<'sent' | 'dropped'>
}

/** What the channels hold: they cannot reach anything else of the service. */
export interface ContactsPort {
  inbound(space: SpaceKey, message: ExternalMessage): Promise<'owner' | 'handled'>
  /** A `/start <code>` with the owner's one-time code (AC-1.4). True when it was valid and is now spent. */
  redeemBind(code: string): boolean
  /** A `/start <code>` with an invite code (AC-2.5): stores the sender as a contact of the Telegram list. True when it was valid. */
  redeemInvite?(space: SpaceKey, code: string, from: { id: number }): boolean
  /** The requests waiting for the owner, for a bare yes or no in the WhatsApp self chat (AC-3.9). */
  pendingRequestIds?(): string[]
  answerRequest?(id: string, answer: 'allow' | 'refuse'): Promise<boolean>
}

/** What a number's list holds besides the people: the pieces a contact's turn needs. */
export type SpaceView = SpaceContacts & Partial<Pick<SpaceSettings, 'dailyCapUsd' | 'quietWindow' | 'faqFolder' | 'model'>>

export interface ContactTurnResult {
  text: string
  left: string[]
  asked: string[]
  costUsd: number
}

export interface ContactsDeps {
  settings(): Settings
  store: ContactsStore
  now(): number
  random(): number
  id(): string
  audit(event: AuditEvent): void
  log(line: string): void
  broadcast(event: LiveEvent): void
  /** The list of one number; part B reads it from the settings. */
  space?(space: SpaceKey): SpaceView
  /** Part B: one turn of the contact agent for a listed contact; the thread, toolset and model live in the shell. */
  contactTurn?(args: { space: SpaceKey; contact: Contact; text: string }): Promise<ContactTurnResult>
  /** The owner's display name for the disclosure line. */
  ownerName?(): string
  /** An invite was redeemed: the contact joins the list of `space` (written through the settings, validated there). */
  addContact?(space: SpaceKey, contact: Contact): boolean
  /** The ids of the companies that exist: the data of a deleted company's number goes (AC-8.6). */
  companyIds?(): string[]
  /** Removes a contact's conversation (its company was deleted). */
  deleteThread?(id: string): void
  /** The number is blocked in the settings of `space`. */
  blockHandle?(space: SpaceKey, handle: string): boolean
  /** A request waits for the owner (the contacts source and the desktop card). */
  onRequest?(request: OwnerRequest): void
  /** The owner allowed a request: runs the owner's agent over it and returns the drafted answer (never sent by itself). */
  runOwnerRequest?(request: OwnerRequest): Promise<string>
  /** The owner pressed send on a draft. */
  sendToContact?(space: SpaceKey, handle: string, text: string): Promise<'sent' | 'dropped'>
  /** The contacts source (spec 043 group 9): told when something waits or a sender floods. */
  onInbox?(space: SpaceKey, unread: number): void
  onFlood?(space: SpaceKey, sender: { key: string; label: string; count: number }): void
}

const HOUR_MS = 3_600_000

export class ContactsService implements ContactsPort {
  /** Arrival times of each sender, for the 10-a-minute measure; memory only. */
  private readonly rates = new Map<string, number[]>()
  /** Replies being paced, by space: the keys of the contacts they go to. */
  private readonly sending = new Map<SpaceKey, Set<string>>()
  /** One turn at a time per contact: a second message waits for the first to end (shared thread, shared spend). */
  private readonly chains = new Map<string, Promise<unknown>>()

  constructor(private readonly deps: ContactsDeps) {}

  private spaceOf(space: SpaceKey): SpaceView {
    return this.deps.space?.(space) ?? emptySpace()
  }

  private text<K extends MessageKey>(key: K, ...params: ParamsArg<K>): string {
    return translate(this.deps.settings().language, key, ...params)
  }

  private owner(): string {
    return this.deps.ownerName?.() || this.text('contacts.ownerFallback')
  }

  async inbound(space: SpaceKey, message: ExternalMessage): Promise<'owner' | 'handled'> {
    const { telegram } = this.deps.settings()
    const tier = classifySender(message.inbound, { settings: this.spaceOf(space), ownerChatId: telegram.chatId, ownerUserId: telegram.ownerUserId })
    if (tier === 'owner') return 'owner'
    if (tier === 'ignored' || tier === 'group') return 'handled'
    const handle = handleOf(message.inbound)
    const sender = senderKey(this.deps.store.state.salt, space, handle)
    const now = this.deps.now()
    const rateKey = `${space}|${sender}`
    const admitted = admitSender(this.rates.get(rateKey) ?? [], now)
    this.rates.set(rateKey, admitted.history)
    const channel = channelOf(space)
    if (!admitted.admit) {
      // Once per burst (C8): the first refused message is audited and reported, the rest are silent.
      if (admitted.flood) {
        this.deps.audit({ action: 'contact.throttled', actor: 'remote', target: space, outcome: 'denied', detail: { channel, tier, sender } })
        this.deps.onFlood?.(space, { key: sender, label: handle, count: admitted.history.length })
      }
      return 'handled'
    }
    if (tier === 'blocked') {
      this.deps.audit({ action: 'contact.blocked', actor: 'remote', target: `${space}:${sender}`, outcome: 'denied', detail: { channel, tier, sender }, throttle: true })
      return 'handled'
    }
    if (tier === 'contact' && this.deps.contactTurn && message.send) {
      const previous = this.chains.get(rateKey) ?? Promise.resolve()
      const run = previous.then(() => this.contactPath(space, message, handle, sender, now))
      const tail = run.catch(() => {})
      this.chains.set(rateKey, tail)
      void tail.then(() => this.chains.get(rateKey) === tail && this.chains.delete(rateKey))
      return run
    }
    // Without a contact agent (or a way back) a listed contact is read like any stranger: stored, not answered.
    this.deps.store.addInbox({
      id: this.deps.id(),
      space,
      label: handle,
      kind: message.media ? 'media' : 'unknown',
      at: now,
      ...(message.media ? {} : { text: cutIncoming(message.text) })
    })
    this.deps.audit({ action: 'contact.unknown', actor: 'remote', target: space, outcome: 'ok', detail: { channel, tier, sender, requested: 0, ran: 0 } })
    this.changed(space)
    return 'handled'
  }

  /** The thread of a contact's conversation: the stored one while it exists, else a new one (the shell makes it). */
  contactThread(space: SpaceKey, handle: string, exists: (id: string) => boolean, make: () => string): string {
    const key = `${space}|${senderKey(this.deps.store.state.salt, space, handle)}`
    const known = this.deps.store.state.threads[key]
    if (known && exists(known)) return known
    const id = make()
    this.deps.store.update((s) => ({ ...s, threads: { ...s.threads, [key]: id } }))
    return id
  }

  private firstReply(space: SpaceKey, handle: string): boolean {
    return this.deps.store.state.lastReply[`${space}|${senderKey(this.deps.store.state.salt, space, handle)}`] === undefined
  }

  private spentToday(space: SpaceKey): number {
    const entry = this.deps.store.state.spend[space]
    return entry && entry.day === dayKey(new Date(this.deps.now())) ? entry.usd : 0
  }

  private addSpend(space: SpaceKey, usd: number): void {
    if (!(usd > 0)) return
    const day = dayKey(new Date(this.deps.now()))
    this.deps.store.update((s) => ({ ...s, spend: { ...s.spend, [space]: { day, usd: (s.spend[space]?.day === day ? s.spend[space].usd : 0) + usd } } }))
  }

  /** A listed contact writes: its own agent, its own thread, a paced answer (spec 043 AC-3.1, AC-3.7, AC-4.6, AC-6.7). */
  private async contactPath(space: SpaceKey, message: ExternalMessage, handle: string, sender: string, now: number): Promise<'handled'> {
    const cfg = this.spaceOf(space)
    const contact = cfg.contacts.find((c) => c.handle === handle) as Contact
    const channel = channelOf(space)
    const audit = (detail: Record<string, string | number | boolean | null>, outcome: 'ok' | 'error' = 'ok'): void =>
      this.deps.audit({ action: 'contact.turn', actor: 'remote', target: space, outcome, detail: { channel, tier: 'contact', sender, ...detail } })
    const inboxEntry = (kind: 'contact' | 'failure' | 'quiet' | 'cap' | 'media', text?: string): void => {
      this.deps.store.addInbox({ id: this.deps.id(), space, label: handle, kind, at: now, ...(text ? { text: cutIncoming(text) } : {}) })
      this.changed(space)
    }
    const send = async (raw: string): Promise<boolean> => {
      const first = this.firstReply(space, handle)
      const out = channel === 'whatsapp' ? composeReply(raw, first, this.text('chan.contact.disclosure', { owner: this.owner() })) : composeTelegramReply(raw, first)
      if (!out || !message.send) return false
      const inboundAt = now - (message.inbound.channel === 'whatsapp' ? message.inbound.ageMs : 0)
      return (await this.reply(space, { handle, inboundAt }, () => message.send!(out))).sent
    }
    if (message.media) {
      inboxEntry('media')
      audit({ ran: 0 })
      await send(this.text('chan.contact.textOnly'))
      return 'handled'
    }
    if (inQuietWindow(cfg.quietWindow ?? null, new Date(now))) {
      inboxEntry('quiet', message.text)
      audit({ ran: 0, quiet: true })
      return 'handled'
    }
    const untold = this.untold(space, handle)
    const told = untold.length > 0 ? `${this.text('chan.contact.refused')}\n` : ''
    if (this.spentToday(space) >= (cfg.dailyCapUsd ?? 0.5)) {
      inboxEntry('cap')
      audit({ ran: 0, capped: true })
      await send(this.text('chan.contact.unavailable'))
      return 'handled'
    }
    let out: ContactTurnResult
    try {
      out = await this.deps.contactTurn!({ space, contact, text: cutIncoming(message.text) })
    } catch (error) {
      this.addSpend(space, (error as { costUsd?: number }).costUsd ?? 0)
      // The reason stays in the log (a name, never the text): the contact hears one fixed sentence (AC-3.7).
      this.deps.log(`[contacts] a contact turn failed: ${(error as Error).name}`)
      inboxEntry('failure')
      audit({ ran: 0 }, 'error')
      await send(this.text('chan.contact.unavailable'))
      return 'handled'
    }
    this.addSpend(space, out.costUsd)
    for (const left of out.left) inboxEntry('contact', left)
    for (const summary of out.asked) this.createRequest(space, contact, summary, message.text)
    audit({ ran: 1, left: out.left.length, asked: out.asked.length })
    const asked = out.asked.length > 0 ? `\n${this.text('chan.contact.askedOwner', { owner: this.owner() })}` : ''
    // A notice that was not delivered stays to be told on the next message.
    if (await send(`${told}${out.text}${asked}`)) this.markTold(untold)
    return 'handled'
  }

  // ----- owner requests (AC-3.4 to AC-3.6, AC-3.9) -----

  private requestsState(): OwnerRequest[] {
    return this.deps.store.state.requests as OwnerRequest[]
  }

  private setRequests(change: (list: OwnerRequest[]) => OwnerRequest[]): void {
    this.deps.store.update((s) => ({ ...s, requests: change(s.requests as OwnerRequest[]) }))
    this.deps.broadcast({ type: 'contacts.requests', items: this.requests() })
  }

  private createRequest(space: SpaceKey, contact: Contact, summary: string, words: string): void {
    const request: OwnerRequest = { id: this.deps.id(), space, handle: contact.handle, name: contact.name, summary, words: cutIncoming(words), state: 'pending', createdAt: this.deps.now() }
    this.setRequests((list) => [...list, request])
    this.deps.audit({ action: 'contact.request', actor: 'remote', target: space, outcome: 'ok', detail: { channel: channelOf(space), sender: senderKey(this.deps.store.state.salt, space, contact.handle) } })
    this.deps.onRequest?.(request)
  }

  /** Requests of this contact that ended without it and that it has not been told about. */
  private untold(space: SpaceKey, handle: string): OwnerRequest[] {
    return this.requestsState().filter((r) => r.space === space && r.handle === handle && (r.state === 'refused' || r.state === 'expired') && !r.told)
  }

  private markTold(done: OwnerRequest[]): void {
    if (done.length === 0) return
    const ids = new Set(done.map((r) => r.id))
    this.setRequests((list) => list.map((r) => (ids.has(r.id) ? { ...r, told: true } : r)))
  }

  requests(): OwnerRequestView[] {
    return this.requestsState().map((r) => ({ id: r.id, space: r.space, who: r.name, summary: r.summary, state: r.state, ...(r.reply ? { reply: r.reply } : {}), expiresAt: r.createdAt + REQUEST_LIFE_MS }))
  }

  pendingRequestIds(): string[] {
    return this.requestsState().filter((r) => r.state === 'pending').map((r) => r.id)
  }

  /** Counted by the heartbeat snapshot and by the sidebar. */
  pendingRequests(space?: SpaceKey): number {
    return this.requestsState().filter((r) => r.state === 'pending' && (!space || r.space === space)).length
  }

  /** The first answer from any surface wins; a request already answered stays as it is. */
  async answerRequest(id: string, answer: 'allow' | 'refuse' | 'send' | 'discard'): Promise<boolean> {
    const request = this.requestsState().find((r) => r.id === id)
    if (!request) return false
    const next = nextRequestState(request.state, answer)
    if (!next || (request.state === 'pending' && requestExpired(request.createdAt, this.deps.now()))) return false
    const update = (patch: Partial<OwnerRequest>): void => this.setRequests((list) => list.map((r) => (r.id === id ? { ...r, ...patch } : r)))
    if (answer === 'send') {
      const draft = request.reply ?? ''
      const text = request.space === 'telegram' ? composeTelegramReply(draft, false) : composeReply(draft, false, '')
      // The request is `sent` only when it really went out; a dropped or failed send leaves the draft to try again.
      const result = text && this.deps.sendToContact ? await this.deps.sendToContact(request.space, request.handle, text).catch(() => 'dropped' as const) : 'dropped'
      if (result !== 'sent') return false
      update({ state: next })
      return true
    }
    update({ state: next })
    if (answer === 'allow') {
      void this.runAllowed({ ...request, state: next }, update)
    }
    return true
  }

  private async runAllowed(request: OwnerRequest, update: (patch: Partial<OwnerRequest>) => void): Promise<void> {
    try {
      if (!this.deps.runOwnerRequest) throw new Error()
      update({ state: 'reply-ready', reply: await this.deps.runOwnerRequest(request) })
    } catch {
      update({ state: 'failed' })
    }
  }

  /** Deleting a company deletes its contacts' conversations, requests and counters; turning its WhatsApp off keeps them (AC-8.6). */
  prune(companyIds: readonly string[]): void {
    const gone = (space: string): boolean => space.startsWith('whatsapp:company:') && !companyIds.includes(space.slice('whatsapp:company:'.length))
    const { state } = this.deps.store
    const threads = Object.entries(state.threads).filter(([key]) => gone(key.split('|')[0]))
    const dirty = threads.length > 0 || Object.keys(state.spend).some(gone) || Object.keys(state.replies).some(gone) || Object.keys(state.lastReply).some((k) => gone(k.split('|')[0])) || state.requests.some((r) => gone(r.space))
    if (!dirty) return
    for (const [, id] of threads) this.deps.deleteThread?.(id)
    const keep = <T>(record: Record<string, T>, spaceOf: (key: string) => string): Record<string, T> => Object.fromEntries(Object.entries(record).filter(([key]) => !gone(spaceOf(key))))
    this.deps.store.update((s) => ({
      ...s,
      threads: keep(s.threads, (k) => k.split('|')[0]),
      spend: keep(s.spend, (k) => k),
      replies: keep(s.replies, (k) => k),
      lastReply: keep(s.lastReply, (k) => k.split('|')[0]),
      requests: s.requests.filter((r) => !gone(r.space))
    }))
    this.deps.store.inbox().filter((e) => gone(e.space)).forEach((e) => this.deps.store.removeInbox(e.id))
    this.deps.broadcast({ type: 'contacts.requests', items: this.requests() })
    this.deps.broadcast({ type: 'contacts.inbox', view: this.inbox() })
  }

  /** Every 30 s: pending requests expire after 24 hours, ended ones go after 7 days (plan §4). */
  tick(): void {
    const ids = this.deps.companyIds?.()
    if (ids) this.prune(ids)
    const now = this.deps.now()
    for (const [key, history] of this.rates) if (history.every((t) => now - t >= HOUR_MS)) this.rates.delete(key)
    const aged = (r: OwnerRequest): boolean => now - r.createdAt >= REQUEST_KEEP_MS + REQUEST_LIFE_MS
    const stale = this.requestsState().some((r) => (r.state === 'pending' && requestExpired(r.createdAt, now)) || aged(r))
    if (!stale) return
    this.setRequests((list) =>
      list
        .map((r) => (r.state === 'pending' && requestExpired(r.createdAt, now) ? { ...r, state: 'expired' as const } : r))
        .filter((r) => !aged(r))
    )
  }

  /** An invite code from `/start <code>` (AC-2.5): the sender joins the list by its numeric id. A wrong code binds nothing. */
  redeemInvite(space: SpaceKey, code: string, from: { id: number }): boolean {
    const result = redeemCode(this.deps.store.state.codes, code.trim(), 'invite', this.deps.now())
    if (!result.ok) return false
    this.deps.store.update((s) => ({ ...s, codes: result.records }))
    const contact: Contact = { id: this.deps.id(), name: result.record.name || String(from.id), handle: String(from.id) }
    const added = this.deps.addContact?.(space, contact) ?? false
    this.deps.audit({ action: 'contact.invite', actor: 'remote', target: space, outcome: added ? 'ok' : 'denied', detail: { channel: channelOf(space), sender: senderKey(this.deps.store.state.salt, space, contact.handle) } })
    return added
  }

  /** A fresh invite for a Telegram contact (AC-2.5), shown once. */
  makeInvite(name: string): { code: string; expiresAt: number } {
    const now = this.deps.now()
    const { code, record } = makeCode(this.deps.random, now, 'invite', name)
    this.deps.store.update((s) => ({ ...s, codes: [...s.codes.filter((c) => !c.spent && c.expiresAt > now), record] }))
    return { code, expiresAt: record.expiresAt }
  }

  private changed(space: SpaceKey): void {
    this.deps.broadcast({ type: 'contacts.inbox', view: this.inbox() })
    this.deps.onInbox?.(space, this.deps.store.inbox().filter((e) => e.space === space).length)
  }

  inbox(): InboxView {
    return { entries: this.deps.store.inbox() }
  }

  clearInbox(): void {
    this.deps.store.clearInbox()
    this.deps.broadcast({ type: 'contacts.inbox', view: this.inbox() })
  }

  /** A fresh one-time code for re-binding Telegram (AC-1.4); only its hash is kept, and the code is shown once. */
  makeBindCode(): { code: string; expiresAt: number } {
    const now = this.deps.now()
    const { code, record } = makeCode(this.deps.random, now, 'bind')
    this.deps.store.update((s) => ({ ...s, codes: [...s.codes.filter((c) => !c.spent && c.expiresAt > now), record] }))
    return { code, expiresAt: record.expiresAt }
  }

  redeemBind(code: string): boolean {
    const result = redeemCode(this.deps.store.state.codes, code.trim(), 'bind', this.deps.now())
    if (!result.ok) return false
    this.deps.store.update((s) => ({ ...s, codes: result.records }))
    return true
  }

  /**
   * The gate every automatic reply to a non-owner goes through (AC-6.2 to AC-6.4): fresh inbound, 30 s per contact, 20 an hour per number.
   * `send` is the paced sender; nothing is sent when the verdict says no, and an hourly cap leaves a note in the inbox.
   */
  async reply(
    space: SpaceKey,
    to: { handle: string; inboundAt: number },
    send: (opts: { first: boolean }) => Promise<'sent' | 'dropped'>
  ): Promise<{ sent: true } | { sent: false; reason: Exclude<ReplyVerdict, { send: true }>['reason'] | 'dropped' }> {
    const now = this.deps.now()
    const key = `${space}|${senderKey(this.deps.store.state.salt, space, to.handle)}`
    const { replies, lastReply } = this.deps.store.state
    const recent = (replies[space] ?? []).filter((t) => now - t < HOUR_MS)
    // A reply being paced counts already: two messages or a burst of contacts cannot all pass the check before the first send ends.
    const inFlight = this.sending.get(space) ?? new Set<string>()
    const verdict = replyDecision({ now, inboundAt: to.inboundAt, lastReplyToContactAt: inFlight.has(key) ? now : lastReply[key], repliesLastHour: recent.length + inFlight.size, quiet: this.spaceOf(space).quietWindow ?? null, clock: new Date(now) })
    if (!verdict.send) {
      if (verdict.reason === 'hourly-cap') this.deps.store.addInbox({ id: this.deps.id(), space, label: '', kind: 'cap', at: now })
      return { sent: false, reason: verdict.reason }
    }
    inFlight.add(key)
    this.sending.set(space, inFlight)
    let result: 'sent' | 'dropped'
    try {
      result = await send({ first: lastReply[key] === undefined })
    } catch {
      result = 'dropped'
    } finally {
      inFlight.delete(key)
    }
    if (result !== 'sent') return { sent: false, reason: 'dropped' }
    this.deps.store.update((s) => ({ ...s, replies: { ...s.replies, [space]: [...recent, now] }, lastReply: { ...s.lastReply, [key]: now } }))
    return { sent: true }
  }

  /** Counts only, for the heartbeat (AC-9.5): messages waiting and senders over the rate, by audit key. */
  snapshot(pushedToday: readonly string[] = []): ContactsSnapshot {
    const now = this.deps.now()
    const spaces = new Map<SpaceKey, ContactsSnapshot['spaces'][number]>()
    const of = (space: SpaceKey) => {
      let entry = spaces.get(space)
      if (!entry) spaces.set(space, (entry = { space, label: space, waiting: 0, requestsPending: 0, flooding: [], pushedToday: [...pushedToday] }))
      return entry
    }
    for (const entry of this.deps.store.inbox()) of(entry.space).waiting++
    for (const request of this.requestsState()) if (request.state === 'pending') of(request.space).requestsPending++
    for (const [key, history] of this.rates) {
      const lastHour = history.filter((t) => now - t < HOUR_MS).length
      const [space, sender] = key.split('|') as [SpaceKey, string]
      if (lastHour >= SENDER_RATE.perMinute) of(space).flooding.push({ senderKey: sender, lastHour })
    }
    return { spaces: [...spaces.values()] }
  }

  /** «Borrar mi historial». */
  clear(): void {
    this.rates.clear()
    this.deps.store.clear()
    this.deps.broadcast({ type: 'contacts.inbox', view: this.inbox() })
    this.deps.broadcast({ type: 'contacts.requests', items: [] })
  }

  /** From the inbox (AC-4.3): the number joins the list of that space, or is blocked there; its entries leave the inbox. */
  fromInbox(id: string, action: 'promote' | 'block'): boolean {
    const entry = this.deps.store.inbox().find((e) => e.id === id)
    if (!entry?.label) return false
    const done = action === 'promote' ? this.deps.addContact?.(entry.space, { id: this.deps.id(), name: entry.label, handle: entry.label }) : this.deps.blockHandle?.(entry.space, entry.label)
    if (!done) return false
    for (const other of this.deps.store.inbox()) if (other.space === entry.space && other.label === entry.label) this.deps.store.removeInbox(other.id)
    this.deps.broadcast({ type: 'contacts.inbox', view: this.inbox() })
    return true
  }
}

