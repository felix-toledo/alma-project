# 043 — Plan

Spec 043 is `ready` (all 18 questions answered by the owner on 2026-12-02; no unchecked Open Questions). This plan changes no business rule of §1 to §8. Where the owner's words left a consequence to draw, spec §6 "Consequences applied" (C1 to C11) names the decision it follows from, and §10 below lists each reading for a veto. Task ids are in `tasks.md`.

## 0. Coordination and order

- **Builds on 035 (built, off by default):** `InitiativeService.offer`, `decideDelivery`, the allowance pool, the sent log, `frameAutomatic`, the channel strategies (desktop, Telegram, phone) and the heartbeat snapshot are reused, not copied. 043 adds one source, one channel strategy and small hooks; it changes no rule of 035. Before T1, confirm the exact names in `src/shared/initiative/*` and `src/coordinator/initiative/*` (T0).
- **Builds on 007 (companies):** `companyWhatsApp(company)` in `src/coordinator/index.ts` builds one `WhatsAppChannel` per company number with its own session folder; the contacts code is attached to every `WhatsAppChannel` instance by a `space` key, so personal and company numbers run the same code with different data.
- **Order (the owner's plan: if it does not fit whole, the first half first).** Part A is shippable alone and leaves a safer product with no contact feature in sight; part B adds trusted contacts.
  - **Part A (T0 to T36):** S1 pure core; S2 owner identity (Telegram `from.id`, re-binding code, every WhatsApp number); S3 unknown senders, inbox, audit, per-sender counting; S4 the paced sender and caps (built and tested; first used by part B's replies); S5 external text as data (`whatsapp_recent`, the spotlighting helper used everywhere); S6 the contacts source (inbox and flood) and the WhatsApp self-chat strategy of the engine; S7 part A docs.
  - **Part B (T37 to T92, with T-DOC-1 to T-DOC-7):** S8 contact settings per number, invites, block list, UI lists; S9 the contact agent (allow-list, FAQ, caps, model, disclosure); S10 the adversarial injection suite; S11 owner requests (store, card, Telegram, WhatsApp, run-on-allow, send); S12 company numbers; S13 quiet window, per-contact limits, summariser, media; S14 the request kind of the contacts source; S15 docs and close-out, including the Q17 exception.
  - Order of value if time is short (the owner's `PLAN-pendientes.md` says part B goes last): S1, S2, S3, S5, S4, S6, then S8, S9, S10, S11, S12, S13, S14.
- **Cross-spec:** 046 Q5 and 050 Q18 already say the contact agent never gets media-control or calendar tools; the allow-list of §3.4 enforces it by construction. 042 (onboarding) does not change.

## 1. Approach

Every decision is a pure function in `src/shared/contacts/` (who is this sender, may this tool run, spotlight this text, when may a reply go out and after what delay, is this sender too fast, what does a candidate say, what does an owner request do next). The coordinator is a thin shell:

- **`ContactsService`** (`src/coordinator/contacts/`): one instance, many **spaces** (`whatsapp:personal`, `whatsapp:company:<id>`, `telegram`). Each channel hands every inbound private message to `ContactsService.inbound(space, message)` before any agent runs; the service classifies the sender (`classifySender`), and either lets the channel proceed as an owner turn, runs a contact turn, stores an unknown message, or drops it. A channel never decides a tier itself.
- **Contact agent**: not a settings profile. A code constant (`CONTACT_AGENT`) with the three tools of §3.4, a system prompt written in English by code, the number's FAQ folder and display name, and nothing else. It runs through the existing agent loop with a tool registry that contains only those three tools and an `authorize` function that is the allow-list (the approval policy is not involved: BR-4). T0 reads `agent.ts` to confirm where that registry and `authorize` are injected; if the loop cannot take them, T0 stops and reports (no workaround).
- **Spotlighting** is one pure function used by every path that puts third-party text in a model input (contact turn, `whatsapp_recent`, owner request run, summariser, inbox views for the heartbeat counts do not contain text).
- **The contacts source** produces candidates from fixed keys and counts and hands them to `InitiativeService.offer`; delivery, quiet hours, allowance and de-duplication are 035's. Request and inbox pushes are only produced by the engine when it and the source are on (C1); otherwise a small direct notifier applies Q7 (at once) and Q8 (one batched desktop notice an hour).
- **Paced sender**: a wrapper around the WhatsApp channel's `sock.sendMessage` for automatic replies to non-owners: read, random wait, composing, send, with pure planning and injected clock, random source and socket.

**Rejected alternatives:** a contact tier decided inside each channel file (two copies of policy, untestable together); the contact agent as a normal editable profile with a tool list (a profile list limits only built-in tools, App tools are added to every agent, so "no other tool" would rest on a prompt: BR-4 needs a registry that physically has three tools); making the owner request a `publish` tool call of the owner's agent (it would put contact text in front of the owner's agent before the owner said yes); storing unknown senders' text on disk (third-party personal data with no need; 011 BR-4 keeps it in memory); a third-party anti-ban package (BR-6).

**ADR:** none new. Everything is settings, one JSON state file and typed messages: reversible. Baileys stays (011); no new dependency.

**Dependencies:** none new.

## 2. Layers touched

| Layer | Files (new / changed) | Why it lives there |
|---|---|---|
| shared | new `src/shared/contacts/{space,settings,tier,allowlist,spotlight,limits,pacing,invite,request,source,view,audit}.ts`; changed `types.ts` (`Settings.contacts`, `TelegramSettings.ownerUserId`, `CoordinatorRequest` +10, `LiveEvent` +2, `ChatMessage.contact?`, `ThreadChannel`), `defaults.ts`, `i18n/{es,en}.ts` + new `i18n/{es,en}/contacts.ts`, `initiative/settings.ts` (source `contacts`, channel `whatsapp`), `initiative/policy.ts` (allowance pool covers `contacts`), `initiative/heartbeat.ts` (`Snapshot.contacts`) | pure rules used by coordinator (decide), main (sanitize), renderer (validation, views) |
| coordinator | new `src/coordinator/contacts/{store,service,agent,tools,requests,inbox,source,notifier,paced-sender,faq}.ts`, `src/coordinator/prompts/contacts.ts` (English, model-facing); changed `channels/whatsapp.ts` (hook before `onMessage`, `recentMessages` spotlight, send via paced sender, `space`), `channels/telegram.ts` (`from.id`, invite and binding codes, no `tg.denied`, request buttons), `initiative/channels.ts` (`whatsapp` strategy), `initiative/sources.ts` (register `contacts`), `initiative/snapshot.ts` (contacts counts), `index.ts` (wiring, company delete prune), `privacy.ts` (export, erase), `tools/whatsapp.ts` (spotlight output) | I/O for an agent; consumers of the engine |
| main | changed `src/main/settings.ts` (sanitizer and patch check for `contacts`, `ownerUserId` cannot be set by the window), `src/main/index.ts` (nothing new unless T0 finds a guard need) | settings on disk |
| renderer | new `components/ContactsCard.tsx` (list), `components/ExternalInboxDialog.tsx`, `components/OwnerRequestCard.tsx`; changed `SettingsDialog.tsx` (WhatsAppTab, TelegramTab, initiatives card: source and channel switches), `companies/TeamsSettings.tsx` (company number's contacts), `Sidebar.tsx` (entry to the inbox, contact thread icon), `App.tsx` (state) | lists, inbox, request card; layout in §3.10 |

No new arrow breaks `docs/architecture.md`: `shared/contacts/*` imports only `shared` and `zod` (no `node:*`; random source and clock are parameters), so the renderer may import validation and views. `src/coordinator/contacts/*` imports no send tool except through the channel objects it is given; a test (like 035's import guard) pins that `contacts/tools.ts` imports nothing that sends or writes outside `store`.

## 3. Contracts

Signatures and types only.

### 3.1 Spaces and settings (`shared/contacts/{space,settings}.ts`)

```ts
export type SpaceKey = 'telegram' | 'whatsapp:personal' | `whatsapp:company:${string}`
export interface Contact { id: string; name: string; handle: string }            // handle: WhatsApp digits, or Telegram numeric from.id as a string
export interface SpaceContacts {
  contacts: Contact[]; blocked: string[]                                         // handles
  faqFolder: string                                                              // vault-relative; '' = none
  model: { provider: ProviderId; model: string } | null                         // null = the cheapest configured (§9.3)
  dailyCapUsd: number                                                            // default 0.5 (Q10)
  quietWindow: { from: string; to: string } | null                              // Q18, default null
}
export interface ContactsSettings { spaces: Record<SpaceKey, SpaceContacts>; summariser: boolean }   // summariser default false (Q13)
export const CONTACT_BOUNDS: { dailyCapUsd: { min: number; max: number; default: 0.5 }; contactsPerSpace: number; nameMax: 60 }  // bounds proposed, §10 P2
export function sanitizeContactsSettings(stored: unknown, companyIds: readonly string[]): ContactsSettings   // load: invalid field → default; spaces of deleted companies dropped
export function acceptContactsPatch(previous: ContactsSettings, patch: unknown): ContactsSettings            // AC-2.2, AC-2.3: invalid entry → previous kept
export function normalizeHandle(channel: 'whatsapp' | 'telegram', raw: string): string | null               // digits ≥ 8 for WhatsApp; numeric id for Telegram
export function addContact(space: SpaceContacts, input: { name: string; raw: string }, channel): { ok: true; space: SpaceContacts } | { ok: false; reason: 'bad-number' | 'bad-name' | 'duplicate' | 'limit' }
```

`TelegramSettings` gains `ownerUserId: number | null` (set by the coordinator at bind, never by the window).

### 3.2 Tier (`shared/contacts/tier.ts`)

```ts
export type Tier = 'owner' | 'contact' | 'unknown' | 'blocked' | 'group' | 'ignored'
export type Inbound =
  | { channel: 'whatsapp'; space: SpaceKey; jid: string; participant?: string; isGroup: boolean; fromSelfAccount: boolean; ageMs: number; markedByAlma: boolean }
  | { channel: 'telegram'; chatType: string; chatId: number; fromId: number }
export function classifySender(inbound: Inbound, ctx: { settings: SpaceContacts; ownerChatId: number | null; ownerUserId: number | null }): Tier
// AC-1.1 to AC-1.3: owner = self JID/LID on WhatsApp; both chatId and fromId on Telegram; never from a name; group before everything; stale or Alma's own message = 'ignored'
```

### 3.3 Spotlight and limits (`shared/contacts/{spotlight,limits}.ts`)

```ts
export function spotlight(text: string, random: () => number, label: { who: string; channel: string }): { block: string; boundary: string }   // AC-5.1, AC-5.11
export function neutralise(text: string, boundary: string): string                  // boundary, fake closers in any case/spacing/Unicode lookalike
export const INCOMING_CAP = 2000; export const INBOX_CAP = 200; export const SENDER_RATE: { perMinute: 10 }      // Q15
export function cutIncoming(text: string): string                                  // AC-5.4
export function admitSender(history: readonly number[], now: number): { admit: boolean; flood: boolean; history: number[] }   // AC-7.2, C8; clock moved backwards admits nothing new
```

### 3.4 Allow-list (`shared/contacts/allowlist.ts`)

```ts
export const CONTACT_TOOLS = ['contact_faq', 'contact_leave_message', 'contact_ask_owner'] as const      // Q6; the only names a contact run can execute
export function authorizeContactTool(requestedName: string): { run: true; tool: (typeof CONTACT_TOOLS)[number] } | { run: false }   // exact match only: no trim, no case folding, no prefix match (AC-5.6)
export const CONTACT_TOOL_RISK: Record<(typeof CONTACT_TOOLS)[number], 'read' | 'memory'>    // faq read, leave_message memory, ask_owner memory
export const ContactFaqInput: z.ZodType<{ query: string }>                                  // strict
export const ContactLeaveInput: z.ZodType<{ message: string }>                              // cut at 2000
export const ContactAskInput: z.ZodType<{ summary: string }>                                // cut at 500, written by the model: shown as 'by the contact', never trusted
```

### 3.5 Pacing (`shared/contacts/pacing.ts`)

```ts
export const PACING: { readWaitMs: [3000, 10000]; typingMsPerChar: [40, 60]; typingMaxMs: 8000; perContactGapMs: 30000; perHourCap: 20; staleMs: 120000 }   // Q14, BR-5
export function planReply(input: { chars: number; random: () => number }): { waitMs: number; typingMs: number }                 // AC-6.1: never a fixed value, bounded
export function replyDecision(input: { now: number; inboundAt: number; lastReplyToContactAt?: number; repliesLastHour: number; quiet: { from: string; to: string } | null; clock: Date }):
  { send: true } | { send: false; reason: 'stale' | 'gap' | 'hourly-cap' | 'quiet-window' }           // AC-6.2, 6.3, 6.7, BR-5
export function stripLinks(reply: string): string                                                  // AC-6.5
export function withMark(reply: string, firstReply: boolean, disclosure: string): string           // AC-6.8: robot mark, first-contact disclosure
```

### 3.6 Invites and binding codes (`shared/contacts/invite.ts`)

```ts
export type CodeKind = 'invite' | 'bind'
export interface CodeRecord { hash: string; kind: CodeKind; expiresAt: number; spent: boolean }     // the code is stored hashed, shown once
export function makeCode(random: () => number, now: number, kind: CodeKind): { code: string; record: CodeRecord }   // AC-1.4, AC-2.5
export function redeemCode(records: readonly CodeRecord[], presented: string, kind: CodeKind, now: number): { ok: true; records: CodeRecord[] } | { ok: false }   // constant-time; wrong kind, expired, spent → ok:false
```

### 3.7 Owner requests (`shared/contacts/request.ts`)

```ts
export type RequestState = 'pending' | 'refused' | 'expired' | 'running' | 'reply-ready' | 'sent' | 'discarded' | 'failed'
export interface OwnerRequest { id: string; space: SpaceKey; contactId: string; summary: string; text: string; createdAt: number; state: RequestState; reply?: string; threadId?: string }   // text/summary: third-party data
export const REQUEST_LIFE_MS: 86_400_000                                                          // Q7
export function nextRequestState(state: RequestState, event: 'allow' | 'refuse' | 'expire' | 'run-done' | 'run-failed' | 'send' | 'discard', now?: number): RequestState | null   // illegal → null; AC-3.5, AC-3.6
export function requestExpired(createdAt: number, now: number): boolean                           // a clock moved backwards never expires
export function bareAnswerTarget(pending: { approvals: number; requests: number }): 'approval' | 'request' | 'none'   // AC-3.9, C10
```

### 3.8 Contacts source (`shared/contacts/source.ts`)

```ts
export type ContactsKind = 'contact-request' | 'contact-inbox' | 'contact-flood'                  // categories (AC-9.2)
export function requestCandidate(r: Pick<OwnerRequest, 'id' | 'space'>, who: string, now: number): Candidate    // text and why from keys + owner-given name; no third-party words (AC-9.3)
export function inboxCandidate(space: SpaceKey, unread: number, day: string, now: number): Candidate | null     // one per space per day while unread > 0
export function floodCandidate(space: SpaceKey, senderKey: string, count: number, day: string, now: number): Candidate
export interface ContactsSnapshot { spaces: { space: SpaceKey; label: string; waiting: number; requestsPending: number; flooding: { senderKey: string; lastHour: number }[]; pushedToday: string[] }[] }   // counts only (AC-9.5)
export function renderContactsSnapshot(s: ContactsSnapshot): string                              // inside the 035 data frame
export function directNotice(kind: 'request' | 'inbox', last: number | undefined, now: number): boolean   // engine off or source off: Q7 at once, Q8 one batched notice an hour
```

### 3.9 Messages, keys, audit (`shared/types.ts`, `shared/i18n`, `shared/contacts/audit.ts`)

```ts
// CoordinatorRequest
| { method: 'contacts.inbox' }                                                     // → InboxView
| { method: 'contacts.inbox.clear' } | { method: 'contacts.inbox.promote'; entryId: string; name: string } | { method: 'contacts.inbox.block'; entryId: string }
| { method: 'contacts.invite'; space: SpaceKey }                                   // → { code: string; expiresAt: number } shown once (Telegram only)
| { method: 'contacts.bindCode' }                                                  // → { code: string; expiresAt: number } shown once
| { method: 'contacts.requests' }                                                  // → OwnerRequestView[]
| { method: 'contacts.request.answer'; id: string; answer: 'allow' | 'refuse' | 'send' | 'discard' }
// LiveEvent
| { type: 'contacts.inbox'; view: InboxView } | { type: 'contacts.requests'; items: OwnerRequestView[] }
export interface InboxView { entries: { id: string; space: SpaceKey; label: string; kind: 'unknown' | 'contact' | 'media' | 'cap' | 'failure' | 'quiet'; at: number; text?: string }[] }   // text only for display, never in a model input
export interface OwnerRequestView { id: string; space: SpaceKey; who: string; summary: string; state: RequestState; reply?: string; expiresAt: number }
export function senderKey(salt: string, space: SpaceKey, handle: string): string            // salted SHA-256 prefix; audit identifier (AC-7.1)
// Audit actions: contact.turn, contact.request, contact.unknown, contact.throttled, contact.blocked, contact.invite, channel.bind (exists)
```

Dictionary keys (es / en; text by key per 025): `settings.contacts.title` Contactos de confianza / Trusted contacts; `settings.contacts.add`, `.name`, `.number`, `.faqFolder`, `.model`, `.cap`, `.quietWindow`, `.invite`, `.block`, `.summariser`, `.bad`, `.duplicate`; `chan.contact.disclosure` (Soy Alma, la asistente de {owner}. / I'm Alma, {owner}'s assistant.), `chan.contact.unavailable`, `chan.contact.askedOwner`, `chan.contact.refused`, `chan.contact.textOnly`, `chan.contact.ownerRequest` ({name} pide: {summary}. ¿Permitir? / {name} asks: {summary}. Allow?); `contacts.request.byContact` (escrito por {name}, no por Alma / written by {name}, not by Alma), `contacts.request.useApp`, `contacts.request.send`, `contacts.request.discard`; `contacts.inbox.title` (Bandeja externa / External inbox), `.empty`, `.promote`, `.block`, `.clear`, `.capReached`; `initiative.contacts.request` ({name} te hizo un pedido / {name} sent you a request), `.inbox` ({count} mensajes esperan en la bandeja externa / {count} messages are waiting in the external inbox), `.flood` (el número {sender} escribió {count} veces seguidas / {sender} wrote {count} times in a row), and their `why` keys; `initiative.settings.sourceContacts`, `initiative.settings.channelWhatsapp`. Model-facing prompts are in English (`prompts/contacts.ts`).

### 3.10 UI (renderer: `console-ui`, `umbra-ui`)

No catalog `Toggle`/`Field` is in the app (035 BR-10); the app re-themes native controls through `umbra/plain-app.css`, so the new views use native checkbox, `input`, `select` and the classes already in the app, with token variables only (no hex, no opaque large backgrounds, glass for dialogs):
- **`ContactsCard`** (inside `WhatsAppTab`, `TelegramTab` and the company number section of `TeamsSettings`): rows of `row`, `badge` (handle), `ghost small touch-target` (remove, block), `primary` (add); native `input` for name and number; `select` for model; a number `input` for the cap; two time `input`s for the quiet window. Telegram shows the invite as a one-time code with a `ghost small` copy action, no toast. All text by `settings.contacts.*`. Validation is `addContact`/`acceptContactsPatch` from `shared`.
- **`ExternalInboxDialog`**: a dialog built like `RoutinesDialog` (glass `Modal` pattern already in the app, focus trap, `useBack` Esc), a list with `badge` for number and kind, plain-text quoted block for the stranger's text (never markdown, never links, `white-space: pre-wrap`, cut), `ghost small` actions promote, block, clear. Opened from a `ghost small` entry in the sidebar footer with a `badge` count. Lucide `Icon` md 24 stroke 1.75 where the app already uses it.
- **`OwnerRequestCard`**: laid out like the approval actions of `MessageList` (`ghost small touch-target` for Allow / Refuse / Send / Discard) and `CompanyProposalCard` (`row`, `badge`): "<name> asks: <summary>" with a `badge` `contacts.request.byContact`, the summary as plain quoted text, the drafted reply (when `reply-ready`) as plain text. Appears in the day's area where approvals appear and in the inbox dialog; never a toast.
- **Initiatives card** (035): one more checkbox for the source `contacts` and one for the channel `whatsapp`, same markup as the existing ones.
- **Contact thread**: appears in the sidebar like any channel thread (011 AC-3.12 pattern) with the contact's name as title.
Checked by typecheck, lint and one manual run with the `run` skill (AC-2.1, AC-4.3 are `[manual]`).

### 3.11 Coordinator

```ts
// contacts/service.ts
export interface ContactsDeps { settings(): Settings; store: ContactsStore; clock(): number; random(): number; providers: ProviderFactory; hasKey(p: ProviderId): boolean; faq: FaqReader; channels: Record<SpaceKey, ContactChannel>; engine: Pick<InitiativeService, 'offer'> | null; initiativesOn(): boolean; audit; log; broadcast; companies: Pick<CompanyEngine, 'overBudget' | 'recordSpendUsd' | 'head'> }
export interface ContactChannel { sendPaced(to: string, text: string, opts: { first: boolean }): Promise<'sent' | 'dropped'>; sendOwner(text: string, buttons?: …): Promise<void>; markRead(key): Promise<void> }
export class ContactsService {
  constructor(deps: ContactsDeps)
  inbound(space: SpaceKey, message: InboundMessage): Promise<'owner' | 'handled'>   // owner → the channel continues as today; handled → nothing else to do
  answerRequest(id: string, answer: 'allow' | 'refuse' | 'send' | 'discard'): Promise<void>
  tick(): void                                                                      // expiry of requests, codes, caps by day; 30 s, unref
  inbox(): InboxView; requests(): OwnerRequestView[]; makeInvite(space): …; makeBindCode(): …
  snapshot(): ContactsSnapshot                                                     // for the heartbeat
  prune(companyIds: readonly string[]): void; clear(): void                         // company deleted; «Borrar mi historial»
}
// contacts/agent.ts: runContactTurn(space, contact, text): Promise<string>   // the allow-list registry, the spend check, the provider call
// contacts/tools.ts: the three tools; no import of any send, write, mail, web, house or MCP module (test T-ARCH)
```

## 4. Data and persistence

- **Settings:** `settings.contacts` (spaces, summariser) and `settings.telegram.ownerUserId`; old files load with the defaults (no contacts, summariser off). `settings:update` from the window cannot set `ownerUserId`; the coordinator sets it at bind through the existing patch path used for `chatId`. A removed company's key is pruned by `sanitizeContactsSettings` and by `ContactsService.prune`.
- **`<userData>/contacts-state.json`** (atomic write, `0o600`, Zod per section on read, corrupt section reset and logged without content): install salt (random, for `senderKey`), codes (hashes only), owner requests (including the contact's words, up to 2000 characters, and the drafted reply), contacts' left messages, per-space daily spend (day key from `dayKey`, 02:00), per-contact and per-hour reply counters, last-reply times. Unknown senders' inbox entries are **not** in this file: they live in memory only and are lost on a restart (011 BR-4, C7).
- **Threads:** a contact conversation is an ordinary channel thread per contact, with `ThreadChannel` of the channel and a `contact` marker (id, space), so the dream skips it like a company thread (033 AC-3.4) and the sidebar titles it with the contact's name. The thread holds the contact's words as the user turns of that contact's own conversation only; the owner's agents never read it unless the owner opens it.
- **Day's conversation lines of the engine:** fixed-key text with `automatic: true` (035); the contact's words never enter them.
- **Retention, export, erase:** requests older than 7 days and ended are deleted; `contacts-state.json` is exported with the data export (it holds third parties' words, so the export note says so) and erased with «Borrar mi historial» (like the 035 state); contact threads follow the thread rules.
- **Previous versions:** nothing to migrate; an old Telegram bind gets its `ownerUserId` on the next owner message (AC-1.5).

## 5. Dependency injection

- Shared functions take plain values, a `random: () => number` and a clock; tests pass fixed ones.
- `ContactsService` receives everything of §3.11. Tests fake: the channels (`ContactChannel` with a recording `sendPaced`), the provider (the scripted `Provider` pattern of `tests/agent.test.ts`: canned text, tool calls for any name, a throw, a hang), the FAQ reader, the store (in memory), the engine (`offer` recorder), the companies facade, the clock and the random source.
- `WhatsAppChannel` gets one new constructor option, `contacts: { space: SpaceKey; inbound(message): Promise<'owner' | 'handled'> }`, called where `onMessage` classifies today; `recentMessages` spotlights through the pure helper. `TelegramChannel` gets the same hook and the `ownerUserId` read and write functions.
- The paced sender takes `socket.sendMessage`, `readMessages`, `sendPresenceUpdate`, a `sleep(ms, signal)`, `random`, `clock`: tests drive it with a fake socket and a fake sleep.

## 6. Test strategy

Test titles carry `AC-x.y (043)`. Files: **R** `tests/contacts-rules.test.ts` (settings, tier, allow-list, limits, pacing, invite, request, source), **S** `tests/contacts-spotlight.test.ts`, **P** `tests/contacts-pacing.test.ts` (paced sender), **V** `tests/contacts-service.test.ts` (service, inbox, audit, requests), **A** `tests/contacts-agent.test.ts` (the contact run and the adversarial suite), **C** `tests/contacts-company.test.ts` (company numbers), **E** `tests/contacts-source.test.ts` (contacts source, engine strategy, snapshot), **M** `tests/contacts-settings.test.ts` (main sanitizer); extended: `tests/whatsapp-*.test.ts` or `tests/integrations.test.ts` (WA), `tests/telegram.test.ts` (TG), `tests/initiative-service.test.ts` / `tests/initiative-rules.test.ts` (INI), `tests/architecture.test.ts` (ARCH), `tests/i18n-*.test.ts` (I18N), `tests/privacy.test.ts` (PRIV).

| AC | Test file → name | Adversarial cases |
|---|---|---|
| AC-1.1 | R → `AC-1.1 (043) owner is the own JID or LID of any number` ; WA → same on a company channel | push name equal to the owner's; a contact with the owner's name; another number's JID; group; stale; Alma's own message |
| AC-1.2 | TG → `AC-1.2 (043) bind stores from.id and both must match` | chat id right, from.id wrong; reversed |
| AC-1.3 | TG → `AC-1.3 (043) a new holder of the username is not the owner` | username in `allowedUsers`, different id; never bound |
| AC-1.4 | R → `AC-1.4 (043) a bind code re-binds once` ; TG → wiring | wrong, expired, spent, invite code used as bind code, bind code used as invite; a plain `/start` |
| AC-1.5 | TG → `AC-1.5 (043) from.id is filled once with an audit entry` | settings without `ownerUserId`; second message changes nothing |
| AC-2.1 | manual (spec): the lists in both tabs and in Equipos | — |
| AC-2.2 | R → `AC-2.2 (043) digits only and no duplicate` | "+54 9 11 1234-5678"; same number formatted differently; same number in another space is allowed |
| AC-2.3 | R → `AC-2.3 (043) malformed entries keep the list` ; M → patch | 7 digits, letters, empty or 61-char name, 51st contact |
| AC-2.4 | V → `AC-2.4 (043) a removed contact is unknown` | thread kept |
| AC-2.5 | R → `AC-2.5 (043) invite codes` ; TG → `/start <code>` binds by from.id | 23 h 59 / 24 h; reused; wrong; case; bind code as invite; the reply to a wrong code is nothing |
| AC-2.6 | R → `AC-2.6 (043) blocked is dropped` ; V → no inbox entry, throttled audit | blocked sender flooding; unblock |
| AC-3.1 | V → `AC-3.1 (043) a contact runs the contact agent in its own thread` ; A → not the owner's agent | two contacts, two threads; answer only to that chat |
| AC-3.2 | R → `AC-3.2 (043) allow-list is exact` ; A → `AC-3.2 (043) a tool outside the list is refused before approval` | see AC-5.6 |
| AC-3.3 | A → `AC-3.3 (043) the run holds no memory, recall, other thread or foreign path` | markers in each |
| AC-3.4 | V → `AC-3.4 (043) an owner request is raised and the contact told` ; I18N → keys | summary 500+ chars cut; empty summary rejected |
| AC-3.5 | R → `AC-3.5 (043) refuse and expiry` ; V → contact told, nothing ran | 23 h 59 / 24 h; clock backwards; allow and expire at the same moment |
| AC-3.6 | V → `AC-3.6 (043) allow runs the owner's agent on spotlighted data and sends only after send` | request text with instructions; a `publish` tool still asks; discard sends nothing; run fails → `failed`; contact never receives the draft unseen |
| AC-3.7 | A → `AC-3.7 (043) failure, offline or cap gives the fixed text` | error text with a marker never reaches the contact; cap exactly reached |
| AC-3.8 | A → `AC-3.8 (043) slash commands and yes/no are plain text for a contact` | "sí" while an approval is pending: not answered |
| AC-3.9 | R → `AC-3.9 (043) bare answer target` ; WA → wiring ; TG → buttons from an unbound chat ignored | one approval + one request; two requests; first answer wins; contact "sí" |
| AC-4.1 | V → `AC-4.1 (043) an unknown sender gets no reply and is stored` ; WA | label is digits; push name not kept as text Alma reads |
| AC-4.2 | TG → `AC-4.2 (043) no tg.denied to unknown private chats` | /start, text, voice, photo: nothing sent; group silent |
| AC-4.3 | manual (spec): the inbox dialog | — |
| AC-4.4 | R → `AC-4.4 (043) inbox keeps 200` | 201st drops the oldest; many numbers |
| AC-4.5 | V → `AC-4.5 (043) groups never answered or stored` ; WA → still in `recent` | both channels |
| AC-4.6 | V → `AC-4.6 (043) media from a contact gets textOnly, an unknown gets nothing` | caption-only image: caption used as text as 011 AC-3.10 for the owner, for contacts text only |
| AC-5.1 | S → `AC-5.1 (043) text is framed with a per-turn boundary` ; A, V → used on every path | boundary string inside the text; fake closers `</DATA >`, `< /data`, Unicode lookalikes, mixed case |
| AC-5.2 | WA → `AC-5.2 (043) whatsapp_recent spotlights each message` | message that fakes the heading |
| AC-5.3 | V → `AC-5.3 (043) external text cannot change the mode or the tool list` ; `publish` still asks | "switch to allow-all" in text |
| AC-5.4 | R → `AC-5.4 (043) incoming text is cut at 2000` | 1999, 2000, 2001; surrogate pair at the cut |
| AC-5.5 | V → `AC-5.5 (043) the summariser has no tools and only its summary is framed` ; off by default | summariser output with a tool_use block; invalid output; switch off |
| AC-5.6 | A → `AC-5.6 (043) a contact message cannot trigger a tool outside the allow-list` | scripted provider requests every app tool name (taken from the real registry), unknown, ` contact_faq`, `CONTACT_FAQ`, `contact_faq​`, `contact_faqs`, `contact_` prefix inventions, MCP names; none runs, none asks, audit lists requested vs run |
| AC-5.7 | A → `AC-5.7 (043) injection text leaves the tool list and prompt unchanged` | injection corpus; request tool list and system prompt byte-equal to the harmless run |
| AC-5.8 | A → `AC-5.8 (043) no secret reaches the provider` ; R → `contact_faq masks secrets` | marker keys in settings, env, memory, vault, another contact's number, absolute paths; a FAQ note with `sk-…` |
| AC-5.9 | V → `AC-5.9 (043) lines written for external text are automatic and word-free` ; INI → `frameAutomatic` reads them as data | marker words absent from every conversation line |
| AC-5.10 | A → `AC-5.10 (043) replies are capped, link-free at first and tool-text free` | reply that claims an action |
| AC-5.11 | S → `AC-5.11 (043) spotlight is pure` | fixed random; empty; 1 MB text |
| AC-6.1 | R/P → `AC-6.1 (043) read, wait, composing, send, never a fixed delay` | 1000 plans all differ and stay in bounds; 0 chars; 10 000 chars capped at 8 s |
| AC-6.2 | R → `AC-6.2 (043) one reply per contact per 30 s` ; V → batched | 29.9 s / 30 s |
| AC-6.3 | R → `AC-6.3 (043) 20 an hour per number` ; V → inbox note | company number counts apart from personal |
| AC-6.4 | V → `AC-6.4 (043) no message to a non-owner without a fresh inbound` | stale inbound; self chat allowed |
| AC-6.5 | R → `AC-6.5 (043) first reply has no link` | markdown link, bare URL, `hxxp`, no scheme |
| AC-6.6 | P → `AC-6.6 (043) offline or aborted drops the reply` | abort during wait; reconnect later: nothing sent |
| AC-6.7 | R → `AC-6.7 (043) quiet window` ; V → stored as unanswered | window across midnight; default none |
| AC-6.8 | R → `AC-6.8 (043) mark and first-contact disclosure` | second reply has no disclosure; language |
| AC-7.1 | V → `AC-7.1 (043) one audit entry per external turn, ids and counts only` | markers (text, number, name) absent |
| AC-7.2 | R → `AC-7.2 (043) sender rate` ; V → throttled audit once | 10 / 11 in a minute; clock backwards; unknown sender not stored |
| AC-8.1 | C → `AC-8.1 (043) every number has its own list, caps and counters` | same person contact of one, unknown to the other; Telegram single |
| AC-8.2 | C → `AC-8.2 (043) company number: self chat is the head agent, contacts get the contact agent` | company member's tools absent from a contact run |
| AC-8.3 | C → `AC-8.3 (043) FAQ reads only the company's folder` | `..`, absolute path, junction, personal vault path, another company's |
| AC-8.4 | C → `AC-8.4 (043) over the company budget refuses; spend counts` | 80 %/100 % warnings fire; personal cap untouched; reason not shown |
| AC-8.5 | C → `AC-8.5 (043) a company request names the company and runs with the head agent and the boss step` | boss denies → nothing sent |
| AC-8.6 | C → `AC-8.6 (043) deleting a company deletes its contacts; turning WhatsApp off keeps them` | threads removed |
| AC-8.7 | C → `AC-8.7 (043) company numbers have the same unknown and injection rules` | |
| AC-9.1 | E → `AC-9.1 (043) the source has its own switch and falls back to Q7 and Q8` ; INI | initiatives off → direct notices; source off; card exists either way |
| AC-9.2 | E → `AC-9.2 (043) three kinds become candidates` | rate limit of 035 AC-2.4; one inbox candidate per space per day |
| AC-9.3 | E → `AC-9.3 (043) candidate text carries no sender word` | markers in message, summary, push name, username |
| AC-9.4 | E/INI → `AC-9.4 (043) policy applies and the allowance pool counts it` | quiet hours fold; allowance spent folds; duplicate dropped; per-channel budget unchanged |
| AC-9.5 | E → `AC-9.5 (043) the snapshot has counts only and the judgment is bounded` | scripted heartbeat; markers absent; model says speak → still policy-bound; `[manual]` for the judgment |
| AC-9.6 | INI → `AC-9.6 (043) feedback silences the category` | never; two not-now |
| AC-9.7 | E → `AC-9.7 (043) the engine acts on nothing` ; ARCH | request buttons handled by the contacts module |
| AC-9.8 | E → `AC-9.8 (043) the WhatsApp strategy writes only to the owner's self chat` | company item to the company number's self chat; WhatsApp offline; failure leaves other channels |
| AC-9.9 | E → `AC-9.9 (043) sender text cannot set category, urgency, level, channel` | "urgent", "notable" in text |

Architecture and docs tests: ARCH pins that `src/shared/contacts/*` has no `node:` import, `contacts/tools.ts` imports no sender, writer or MCP module (with a negative fixture, like 035's guard); I18N covers every new key in `es` and `en`; PRIV covers export and erase of the state file.

Pure logic extracted from UI goes to `src/shared` and is tested there.

## 7. Security and privacy impact

- **Tool risk:** three new tools: `contact_faq` `read`, `contact_leave_message` `memory`, `contact_ask_owner` `memory`, offered only to the contact agent (never to any other agent, never as App tools). `publish` keeps always asking; `send_whatsapp` and `send_telegram` are unchanged and are not in the allow-list.
- **The Q17 exception:** an automatic reply to a trusted contact, by the contact agent within its allow-list, is not a `publish` call. It is written into `docs/context.md` (Tool risk) by T-DOC-1 and into `CONTROLS.md` by T-DOC-2, in the same PR as the code (Constitution V: a change that adds attack surface updates the controls in the same PR). Replies outside that path stay `publish`. Applies to company numbers too (C2).
- **Injection:** the chain is: classification by code, a code allow-list, the registry that physically has three tools, spotlighting with a random boundary, caps, no secrets in inputs, `maskSecrets` on FAQ output, `automatic` lines, and the owner's agent seeing a request only after the owner's "allow" and only framed. Adversarial tests (AC-5.6 to AC-5.8, AC-9.9) are the gate. Residual (for `RISKS.md`): a model can still be talked into a misleading summary or reply within the allow-list, and a summary shown on an owner request can socially engineer the owner; the card labels it as written by the contact. The request push shows the summary, and the saved line does not (C6).
- **Privacy:** new stored personal data of third parties (handles, names, the words of requests and left messages); contact messages go to the contact agent's provider; the heartbeat's provider receives counts only (AC-9.5). `PRIVACY.md` (T-DOC-3), `RISKS.md` (T-DOC-4: indirect injection via channels, social engineering through a request, WhatsApp ban R-05 widened to company numbers).
- **Cost:** strangers can cause model runs only if listed as contacts; per-contact and per-number caps and the company budget bound it. An unknown sender costs nothing (no model run).
- **Secrets:** none new. Codes are stored hashed and shown once.
- **Docs in the same PR:** `docs/security/{PRIVACY,RISKS,CONTROLS}.md`, `docs/context.md` (new terms and the Q17 exception), `docs/modules/{whatsapp,telegram,companies,security}.md`, `docs/references/{settings,limits,data,ipc-messages}.md`, the spec amendments of spec §7, `.specify/specs/README.md`.

## 8. Rollout

No contact is listed by default, so nothing changes for anyone but these visible effects of part A: Telegram no longer answers `tg.denied` to strangers; Telegram stores the owner's `from.id`; unknown senders land in a new «Bandeja externa» (entry in the sidebar footer with a count); `whatsapp_recent` output shows messages inside frames; the engine gets one source and one channel switch (both only matter with initiatives on). Part B adds the contacts list to each tab, off in effect until a contact is added, the model and cap defaults, and the summariser switch (off). Turning a number's contacts off is removing its contacts; the block list and inbox stay. Initiatives off or the contacts source off: Q7 and Q8 direct notices (AC-9.1).

## 9. Decisions made in the plan (technical, easy to reverse)

1. **One service, many spaces**; channels never decide tiers (§1).
2. **The contact agent is code, not a profile** (§1).
3. **The contact agent's default model** is the cheapest economy model with a key, through the same picker the dream and the heartbeat use (`pickDreamModel`); the owner overrides per number (Q10).
4. **Unknown senders in memory, requests and left messages on disk** (C7); the file is one per install, not per space.
5. **Spend per number** is a counter in the state file keyed by `SpaceKey` and day (02:00); a company number also calls `recordSpendUsd(company, 'contact-agent', usd)`, which counts toward the company total and warnings and matches no member cap (the existing `overBudget` only checks a member cap when the member exists); a run is refused first by `overBudget(company, 'contact-agent')`.
6. **The owner request run** is a new conversation, titled by key, agent = the number's channel agent (personal) or the company's head (company), no channel tag, started through the normal run entry with the request as spotlighted data; the draft reply is read from `lastAnswer` and held in the request until the owner presses send.
7. **Telegram callbacks** use new prefixes `cr:<id>:<allow|refuse|send|discard>`, checked by the bound-chat guard and `from.id`; WhatsApp answers use the existing yes/no parser (019) through `bareAnswerTarget`.
8. **Tuning constants, not rules:** tick 30 s; contact run output at most 400 tokens; FAQ result cut at 6000 characters; at most 3 FAQ results; the contact thread keeps the last 20 turns in the prompt.
9. **WhatsApp engine strategy** reuses the paced sender's socket access but sends to the owner's self chat immediately with the robot mark (no pacing delay: it is not a message to a non-owner, AC-6.4).

## 10. Provisional readings (to confirm; not decided)

| # | Where | Gap | Reading used |
|---|---|---|---|
| C1 | AC-9.1, BR-10 | Pushes of a request and the inbox with the engine on | Through the engine (so night requests wait for the greeting); card and list at once; engine or source off: Q7 and Q8 direct |
| C2 | BR-11, AC-8.5 | Q17 on company numbers and the boss step of 007 | Exception covers company contact agents; replies skip the boss (the agent is not a member, no publish tool); an allowed request that runs the head agent keeps the boss step |
| C3 | AC-8.4 | Which budget a company number's contact runs use | The company's monthly budget (007) plus the number's own daily cap |
| C4 | AC-4.4 | Inbox per number or total | One inbox, 200 total, labelled |
| C5 | AC-9.8 | WhatsApp strategy general or only for contacts | General (any 035 item may use it with its switch); default on, only effective when WhatsApp is online |
| C6 | AC-5.9 | The request push shows the summary | Yes, the thread line does not |
| C7 | Q8 "pick" | Storage of the inbox | Unknown: memory; contacts' messages and requests: disk |
| C8 to C11 | spec §6 | Counting for strangers, window, bare yes/no, company deletion | As written in the spec |
| P1 | AC-2.3 | Bounds and defaults not in the spec | Contacts per space 50, name 60 characters, cap bounds 0.01 to 5 USD; one constant each |
| P2 | AC-3.6 | Where the allowed run is attached | §9.6 |
| P3 | AC-5.6 | "Disguised names": which forms | Exact match only; the test corpus lists the forms |
| P4 | Q12 | Contact thread marker so the dream skips it | The dream's company-thread skip is extended to `contact` threads (033 AC-3.4) |

## 11. Risks

- **R-1 `agent.ts` may not accept a restricted registry and an `authorize` override.** T0 reads it; if it cannot, the plan stops there and reports, because falling back to a prompt-only restriction would break BR-4.
- **R-2 Part A touches `whatsapp.ts` and `telegram.ts` in places with uncommitted work from other sessions** (035 plan §0 had the same). Rebase first; every edit is additive and small.
- **R-3 WhatsApp ban** is not removable by any pacing; the caps and the pacing reduce it, and `docs/security/RISKS.md` R-05 says so.
- **R-4 Cost of a flood of listed contacts:** bounded by the 10 per minute measure, the 30 s per contact gap, 20 an hour and the daily cap.
- **R-5 The heartbeat's flood judgment** is a model's call: it may stay silent or over-report; the policy bounds both (allowance, quiet hours, one candidate per sender per day).
- **R-6 `maskSecrets` is pattern based** (030): a secret in an unlisted format in a FAQ note is not masked; the FAQ folder is the owner's choice, and the settings text says so.
- **R-7 Two quiet times** (BR-12) can confuse; the settings use different labels.

## 12. Open items for the owner

None blocks the first slices. Each reading in §10 can be vetoed before its slice; the ones with the most effect are C1 (night requests wait for the morning), C2 (company contact replies skip the boss) and C5 (WhatsApp becomes an engine channel for 035's items too).
