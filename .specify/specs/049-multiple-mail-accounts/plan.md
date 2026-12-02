# 049 — Plan

<!-- Written 2026-12-02 after the owner answered Q1 to Q13 and the spec became `ready`. Contracts and signatures, never logic. Facts re-checked in code on 2026-12-02 (`src/main/settings.ts`, `src/shared/types.ts`, `src/shared/defaults.ts` `emailServersFor`, `src/coordinator/tools/email.ts`, `src/coordinator/index.ts`, `src/coordinator/initiative/{sources,store}.ts`, `src/shared/followup/model.ts`, `src/renderer/src/components/SettingsDialog.tsx` `EmailTab`, `src/renderer/src/companies/TeamsSettings.tsx`). -->

## 1. Approach
Every rule of the spec becomes a small pure function in a new `src/shared/mail/` folder (account rules, migration, choice of account, merge, background-check plan, chat guard, provider presets and help). `main` stores the list and seals one password per account through dedicated channels; `coordinator` tools stop reading `settings.email` and receive a *mail view* (the usable accounts plus the default) behind an injectable gateway, so the whole path is testable without a real mailbox; the renderer turns the Mail tab into a list with an add/edit form whose help and presets come from the pure functions. A company's mailbox and a company without one are expressed as a one-account view, so the tools have a single code path.

Rejected: keeping `settings.email` as "the default account" mirrored into the list (Q8 decided against two copies of a secret); an opaque id shown to the model (Q13: label or address); a wizard with screenshots (BR-15). No ADR: the storage change is a list in `settings.json` plus a one-time migration, reversible by the owner editing the file; no new dependency.

## 2. Layers touched
| Layer | Files (new / changed) | Why it lives there |
|---|---|---|
| shared | new `src/shared/mail/accounts.ts` (types, limits, label and limit rules, completeness, add/update/remove/default, chat guard), `mail/migrate.ts` (`migrateMailbox`), `mail/choose.ts` (account choice for search, read, send; merge), `mail/view.ts` (personal and company mail view), `mail/background.ts` (check plan and markers), `mail/presets.ts` (`mailProviderOf`, `mailPresetFor`, `mailHelpFor`); changed `types.ts` (`Settings`, `PublicSettings`, `Request` `email.test`, `SecretProviderId`), `defaults.ts` (defaults; `emailServersFor` stays and is reused), `desktop-api.ts` (channels), `followup/model.ts` (`MailTarget.accountId`), `i18n/{es,en}/` (keys of spec §6), `audit.ts` untouched | pure rules used by main, coordinator and renderer (Constitution IV) |
| coordinator | `tools/email.ts` (tools take a mail view and a gateway; `emailConfigured` becomes `completeAccounts`; `mailHeadersSince`, `mailRepliesSince`, `mailBody` take an account), `agent.ts` (offering), `index.ts` (`companySettings` builds the view; `email.test` takes an account id and returns a kind), `initiative/{sources,store}.ts` (per-account markers), `followup/{readers,service}.ts` (account id), the approval preview for `email_send` (From line) | I/O and tool wiring around the pure rules |
| main | `settings.ts` (load migration with marker, per-account sealing, public view, `settings:update` ignores mail fields), `index.ts` (four channels and their audit lines) | owns the disk and `safeStorage` |
| renderer | `components/SettingsDialog.tsx` `EmailTab` split into `MailAccountsTab` (list) and `MailAccountForm` (add/edit, in a new file `components/MailAccountForm.tsx`), approval card From line (`ToolCard.tsx`), initiatives settings line (AC-5.7) | screens; no rule lives here |

No new arrow breaks `docs/architecture.md`: `shared/mail/*` imports only `shared`; the renderer reads presets and help from `shared`; `main` and `coordinator` import `shared/mail` but never each other.

## 3. Contracts
Signatures only.

