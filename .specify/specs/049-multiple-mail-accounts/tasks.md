# 049 — Tasks

<!--
One task = one failing test, then the minimum code. `implementer` takes one at a time, top to bottom.
Check a box only when the named test passes and `pnpm run check:fast` is green (a task for a `[gap]` criterion says so and has no test yet).
Order: pure rules first (shared), then storage and migration (main), then tools (coordinator), then background mail, then screens (renderer), then docs. Types are added next to the old fields first and the old fields are removed only in T29, so the build stays green in between.
Secrets: fixtures use made-up values; every task that touches a password also asserts it appears nowhere (AC-7.3).
-->

## A. Pure rules in `shared/mail` (Constitution IV: the rule is a tested function, the shell is thin)

- [ ] **T1** (AC-1.3, BR-3) Test `tests/mail-accounts.test.ts` › `AC-1.3 refuses an empty, over-long or repeated label` fails → add types, `MAIL_LABEL_MAX`, `normalizeLabel`, `validateLabel` in `src/shared/mail/accounts.ts`
- [ ] **T2** (AC-1.3, BR-4) Test `AC-1.3 an account missing a server or password is kept but incomplete` fails → `isComplete`
- [ ] **T3** (AC-1.4) Test `AC-1.4 refuses the sixth account and allows it after a removal` fails → `MAIL_ACCOUNT_LIMIT`, `addAccount` (the new account gets the injected id)
- [ ] **T4** (AC-1.8, AC-1.6, BR-2) Tests `AC-1.8 exactly one default` and `AC-1.6 removing the default makes the oldest remaining the default` (incl. last removed, unknown id) fail → `setDefault`, `removeAccount`, first-added-is-default in `addAccount`
- [ ] **T5** (AC-1.5) Test `AC-1.5 editing keeps the id and the other accounts` (rename to a taken label refused) fails → `updateAccount`
- [ ] **T6** (AC-7.6, Q11) Test `AC-7.6 the chat may rename or move the default and nothing else` (add, remove, host, port, password, address refused with the setting named) fails → `chatMayChange`
- [ ] **T7** (AC-2.2, AC-2.7, BR-3) Test `tests/mail-migrate.test.ts` › `AC-2.7 migrateMailbox covers every shape of old settings` and `AC-2.2 address without password is incomplete, no address creates nothing, long address cut to 40` fail → `src/shared/mail/migrate.ts`
- [ ] **T8** (AC-3.6, AC-4.6, Q13) Test `tests/mail-choose.test.ts` › `AC-3.6 unknown or incomplete account lists the usable labels before connecting` (label by case and spaces, by address) fails → matching in `src/shared/mail/choose.ts`
- [ ] **T9** (AC-3.5, AC-3.3, AC-3.9) Tests `AC-3.5 read needs an account when there are several` and the one-account and incomplete-skipped cases fail → `accountsForSearch`, `accountForRead`
- [ ] **T10** (AC-4.2, AC-4.5, Q1, Q7) Tests `AC-4.2 no account uses the default; an incomplete default fails with the labels` and `AC-4.5 a reply without account fails when several exist` fail → `accountForSend`
- [ ] **T11** (AC-3.2, Q6) Test `AC-3.2 merges newest first and applies limit to the merged list` (limit 1 and 50, equal dates) fails → `mergeSearch`
- [ ] **T12** (AC-6.1, AC-6.2, AC-6.3, AC-3.8, Q5) Tests in `tests/mail-view.test.ts` (company with its own mailbox, address without password, no mailbox, offered/not offered) fail → `src/shared/mail/view.ts` (`personalView`, `companyView`, `usable`, `labelsOf`)
- [ ] **T13** (AC-5.1, AC-5.3, AC-5.4, AC-5.5, AC-2.5, Q9, Q10) Tests in `tests/mail-background.test.ts` for the pure plan (`since` per account, new account looks back one interval, markers pruned, follow-up account absent = default, missing or incomplete = cannot) fail → `src/shared/mail/background.ts`

## B. Provider presets and plain-language help (owner requirement of 2026-12-02)