```ts
// shared/mail/accounts.ts
export const MAIL_ACCOUNT_LIMIT = 5
export const MAIL_LABEL_MAX = 40
export interface MailAccount { id: string; label: string; address: string; imapHost: string; imapPort: number; smtpHost: string; smtpPort: number }
export type MailAccountInput = Omit<MailAccount, 'id'>
export interface MailAccountList { accounts: MailAccount[]; defaultId: string }          // order = oldest first
export interface PublicMailAccount extends MailAccount { isDefault: boolean; hasPassword: boolean }
export type MailAccountError = 'label.empty' | 'label.tooLong' | 'label.taken' | 'limit' | 'unknown' | 'forbidden'
export type Result<T> = { ok: true; value: T } | { ok: false; error: MailAccountError }
export function normalizeLabel(label: string): string                                    // trim + lower-case, for comparison only
export function validateLabel(label: string, accounts: readonly MailAccount[], selfId?: string): Result<string>
export function isComplete(account: MailAccount, hasPassword: boolean): boolean
export function addAccount(list: MailAccountList, input: MailAccountInput, id: string): Result<MailAccountList>
export function updateAccount(list: MailAccountList, id: string, input: MailAccountInput): Result<MailAccountList>
export function removeAccount(list: MailAccountList, id: string): MailAccountList          // next default = oldest remaining
export function setDefault(list: MailAccountList, id: string): Result<MailAccountList>
export type ChatAccountChange = { kind: 'rename'; id: string; label: string } | { kind: 'default'; id: string } | { kind: 'other'; setting: string }
export function chatMayChange(change: ChatAccountChange): Result<ChatAccountChange>        // Q11: rename and default only
```

```ts
// shared/mail/migrate.ts
export interface OldMailbox { address?: unknown; imapHost?: unknown; imapPort?: unknown; smtpHost?: unknown; smtpPort?: unknown; password?: unknown }
export function migrateMailbox(old: OldMailbox, id: string): { list: MailAccountList; secrets: Record<string, string> }   // no address => empty list
```

```ts
// shared/mail/view.ts  (what the tools receive; never reaches the window)
export interface MailView { accounts: ReadonlyArray<MailAccount & { password: string }>; defaultId: string }
export function personalView(settings: Pick<Settings, 'mailAccounts' | 'mailDefaultId' | 'mailSecrets'>): MailView
export function companyView(company: Company, settings: Pick<Settings, 'mailAccounts' | 'mailDefaultId' | 'mailSecrets'>, secret: string): MailView   // own mailbox => one synthetic account id `company:<id>`, label = its address; no address => default personal account only; address without password => empty view
export function usable(view: MailView): MailView                                          // complete accounts only
export function labelsOf(view: MailView): string[]
```

```ts
// shared/mail/choose.ts
export type Choice<T> = { ok: true; value: T } | { ok: false; usable: string[]; reason: 'unknown' | 'incomplete' | 'required' | 'none' }
export type ResolvedAccount = MailView['accounts'][number]
export function accountsForSearch(view: MailView, ref?: string): Choice<ResolvedAccount[]>
export function accountForRead(view: MailView, ref?: string): Choice<ResolvedAccount>
export function accountForSend(view: MailView, ref: string | undefined, inReplyTo: boolean): Choice<ResolvedAccount>
export function mergeSearch(perAccount: ReadonlyArray<{ label: string; lines: ReadonlyArray<SearchLine> }>, limit: number): SearchLine[]
```

```ts
// shared/mail/background.ts
export function mailCheckPlan(view: MailView, markers: Record<string, { lastOkAt?: number }>, now: number, intervalMs: number): Array<{ accountId: string; since: number }>
export function pruneMarkers<T>(markers: Record<string, T>, view: MailView): Record<string, T>
export function followupAccount(view: MailView, accountId: string | undefined): Choice<ResolvedAccount>   // absent id = default (AC-2.5); missing or incomplete = `cannot`
```

```ts
// shared/mail/presets.ts
export type MailProvider = 'gmail' | 'outlook' | 'icloud' | 'yahoo' | 'other'
export const MAIL_PROVIDERS: readonly MailProvider[]
export function mailProviderOf(address: string): MailProvider | undefined                 // undefined = no `@` yet
export function mailPresetFor(provider: MailProvider): Partial<Pick<MailAccount, 'imapHost' | 'imapPort' | 'smtpHost' | 'smtpPort'>>  // delegates to emailServersFor; `other` = {}
export type MailHelpBlock = 'password' | 'servers' | 'fields' | 'test.next' | 'test.offline'
export function mailHelpFor(provider: MailProvider, block: MailHelpBlock): DictKey[]       // ordered keys, all must exist in es and en
export function mailHelpAfterTest(provider: MailProvider, kind: 'ok' | 'login' | 'connect'): DictKey[]
```