- [ ] **T14** (AC-8.1, BR-14) Test `tests/mail-presets.test.ts` › `AC-8.1 each provider fills the servers of 016 and Other fills nothing` and `tests/integrations.test.ts` › `AC-8.1 presets equal emailServersFor` fail → `mailPresetFor`, `MAIL_PROVIDERS` in `src/shared/mail/presets.ts`, delegating to `emailServersFor`
- [ ] **T15** (AC-8.2) Test `AC-8.2 the provider is guessed from the domain` (no `@`, unknown domain, mixed case, `me.com`, `mac.com`, Hotmail under Outlook) fails → `mailProviderOf`
- [ ] **T16** (AC-8.4, AC-8.5, AC-8.6, BR-15, BR-16) Tests `AC-8.4 every provider has password help whose keys exist in es and en` (no `IMAP`/`SMTP`/`TLS`/`port` word in the password block, Gmail keeps its link, no blank text), `AC-8.5 servers help keys exist in es and en and the acronyms are explained` and `AC-8.6 every form field has a description key in es and en` fail → `mailHelpFor` plus the dictionary entries of spec §6 in `src/shared/i18n/es/` and `en/` (first-pass wording written plainly; the owner reviews it in T36)
- [ ] **T17** (AC-8.7) Test `AC-8.7 help after a test depends on the kind` fails → `mailHelpAfterTest`

## C. Settings storage, migration and secrets (`main`)

- [ ] **T18** (AC-7.1, BR-1) Add to `Settings`, `PublicSettings` and defaults `mailAccounts`, `mailDefaultId`, `mailSecrets`, `mailMigrated` next to the old fields; add `SecretProviderId` handling for per-account slots. Test `tests/mail-settings-store.test.ts` › `AC-7.1 each password is enc: in its own slot keyed by id` (empty value, no secure store) fails → seal and open `mailSecrets` in `src/main/settings.ts`
- [ ] **T19** (AC-2.1, AC-2.3, AC-2.4, AC-2.6, Q8, BR-8) Tests `AC-2.1 the saved mailbox becomes the first, default account with its password intact` (fixture = a settings file saved by the previous version), `AC-2.3 does not run twice and a removed account does not come back`, `AC-2.4 without a secure store the password is not written in clear`, `AC-2.6 after the marker the old keys are dropped and never read` fail → load migration in `settings.ts` using `migrateMailbox`
- [ ] **T20** (AC-7.2) Test `AC-7.2 the public view has hasPassword and no password; settings:update cannot set one` (patch with a password, patch replacing the slot map) fails → public view and the ignore rule in `settings.ts`
- [ ] **T21** (AC-1.2, AC-1.5, AC-1.6, AC-7.5) Tests `AC-1.2 saves an account, seals its password in its own slot and exposes only hasPassword`, `AC-1.5 an edit keeps the password unless a new one is set`, `AC-1.6 a removed account's secret leaves memory and the file`, `AC-7.5 a password for an unknown account throws and stores nothing` fail → store methods `saveMailAccount`, `removeMailAccount`, `setMailDefault`, `setMailPassword` (ids from `crypto.randomUUID`, injected)
- [ ] **T22** (AC-7.4) Test `AC-7.4 audits secret.set and secret.clear as email:<id>, and settings.update with key names only` (no address, no label in the line) fails → channels `mail:saveAccount`, `mail:removeAccount`, `mail:setDefault`, `mail:setPassword` in `src/main/index.ts`, `src/preload/index.ts`, `src/shared/desktop-api.ts`

## D. Tools in the coordinator

- [ ] **T23** (AC-3.1, AC-4.1, BR-9) Characterization first: test `tests/mail-tools.test.ts` › `AC-3.1 one account behaves as before and tags the label` and `AC-4.1 one account sends as before` against a fake `MailGateway` fail (no seam yet) → extract `MailGateway` and its real implementation from `withMailbox` in `src/coordinator/tools/email.ts`; the tools receive the view through `ToolContext`; the label appears in result headers
- [ ] **T24** (AC-3.2, AC-3.3, AC-3.4, AC-3.7, AC-3.9, BR-10) Tests `AC-3.2 searches every complete account`, `AC-3.3 searches only the named account`, `AC-3.4 one failing account is reported and the others still answer` (all fail; planted password), `AC-3.7 each account is searched in its own way`, `AC-3.9 incomplete accounts are skipped without being failures` fail → `email_search` over the accounts chosen by T9, parallel with a per-account timeout bound
- [ ] **T25** (AC-3.5, AC-3.6) Test `tests/mail-tools.test.ts` › `AC-3.5 read fails with the labels when several accounts and none named` (gateway never called on a bad account) fails → `email_read` `account`
- [ ] **T26** (AC-4.2 to AC-4.8, AC-7.3, BR-5) Tests `AC-4.3 sends through the named account's server and password`, `AC-4.4 the approval preview starts with From label and address` (pure preview builder, exported), `AC-4.5 headers carry In-Reply-To and References`, `AC-4.7 email_send keeps risk publish`, `AC-4.8 a rejected send names the account label and closes the transport`, `AC-7.3 a planted password appears nowhere` fail → `email_send` `account`, the From line in the preview (`preview.from`)
- [ ] **T27** (AC-3.8, AC-6.1, AC-6.2, AC-6.3) Tests `AC-3.8 fails not-configured when the last account goes mid-run` and the wiring cases of the company view fail → `agent.ts` offers the tools from `usable(view)`; `companySettings` in `src/coordinator/index.ts` builds `personalView` or `companyView`
- [ ] **T28** (AC-1.7, AC-8.7) Test `AC-1.7 tests only the chosen account and reports login, connect or ok` (and the answer carries a kind and never the password) fails → `email.test` with `accountId` and `{ ok, kind, text }`
- [ ] **T29** Remove the old fields (Q8, AC-2.6): `Settings.email`, `providers.email`, the `email` secret provider, the old `EmailTab` reads; typecheck drives the list of call sites. No new logic; the existing tests of T18 to T28 stay green and `tests/architecture.test.ts` still passes