IPC (renderer → main, typed in `shared/desktop-api.ts`; none carries a password except `mail:setPassword`):
```ts
mail: {
  saveAccount(id: string | null, input: MailAccountInput): Promise<{ ok: true; id: string; settings: PublicSettings } | { ok: false; error: MailAccountError }>
  removeAccount(id: string): Promise<PublicSettings>
  setDefault(id: string): Promise<PublicSettings>
  setPassword(id: string, password: string): Promise<PublicSettings>     // throws for an unknown id, stores nothing (AC-7.5); '' clears
}
```
`settings:update` ignores `mailAccounts`, `mailDefaultId`, `mailSecrets`, `mailMigrated` if present (AC-7.2). The id of a new account is a random UUID chosen in `main` and passed to `addAccount`; a removed id is never reused (BR-1).

Request `email.test` (renderer → main → coordinator): `{ method: 'email.test'; accountId: string }`, answer `{ ok: boolean; kind: 'ok' | 'login' | 'connect'; text: string }` (AC-1.7, AC-8.7).

Tool definitions (names and risks unchanged, BR-5):
| Tool | Risk | Input change |
|---|---|---|
| `email_search` | `read` | adds optional `account: string` |
| `email_read` | `read` | adds optional `account: string` (required when several complete accounts) |
| `email_send` | `publish` | adds optional `account: string`; `in_reply_to` needs `account` when several complete accounts (Q7) |

Gateway seam so tests never touch a network (Constitution IV, injected through `ToolContext`):
```ts
export interface MailGateway {
  search(account: ResolvedAccount, q: SearchQuery, signal: AbortSignal): Promise<SearchLine[]>
  read(account: ResolvedAccount, uid: number, folder: string | undefined, signal: AbortSignal): Promise<MailMessage>
  send(account: ResolvedAccount, mail: OutgoingMail, signal: AbortSignal): Promise<{ messageId: string }>
  test(account: ResolvedAccount, signal: AbortSignal): Promise<void>
  headersSince(account: ResolvedAccount, since: number): Promise<Header[]>
  repliesSince(account: ResolvedAccount, to: string, since: number): Promise<Reply[]>
  body(account: ResolvedAccount, uid: number): Promise<string>
}
```
The default implementation wraps today's `withMailbox` (`imapflow`, `nodemailer`); the TLS and Gmail rules (BR-9) stay inside it unchanged.

Stored shapes: `Settings` gains `mailAccounts: MailAccount[]`, `mailDefaultId: string`, `mailSecrets: Record<string, string>` (opened in memory, `enc:` on disk), `mailMigrated?: boolean`; loses `email` and `providers.email` (the `email` secret provider id leaves `SecretProviderId`/`SECRET_PROVIDERS`). `Company.email: EmailSettings` and `companySecrets` stay as they are. `PublicSettings` gains `mailAccounts: PublicMailAccount[]` and loses `providers.email`. `FollowupRecord` mail target gains `accountId?: string` (strict schema extended; absent = default account). Initiative store `mail` gains `accounts: Record<id, { lastCheckAt?: number; lastOkAt?: number; blockedBy?: 'no-account' | 'login' | 'offline' }>`.

## 4. Data and persistence
- `%APPDATA%\Alma\settings.json`: `mailAccounts`, `mailDefaultId`, `mailMigrated`, and `mailSecrets` as `{ "<id>": "enc:..." }` (empty string when none). Addresses, labels and servers are plain, like today's `email`; passwords are sealed with `safeStorage`; without a secure store they are kept in memory only, unless `ALMA_ALLOW_PLAINTEXT_SECRETS=1` (006 AC-2.2, AC-2.4).
- **Migration of today's mailbox (BR-8, AC-2.1 to AC-2.6).** At load, if `mailMigrated` is not set, `main` reads the raw stored `email` and `providers.email.apiKey` (opened as today, so the person types nothing), calls `migrateMailbox` with a new id, puts the result in the list and `mailSecrets`, sets `mailMigrated`, and the next save writes the list only: the old keys are dropped from the file and never read again once the marker is set (Q8). The marker also stops a removed account from coming back (AC-2.3). The password is opened once and resealed under the new slot in the same save, so the account keeps working without re-entering it; if the secure store is unavailable the value stays in memory for the session as for every secret (AC-2.4). A mailbox with no address creates no account and its orphan password is not carried over (BR-3, AC-2.2).
- Initiative store: the single `mail.lastCheckAt/lastOkAt` becomes the marker of the migrated account (same mailbox) the first time the migrated account id is known; a new account starts with no marker, so its first check looks back one interval (AC-5.3); markers of removed accounts are pruned. Schema read stays tolerant of the old shape (Zod `default`).
- Follow-ups already stored have no `accountId`; they use the default account (AC-2.5). New follow-ups on a sent mail record the sending account's id.
- Companies: nothing stored changes.

## 5. Dependency injection
- Tools receive the mail view through `ToolContext` (built by `companySettings` per agent: `personalView`, or `companyView` for a company agent) and the `MailGateway`; tests pass a fake gateway and a hand-made view.
- `main/settings.ts` already takes the secure-store seam used by `tests/search-settings-store.test.ts`; the new tests reuse it and a temp folder per test.
- Background sources receive the view and the gateway the same way (`initiative/sources.ts` deps, `followup/readers.ts` deps) and an injected clock.
- The renderer receives presets and help from `shared/mail/presets` (pure); no logic is added to components.

## 6. Test strategy
New test files: `tests/mail-accounts.test.ts` (rules), `tests/mail-migrate.test.ts`, `tests/mail-choose.test.ts`, `tests/mail-presets.test.ts` (presets, help, dictionary parity), `tests/mail-settings-store.test.ts` (main: load, sealing, public view, channels), `tests/mail-tools.test.ts` (coordinator tools with a fake gateway), `tests/mail-background.test.ts` (mail source and follow-ups), `tests/mail-view.test.ts`. Existing files extended: `tests/integrations.test.ts` (presets agree with `emailServersFor`), `tests/followup-service.test.ts`, `tests/initiative-service.test.ts` (shape of the markers), `tests/i18n.test.ts` (key parity). `[manual]` criteria are walked with the `run` skill in both languages.