## E. Background mail (spec 035)

- [ ] **T30** (AC-5.1, AC-5.2, AC-5.3, AC-5.6) Tests `AC-5.1 lists headers per account since its own last check, tagged, as untrusted data`, `AC-5.2 a failing account is retried at the next check and the others are listed`, `AC-5.3 a new account looks back one interval and a removed one loses its marker`, `AC-5.6 logs and audit carry counters and ids, never an address, label or subject` fail → `initiative/store.ts` per-account markers (tolerant of the old shape, the old marker moves to the migrated account) and `initiative/sources.ts`
- [ ] **T31** (AC-5.4, AC-5.5, AC-2.5, AC-1.5, BR-11) Tests `AC-5.4 a follow-up reads only the account that sent the mail`, `AC-5.5 a follow-up whose account is gone ends as cannot, told once, no fallback`, `AC-2.5 a follow-up without an account id uses the default account`, `AC-1.5 a rename does not break a follow-up` fail → `MailTarget.accountId` in `src/shared/followup/model.ts`, `followup/readers.ts`, `followup/service.ts`, and the follow-up creation records the sending account

## F. Screens (renderer: typecheck + lint + a manual run with the `run` skill; no new logic here)

- [ ] **T32** (AC-1.1, AC-1.9, AC-1.4, AC-1.6) Mail tab as the account list, reusing the existing classes of the Mail tab and of the company accounts list (`card`, `row`, `field`, `badge ok`/`warn`, `ghost`, `primary small`, `muted small`) and the `umbra-ui` states (hover = focus, 44 px targets, focus ring, Lucide `Icon` md for add and remove); default marker, "incomplete" badge, limit message, remove with confirmation. Manual walk with two accounts in both languages
- [ ] **T33** (AC-8.3, AC-8.4, AC-8.5, AC-8.6, AC-8.8, AC-1.2, AC-1.3) New `src/renderer/src/components/MailAccountForm.tsx`: provider picker first (the five `mail.provider.*` choices as the `umbra-ui` `RadioGroup`/`Select` pattern the file already uses), preselected from the typed address; account name, address, password with its one-line descriptions; closed "Servers" section (open for Other) with the `fields` and `servers` help; the password help block shown beside the password; save calls `mail:saveAccount` then `mail:setPassword`; after saving a one-sentence pointer to "Probar". Every text comes from `mailHelpFor`; no hex colors, no new component. Manual walk with the five providers in both languages
- [ ] **T34** (AC-1.7, AC-8.7) "Probar" per account in the list and form; the help from `mailHelpAfterTest` appears next to the error for `login` and `connect`; nothing is shown for `ok` beyond the success line. Manual walk with a wrong password and with the network off
- [ ] **T35** (AC-4.4, AC-5.7) From line on the `email_send` approval card (`ToolCard.tsx`) and the line in the initiatives settings that lists which accounts the mail source reads. Manual walk

## G. Docs and closure

- [ ] **T36** (AC-8.9, AC-7.8) Owner review: read the `es` and `en` help of the four providers and connect one real account per provider the owner has; correct the wording in `src/shared/i18n/{es,en}/` where a provider's steps differ (dictionary change only, keep T16 green). Report which providers were tried
- [ ] **T37** (AC-7.8, Constitution V) Update `docs/security/PRIVACY.md`, `RISKS.md`, `CONTROLS.md`, `docs/context.md` if the terms changed, `docs/modules/web-and-mail.md` and `settings.md`, `docs/references/tools.md` and `settings.md`, and amend the specs of spec §7.1 (016, 006, 035, 041, 004) with a dated note each
- [ ] **T38** Close-out: replace the `[manual]`/`[gap]` tags and `Test:` citations in spec §5 as the tests land (`[gap]` only for the 041 tool wiring of AC-7.6), tick the spec README row, set `status: implemented` only when `pnpm run check` is green and `tester` and `quality-checker` have no open findings