| AC | Test file → name | Adversarial cases |
|---|---|---|
| AC-1.1 | [manual] Settings → Mail with two accounts, both languages | none saved; five accounts |
| AC-1.2 | `tests/mail-settings-store.test.ts` → `AC-1.2 saves an account, seals its password in its own slot and exposes only hasPassword` | password with spaces; secure store absent |
| AC-1.3 | `tests/mail-accounts.test.ts` → `AC-1.3 refuses an empty, over-long or repeated label` and `AC-1.3 an account missing a server or password is kept but incomplete` | `" Work "` vs `work`; 41 characters; label equal to another's after case and spaces |
| AC-1.4 | `tests/mail-accounts.test.ts` → `AC-1.4 refuses the sixth account and allows it after a removal` | company mailbox not counted |
| AC-1.5 | `tests/mail-accounts.test.ts` → `AC-1.5 editing keeps the id and the other accounts`; `tests/mail-settings-store.test.ts` → `AC-1.5 an edit keeps the password unless a new one is set`; `tests/mail-background.test.ts` → `AC-1.5 a rename does not break a follow-up` | rename to a label another account has |
| AC-1.6 | `tests/mail-accounts.test.ts` → `AC-1.6 removing the default makes the oldest remaining the default`; `tests/mail-settings-store.test.ts` → `AC-1.6 a removed account's secret leaves memory and the file` | remove the last one; remove unknown id |
| AC-1.7 | `tests/mail-tools.test.ts` → `AC-1.7 tests only the chosen account and reports login, connect or ok` | refused login; offline; unknown id; other accounts unchanged |
| AC-1.8 | `tests/mail-accounts.test.ts` → `AC-1.8 exactly one default` | none; first ever added; moving to unknown id |
| AC-1.9 | [manual] Settings → Mail, preset picker, password field behavior | |
| AC-2.1 | `tests/mail-settings-store.test.ts` → `AC-2.1 the saved mailbox becomes the first, default account with its password intact` | a settings file saved by the previous version (fixture) |
| AC-2.2 | `tests/mail-migrate.test.ts` → `AC-2.2 address without password is incomplete, no address creates nothing, long address cut to 40` | all-empty; password only; whitespace address |
| AC-2.3 | `tests/mail-settings-store.test.ts` → `AC-2.3 does not run twice and a removed account does not come back` | restart twice |
| AC-2.4 | `tests/mail-settings-store.test.ts` → `AC-2.4 without a secure store the password is not written in clear` | plaintext override |
| AC-2.5 | `tests/mail-background.test.ts` → `AC-2.5 a follow-up without an account id uses the default account` | no default |
| AC-2.6 | `tests/mail-settings-store.test.ts` → `AC-2.6 after the marker the old keys are dropped and never read` | file with both old keys and marker |
| AC-2.7 | `tests/mail-migrate.test.ts` → `AC-2.7 migrateMailbox covers every shape of old settings` | missing keys, empty strings, non-string port, default company |
| AC-3.1 | `tests/mail-tools.test.ts` → `AC-3.1 one account behaves as before and tags the label` | |
| AC-3.2 | `tests/mail-choose.test.ts` → `AC-3.2 merges newest first and applies limit to the merged list`; `tests/mail-tools.test.ts` → `AC-3.2 searches every complete account` | limit 1 and 50; equal dates |
| AC-3.3 | `tests/mail-tools.test.ts` → `AC-3.3 searches only the named account` | |
| AC-3.4 | `tests/mail-tools.test.ts` → `AC-3.4 one failing account is reported and the others still answer` | all fail; password planted in the error |
| AC-3.5 | `tests/mail-choose.test.ts` → `AC-3.5 read needs an account when there are several` | one account; header carries the label |
| AC-3.6 | `tests/mail-choose.test.ts` → `AC-3.6 unknown or incomplete account lists the usable labels before connecting` | label by case; by address; gateway never called |
| AC-3.7 | `tests/mail-tools.test.ts` → `AC-3.7 each account is searched in its own way` | Gmail vs other host; folder missing on one |
| AC-3.8 | `tests/mail-view.test.ts` → `AC-3.8 offered with one complete account, none otherwise`; `tests/mail-tools.test.ts` → `AC-3.8 fails not-configured when the last account goes mid-run` | |
| AC-3.9 | `tests/mail-tools.test.ts` → `AC-3.9 incomplete accounts are skipped without being failures` | |
| AC-4.1 | `tests/mail-tools.test.ts` → `AC-4.1 one account sends as before` | |
| AC-4.2 | `tests/mail-choose.test.ts` → `AC-4.2 no account uses the default; an incomplete default fails with the labels` | no default |
| AC-4.3 | `tests/mail-tools.test.ts` → `AC-4.3 sends through the named account's server and password` | |
| AC-4.4 | `tests/mail-tools.test.ts` → `AC-4.4 the approval preview starts with From label and address` (preview builder is pure, exported) | both languages key present (`tests/i18n.test.ts`) |
| AC-4.5 | `tests/mail-choose.test.ts` → `AC-4.5 a reply without account fails when several exist`; `tests/mail-tools.test.ts` → `AC-4.5 headers carry In-Reply-To and References` | one account |
| AC-4.6 | `tests/mail-choose.test.ts` → `AC-4.6 unknown or incomplete send account fails before the card` | |
| AC-4.7 | `tests/agent.test.ts` (existing 016 AC-5.1/5.2 tests) plus `tests/mail-tools.test.ts` → `AC-4.7 email_send keeps risk publish` | read-only mode denied |
| AC-4.8 | `tests/mail-tools.test.ts` → `AC-4.8 a rejected send names the account label and closes the transport` | |
| AC-5.1 | `tests/mail-background.test.ts` → `AC-5.1 lists headers per account since its own last check, tagged, as untrusted data` | quiet hours; switch off; incomplete account |
| AC-5.2 | `tests/mail-background.test.ts` → `AC-5.2 a failing account is retried at the next check and the others are listed` | `login`, `offline`, `no-account` reasons |
| AC-5.3 | `tests/mail-background.test.ts` → `AC-5.3 a new account looks back one interval and a removed one loses its marker` | migrated marker carried |
| AC-5.4 | `tests/mail-background.test.ts` → `AC-5.4 a follow-up reads only the account that sent the mail` | |
| AC-5.5 | `tests/mail-background.test.ts` → `AC-5.5 a follow-up whose account is gone ends as cannot, told once, no fallback` | incomplete account |
| AC-5.6 | `tests/mail-background.test.ts` → `AC-5.6 logs and audit carry counters and ids, never an address, label or subject` | planted values |
| AC-5.7 | [manual] initiatives settings with two accounts | |
| AC-6.1 | `tests/mail-view.test.ts` → `AC-6.1 a company with its own mailbox sees only it; address without password sees nothing` | |
| AC-6.2 | `tests/mail-view.test.ts` → `AC-6.2 a company without a mailbox sees only the default account and cannot name another` | no default |
| AC-6.3 | `tests/mail-view.test.ts` → `AC-6.3 the company mailbox is not in the list, not counted, not tested and not read in the background` | |
| AC-7.1 | `tests/mail-settings-store.test.ts` → `AC-7.1 each password is enc: in its own slot keyed by id` | empty value; no secure store |
| AC-7.2 | `tests/mail-settings-store.test.ts` → `AC-7.2 the public view has hasPassword and no password; settings:update cannot set one` | patch with a password; patch replacing the slot map |
| AC-7.3 | `tests/mail-tools.test.ts` → `AC-7.3 a planted password appears nowhere` | login failure, test, tool error, background failure, thread, audit, log |
| AC-7.4 | `tests/mail-settings-store.test.ts` → `AC-7.4 audits secret.set and secret.clear as email:<id>, and settings.update with key names only` | no address or label in the line |
| AC-7.5 | `tests/mail-settings-store.test.ts` → `AC-7.5 a password for an unknown account throws and stores nothing` | |
| AC-7.6 | `tests/mail-accounts.test.ts` → `AC-7.6 the chat may rename or move the default and nothing else` (pure guard; the tool wiring belongs to spec 041 and is `[gap]` until then) | add, remove, host, port, password, address |
| AC-7.7 | covered by the tests of groups 1 to 4, 6, 8 living in `tests/mail-*.test.ts` and by `tests/architecture.test.ts` (no coordinator rule in `shared`, no sideways import) | |
| AC-7.8 | [manual] reading the diff against spec §7.1 | |
| AC-8.1 | `tests/mail-presets.test.ts` → `AC-8.1 each provider fills the servers of 016 and Other fills nothing` and `tests/integrations.test.ts` → `AC-8.1 presets equal emailServersFor` | Hotmail address under Outlook |
| AC-8.2 | `tests/mail-presets.test.ts` → `AC-8.2 the provider is guessed from the domain` | no `@`; unknown domain; mixed case; `me.com`, `mac.com`, `live.es` |
| AC-8.3 | [manual] Settings → Mail, five choices, both languages | |
| AC-8.4 | `tests/mail-presets.test.ts` → `AC-8.4 every provider has password help whose keys exist in es and en` | blank value; Gmail keeps its link; no IMAP/SMTP/TLS/port word in the password block (substring check on both languages) |
| AC-8.5 | `tests/mail-presets.test.ts` → `AC-8.5 servers help keys exist in es and en and the acronyms are explained` | |
| AC-8.6 | `tests/mail-presets.test.ts` → `AC-8.6 every form field has a description key in es and en` | a field added without a key fails |
| AC-8.7 | `tests/mail-presets.test.ts` → `AC-8.7 help after a test depends on the kind`; `tests/mail-tools.test.ts` → `AC-8.7 the test answer carries a kind and never the password` | |
| AC-8.8 | [manual] Settings → Mail after saving a new account | |
| AC-8.9 | [manual] owner review of the help and one real account per provider they own | |

The plan adds no AC without a row. Pure logic pulled out of components lives in `src/shared/mail/` and is tested there; the renderer files have no new logic.

## 7. Security and privacy impact
- **ToolRisk**: unchanged. `email_search`, `email_read` = `read`; `email_send` = `publish`, always asks, no "Always allow", denied in read-only (Constitution V, BR-5). The approval card now shows From before To.
- **Secrets**: one app password per account, each sealed with `safeStorage` in its own slot keyed by id, never in the window, logs, audit, thread, errors, fixtures or prompts. The dedicated channel for a password is separate from `settings:update`. Test fixtures use obviously fake values.
- **Injection**: a mail or page cannot change an account's SMTP server from the chat (Q11, `chatMayChange`); a mail that says "answer from my other account" cannot pick one by itself (Q7, `accountForSend`), and the card shows From.
- **Third parties**: labels and addresses go to the model provider in tool results and approval text; with the mail source on, headers of every complete account go to the heartbeat's provider (035 §7) from more mailboxes. No new third party, no new host, no new port. The presets only fill existing values and the only link is the Gmail one already in the product (BR-16).
- **Docs to update in the same PR** (AC-7.8, T-docs): `docs/security/PRIVACY.md`, `RISKS.md`, `CONTROLS.md`, `docs/context.md` (already has the three new terms), `docs/modules/web-and-mail.md` and `docs/modules/settings.md`, `docs/references/tools.md` and `settings.md`, and the amendments of spec §7.1 (016, 006, 035, 041, 004).

## 8. Rollout
- No flag: the feature is the Mail tab. With one mailbox saved, the person sees the same mailbox as the first account, labelled with its address and marked as default, and nothing else changes (AC-2.1, AC-3.1, AC-4.1).
- The mail source of 035 keeps its own switch, off by default; adding accounts does not turn it on.
- Downgrade is not supported: an older Alma opened on migrated data finds no mailbox (Q8).
- Risk to watch: provider rules change (for example a provider ending app passwords for third-party mail). Because Alma cannot verify them offline, AC-8.9 asks the owner to review the help text and try a real account per provider before `implemented`; fixing wording is a dictionary change only.
