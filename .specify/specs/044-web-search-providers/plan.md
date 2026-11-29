# 044 — Plan

<!-- Spec 044 is `ready` (every question decided by the owner on 2026-11-28, recommended options; Q1 and Q3: Tavily, then Exa, then Brave (optional), then the keyless engines). Contracts and signatures only; no logic. AC-x.y, BR-n and Qn are the spec's. -->

## 1. Approach
`web_search` becomes an ordered chain of steps: the keyed providers the person configured (Tavily, then Exa, then Brave), the opt-in provider-native steps, then the three keyless engines that `src/coordinator/tools/web.ts` already tries (DuckDuckGo html, DuckDuckGo lite, Bing, each resting 30 minutes after a block; that fix is done and stays as it is). Every decision is a pure function in `shared/search` (the order, what a failure is, which failures rest and for how long, the language and country mapping, the monthly cap arithmetic, the time budget). The coordinator holds the I/O: one module per keyed provider (a request builder and a strict parser, behind one `Step` interface), one `native.ts` for the two provider-native steps, a `chain.ts` that runs the steps, and a small `SearchState` for the rests and the rejected keys. `web.ts` keeps the tool definition, its name, `risk: 'read'`, schema and the keyless engines; it builds the step list and calls the chain (so the chain never imports `web.ts`: no import cycle).

Rejected: (a) one big `if/else` in `web.ts` per provider (Constitution IV asks for a strategy); (b) a search SDK per vendor (new dependencies; each request is one `fetch` and the repo already has the OpenAI and Anthropic SDKs); (c) letting the chat model call a provider's native search directly (BR-4, spec §3 Out); (d) folding the existing keyless `pausedUntil` map into the new state (it works, has tests and exports used by `tests/web.test.ts`; `resetEnginePauses` will also reset the new state). No ADR: nothing hard to reverse (no storage format, no new dependency, no packager); the Vercel native step may need a dependency, which is a stop-and-ask in T2 (an ADR if the owner agrees).

## 2. Layers touched
| Layer | Files (new / changed) | Why it lives there |
|---|---|---|
| shared | NEW `src/shared/search/rules.ts` (providers, step order, failure kinds, rests, locale, timeouts, cap arithmetic); NEW `src/shared/search/settings.ts` (`SearchSettings`, sanitize, accept); `src/shared/types.ts` (`ProviderSecrets` gains `tavily`, `exa`, `brave`; `PublicSettings.providers` gains the three flags; `Settings.search`; new request `search.test`); `src/shared/defaults.ts` (empty slots, default `search`); `src/shared/i18n/{es,en}/tools.ts` (`tool.web.*`), NEW `search.ts` dictionary in both languages for `settings.search.*` (registered like `dream.ts`) | rules used by `main`, `coordinator` and `renderer` |
| coordinator | NEW `src/coordinator/tools/search/{text,tavily,exa,brave,native,chain,state,spend,types}.ts`; `src/coordinator/tools/web.ts` (step list, uses the chain; `decodeEntities`, `stripTags` and `SearchResult` move to `search/text.ts` and are re-exported); `src/coordinator/tools/types.ts` (`ToolContext.search?`); `src/coordinator/agent.ts` (passes it through); `src/coordinator/index.ts` (builds the `SearchHost`, answers `search.test`); `src/coordinator/notices.ts` (`searchKeyNotice`); `src/coordinator/company/engine.ts` (`recordSpendUsd`); `src/coordinator/tools/shell.ts` (`APP_SECRET_ENV`) | I/O and the tool |
| main | `src/main/settings.ts` (load, seal, `getPublic`, `update`: the three slots and the `search` section); `src/main/index.ts` (the `settings:setApiKey` allow-list) | sealing with `safeStorage` and settings on disk |
| renderer | `src/renderer/src/components/SettingsDialog.tsx` (`ModelProviderId` excludes the three slots; a `SearchCard` at the end of `ProvidersTab`) | display and asking only |

New arrows: `renderer → shared/search/*` (allowed); `coordinator/tools/search/* → shared/search/*`, `shared/company` (`monthKey`), `shared/attach/readers` (`hasKey`) (allowed); `web.ts → search/chain`, `search/<provider>` (one direction; `search/*` never imports `web.ts`). `electron` stays in `main/` and `coordinator/index.ts`. The network call stays in the coordinator; the renderer never reaches a provider.

## 3. Contracts
Signatures only. Names are fixed here so tasks and tests agree.

```ts
// src/shared/search/rules.ts
export const KEYED_PROVIDERS = ['tavily', 'exa', 'brave'] as const              // the secret slots (Q14) and the chain order (Q3)
export type KeyedProvider = (typeof KEYED_PROVIDERS)[number]
export type NativeProvider = 'anthropic' | 'vercel'
export type StepId = KeyedProvider | `native-${NativeProvider}` | 'duckduckgo' | 'duckduckgo-lite' | 'bing'
export interface ChainConfig { keys: Record<KeyedProvider, boolean>; nativeEnabled: boolean; nativeKeys: Record<NativeProvider, boolean> }
export function planSteps(config: ChainConfig): StepId[]                          // tavily, exa, brave, native-anthropic, native-vercel, duckduckgo, duckduckgo-lite, bing; unconfigured skipped

export type FailureKind = 'rejected' | 'quota' | 'server' | 'timeout' | 'offline' | 'malformed' | 'blocked'
export function failureKind(observed: { status?: number; threw?: 'timeout' | 'network'; malformed?: boolean; blocked?: boolean; apiError?: string }): FailureKind
export type Rest = 'none' | 'until-replaced' | 'cooldown'
export function restFor(kind: FailureKind): Rest                                  // rejected: until-replaced; quota, server, blocked: cooldown; the rest: none
export const REST_MS = 30 * 60_000                                                // the same 30 minutes as ENGINE_PAUSE_MS (Q15)

export function searchLocale(language: Language): { lang: 'es' | 'en'; country: 'AR' | 'US' }   // Q11
export const STEP_TIMEOUT_MS = 20_000                                             // 016 BR-4
export const FAST_TIMEOUT_MS = 5_000                                              // later steps after one that got no HTTP answer (AC-2.7)
export function stepTimeoutMs(sawNoAnswer: boolean): number

export const NATIVE_CAP_DEFAULT = 2                                               // USD per month (Q5)
export interface SearchSpend { month: string; usd: number }
export function spentThisMonth(state: SearchSpend | null, month: string): number
export function addSpend(state: SearchSpend | null, month: string, usd: number): SearchSpend
export function capReached(spentUsd: number, capUsd: number): boolean

// src/shared/search/settings.ts
export interface SearchSettings { native: { enabled: boolean; capUsd: number } }  // default { enabled: false, capUsd: 2 } (Q4, Q5)
export function sanitizeSearchSettings(stored: unknown): SearchSettings
export function acceptSearchPatch(previous: SearchSettings, patch: unknown): SearchSettings

// src/shared/types.ts
ProviderSecrets: tavily: { apiKey: string }; exa: { apiKey: string }; brave: { apiKey: string }   // SecretProviderId follows
PublicSettings['providers']: tavily | exa | brave: { hasKey: boolean; fromEnv: boolean }           // fromEnv always false: no environment variable is read
Settings: search: SearchSettings
RequestEnvelope: { method: 'search.test'; provider: KeyedProvider }  -> SearchTestResult
export interface SearchTestResult { ok: boolean; kind?: FailureKind }

// src/coordinator/tools/search/types.ts
export interface SearchResult { title: string; url: string; snippet: string }     // moved from web.ts, re-exported there
export type StepResult =
  | { kind: 'results'; results: SearchResult[] }
  | { kind: 'empty' }                                                              // an honest empty answer
  | { kind: 'failed'; failure: FailureKind; status?: number }
export interface Step {
  id: StepId
  label: string                                                                    // 'Tavily', 'DuckDuckGo' ... shown in the provider line and in failure causes
  paid: boolean                                                                    // true only for the native steps (cap and spend apply)
  emptyEndsChain: boolean                                                          // true for keyed and native steps (AC-2.3); false for the keyless engines (their existing loop, AC-2.8)
  run(query: string, options: { max: number; language: Language; signal: AbortSignal; timeoutMs: number }): Promise<StepResult>
}
export interface SearchHost {                                                      // ToolContext.search, optional: tests and old callers pass none
  state: SearchState
  spend: { read(month: string): number; add(month: string, usd: number): void }
  keyRejected(provider: KeyedProvider): void                                       // the desktop notice, once per transition to rejected (AC-2.5)
}
export interface ChainOutcome =
  | { kind: 'results'; step: Step; results: SearchResult[]; paidUsd: number }
  | { kind: 'empty' }
  | { kind: 'allFailed'; tried: { label: string; cause: string }[]; keyStored: boolean }
export function runChain(steps: Step[], query: string, options: { max: number; language: Language; signal: AbortSignal }, host: SearchHost | undefined): Promise<ChainOutcome>

// src/coordinator/tools/search/state.ts
export class SearchState { constructor(now?: () => number)
  resting(id: StepId, key: string): boolean                  // rejected with this very key, or cooldown not over
  mark(id: StepId, key: string, kind: FailureKind): 'rejected-now' | 'rested' | 'none'   // 'rejected-now' = first rejection of this key (triggers the notice)
  clear(id: StepId): void                                    // a retest that worked, or a replaced key
  reset(): void }

// src/coordinator/tools/search/{tavily,exa,brave}.ts, each:
export function request(query: string, options: { max: number; language: Language }, key: string): { url: string; init: RequestInit }
export function parse(json: unknown, max: number): SearchResult[]    // throws on a missing results array (malformed, AC-1.6); drops non-http(s) and URL-less items, strips and decodes (AC-1.4, AC-1.5)
export const step: (key: string) => Step

// src/coordinator/tools/search/spend.ts
export class SearchSpendStore { constructor(file: string)       // <dataDir>/search-spend.json, one month at a time
  read(month: string): number; add(month: string, usd: number): void }

// src/coordinator/tools/types.ts
ToolContext.search?: SearchHost

// src/coordinator/notices.ts
export function searchKeyNotice(language: Language, provider: KeyedProvider): Notice

// src/coordinator/company/engine.ts
recordSpendUsd(company: Company, memberId: string, usd: number): void   // same warnings as recordUsage, a flat amount instead of tokens (Q9)
```

`web_search` itself does not change its name, `risk: 'read'`, `standalone: true`, input schema or description (BR-1). Its output stays `tool.web.results` plus one provider line (see below).

**Decisions the spec leaves to the plan** (each is plumbing; none is a business rule):
- **Order inside the native group.** Anthropic first, then Vercel (the spec lists them in that order). Default; open item 5.
- **The time budget (AC-2.7, "exact budget in plan").** Each step uses `STEP_TIMEOUT_MS` (20 s, 016 BR-4) until one step ends with no HTTP answer (a timeout or a network error); every later step then uses `FAST_TIMEOUT_MS` (5 s). A step that answers with an HTTP status (401, 429, 5xx, a block page) costs only its own round trip and does not shorten the next one. Worst case with every step silent: 20 s + 7 x 5 s = 55 s; offline, DNS failures return at once, so the message comes back in about a second. The number 5 is the planner's; open item 6.
- **Empty answers.** A keyed or native step that answers "no results" ends the chain with `tool.web.noResults` (AC-2.3, Q16). The three keyless engines keep their existing loop, where an honest empty from one engine lets the next engine try and `noResults` is returned only at the end (that is today's tested behavior, AC-2.8). The `Step.emptyEndsChain` flag carries the difference.
- **What each failure does (Q12, Q15).** `restFor`: 401 or 403 = `rejected` (rests until the key is replaced or retested, with a one-time desktop notice for keyed providers only); 429 or the provider's quota error = `quota`, and 5xx = `server`: both rest 30 minutes (Q15), then are tried again at the next search, which is the "retried" of Q12 for a 429 (see open item 3); a block page = `blocked` (30 minutes, as the keyless engines already do); timeout, network error and malformed output rest nothing. A rejected provider-native step (the Anthropic or Vercel key is also the chat key) rests like a quota failure and sends no notice (the notice is for the search keys).
- **The provider line (AC-1.3, Q8, Q13).** Every answer, keyed, native or keyless, ends with one line `tool.web.via` ("Results from {provider}."), and Brave's also with `tool.web.braveAttribution` ("Results by Brave Search", Q8's recommended wording, to be confirmed against Brave's terms in T2). It is part of the result text, so the tool card shows it in the expanded result (see open item 7).
- **The failure message (AC-2.4).** A `ToolError` carries one key, so there are two: `tool.web.allFailed` ({tried}) when at least one key is stored, and `tool.web.addKeyHint` ({tried}) when none is: its text is the same message plus the advice to add a Tavily or Exa key in Settings → Providers. `tried` is a list like `Tavily: 401, DuckDuckGo: blocked, Bing: timeout` made of language-neutral tokens (an HTTP status, `blocked`, `timeout`, `offline`, `bad response`), so it reads the same under either language of the card. With no key stored and every keyless engine blocked this replaces today's `tool.web.captcha` message (016 AC-1.5 is amended by spec §7); the old key stays in the dictionary because `tool.web.captcha` is still correct text for results stored by older versions.
- **The test button (AC-3.2, AC-3.4).** "Probar" tests the key that is already saved (the renderer never sends a key to the coordinator), so it is disabled until a key is saved. It runs one query through the same provider code, ignoring and then updating the rests: a pass clears a rejection, a 401 or 403 records it.
- **Native spend accounting (Q5, Q9).** The cap is read before a paid step (`capReached`) and the cost added after it succeeds, in `<dataDir>/search-spend.json` (one month at a time, new month = zero). A company agent's paid search also adds the same amount to the company budget through `ctx.company.engine.recordSpendUsd`. The price per search and the model of the Anthropic side request come from T2 (open items 4 and 8).
- **Region (Q11).** Brave: `search_lang` and `country` from `searchLocale`; Tavily: its `country` only if T2 confirms the parameter and its accepted values for the basic search; Exa: none.
- **Secrets in memory.** `SearchState` keeps the rejected key string in memory only (as `images.ts` keeps its cache key), compared on each search so replacing the key retries it at once (AC-2.5). Nothing about it is written to disk.

**Dictionary keys** (es and en, same keys in both; Spanish rioplatense; proposed copy, the implementer keeps the meaning). Tool keys in `tools.ts`:

| Key | es | en |
|---|---|---|
| `tool.web.via` | Resultados de {provider}. | Results from {provider}. |
| `tool.web.braveAttribution` | Resultados de Brave Search. | Results by Brave Search. |
| `tool.web.allFailed` | Ninguna búsqueda respondió ({tried}). | No search answered ({tried}). |
| `tool.web.addKeyHint` | Ninguna búsqueda respondió ({tried}). Agregá una key de Tavily o Exa en Configuración → Proveedores y la búsqueda dejará de depender de una página que bloquea robots. | No search answered ({tried}). Add a Tavily or Exa key in Settings → Providers so search no longer depends on a page that blocks bots. |
| `tool.web.capReached` | Se alcanzó el tope mensual de búsquedas pagas; se usó la siguiente opción. | The monthly cap for paid search was reached; the next option was used. |

Settings keys in the new `search.ts` dictionary:

| Key | es | en |
|---|---|---|
| `settings.search.title` | Búsqueda web | Web search |
| `settings.search.about` | Alma busca primero con tu key (Tavily, Exa o Brave) y, si falla, sigue con la siguiente opción hasta llegar a los buscadores sin key. | Alma searches with your key first (Tavily, Exa or Brave) and, if it fails, moves to the next option until the keyless engines. |
| `settings.search.provider` | Servicio | Service |
| `settings.search.getKey` | Conseguir una key | Get a key |
| `settings.search.test` | Probar | Test |
| `settings.search.test.ok` | La key funciona. | The key works. |
| `settings.search.test.rejected` | El servicio rechazó la key. | The service rejected the key. |
| `settings.search.test.quota` | La key funciona pero no tiene cuota ahora. | The key is valid but has no quota right now. |
| `settings.search.test.offline` | No se pudo conectar. | Could not connect. |
| `settings.search.test.error` | El servicio dio un error. | The service returned an error. |
| `settings.search.keyRejected` | Tu key de {provider} fue rechazada: la búsqueda usa la siguiente opción hasta que la cambies o la pruebes de nuevo. | Your {provider} key was rejected: search uses the next option until you replace it or test it again. |
| `settings.search.native` | Usar la búsqueda del proveedor de modelos | Use the model provider's own search |
| `settings.search.nativeHint` | Es de pago ({price}). Usa tu key de Anthropic o de Vercel. | It is paid ({price}). It uses your Anthropic or Vercel key. |
| `settings.search.cap` | Tope mensual (USD) | Monthly cap (USD) |
| `settings.search.capInvalid` | Poné un monto mayor que cero. | Enter an amount above zero. |

Notice for a rejected key: title `settings.search.title`, body `settings.search.keyRejected`, built by `searchKeyNotice`. The `{price}` text comes from T2 (it is the vendor's figure, rechecked there) and is a parameter, never hard-coded in the dictionary.

**UI components named (BR for the UI of AC-3.2).** `console-ui` and `umbra-ui` are loaded for the UI task. The section is one `card` at the end of `ProvidersTab`, built only from classes the file already uses in `ProviderCard`: `card`, `row`, `row space`, `grow`, `field`, `muted small`, `badge ok` / `badge warn` (key saved or not), a native `select` for the service, `input type="password"` for the key, `primary` Save, `ghost` Delete, `ghost small` Test, `text-danger small` and `text-ok small` for the verdict, `check touch-target` for the native-search switch (as the Dream switch), `input type="number"` with `touch-target` for the cap (as the Dream cap), a plain `a` with `target="_blank" rel="noreferrer"` for the key page (as the Mail tab). No new class, color, spacing or component; the focus halo and sounds come from `umbra/plain-app.css` and the global delegation.

## 4. Data and persistence
- `settings.json` gains `search: { native: { enabled, capUsd } }` and the three sealed slots under `providers` (`tavily`, `exa`, `brave`), written by `SettingsStore.save` with `encrypt` like the others. Nothing else on disk in `settings.json`.
- NEW `<dataDir>/search-spend.json` (coordinator): `{ month: 'YYYY-MM', usd }`, written by `SearchSpendStore` with a temp file and rename, like the company store. Not a setting, not a secret; it holds no query. Listed in `docs/references/data.md` and in the personal-data export decision (open item 9).
- Files written by older versions have no `search` and no three slots: the loader gives the defaults (native off, cap 2, empty keys). Older versions reading a newer file ignore them (an unknown slot is simply not read).
- `getPublic` exposes only `hasKey` for each slot, never the key (AC-3.1). `settings:setApiKey` accepts the three new slot names.

## 5. Dependency injection
- `runChain` receives the `Step` list, the language, the signal and the optional `SearchHost`; steps receive `fetch` through the global (tests stub `fetch` like `tests/web.test.ts` does) and the key as an argument, never from a module.
- `SearchState` takes `now` (tests pass a fake clock or use fake timers); `SearchSpendStore` takes its file path (a temp folder per test).
- The native Anthropic step receives its client from the same factory the provider uses (`getProvider`/the SDK constructor with the stored key or `ANTHROPIC_API_KEY`); tests `vi.mock` the SDK module with a fake `messages.create`, as `tests/providers.test.ts` does for providers. `hasKey` comes from `shared/attach/readers` with `process.env` passed in.
- `web.ts` keeps `ctx.settings` optional-safe: the existing tests call the tool with a context that has only a `signal`, so every read of keys goes through `ctx.settings?.providers?.…` and a missing value means "not configured" (AC-2.8).
- The notice reaches the desktop through `SearchHost.keyRejected`, built in `coordinator/index.ts` with `toParent({ type: 'notify', … })` (the existing path of the dream and the reminders); tests pass a spy.

## 6. Test strategy
Test titles start with the AC id and `(044)`, e.g. `AC-2.2 (044) …`, because the ids repeat across specs. New files: `tests/search-rules.test.ts` (shared rules and dictionary), `tests/search-providers.test.ts` (request builders and parsers, recorded fixtures), `tests/search-chain.test.ts` (the chain through `webSearchTool.run` with `fetch` stubbed), `tests/search-native.test.ts` (native steps, cap, spend, company budget), `tests/search-settings-store.test.ts` (`SettingsStore`, sealing), `tests/search-test-request.test.ts` (the Probar path). Existing `tests/web.test.ts` keeps its cases (AC-2.8) except the one changed in T13 (below).

| AC | Test file → name | Adversarial cases |
|---|---|---|
| AC-1.1 | `search-providers` → `AC-1.1 (044) Brave request: GET, count, search_lang and country from the language, X-Subscription-Token; web.results mapped to the list` | `es` and `en`; `max_results` 1 and 10; no `web` key; empty `results` |
| AC-1.2 | `search-providers` → `AC-1.2 (044) Tavily request: POST, Bearer, query, max_results, basic depth, no answer requested; results mapped` | key in the header only, never in the body or URL; `content` missing |
| AC-1.3 | `search-chain` → `AC-1.3 (044) every provider's answer is tool.web.results plus the via line, and Brave adds its attribution` | each of the three keyed providers, a native step and a keyless engine; the label of the step that answered, not of the first tried |
| AC-1.4 | `search-providers` → `AC-1.4 (044) entities and tags in titles and snippets are decoded and stripped` | `&amp;`, `&#233;`, `<b>`, nested tags; per provider |
| AC-1.5 | `search-providers` → `AC-1.5 (044) only the first max_results are kept; results with no URL or a non-http(s) URL are dropped` | `javascript:`, `file:`, empty string, missing `url` |
| AC-1.6 | `search-providers` → `AC-1.6 (044) a missing results array or invalid JSON is a malformed failure, not "no results"` | `{}`, `null`, a string, truncated JSON; per provider |
| AC-1.7 | `search-providers` → `AC-1.7 (044) Exa request: key header, query, max_results, short highlights only; results mapped` (shape as confirmed in T2) | no `contents.text` in the body (cost); `highlights` empty or missing |
| AC-2.1 | `search-rules` → `AC-2.1 (044) planSteps order` (table over key and native combinations); `search-chain` → `AC-2.1 (044) the steps run in that order` | only Exa; only Brave; none; native on without a key; Brave and Tavily both |
| AC-2.2 | `search-chain` → `AC-2.2 (044) 401, 403, 429, 5xx, timeout, malformed and a block each move to the next step, and the result names the one that answered`; `search-rules` → `failureKind` table | each status; `apiError` with HTTP 200; the next step answers |
| AC-2.3 | `search-chain` → `AC-2.3 (044) a keyed or native empty answer ends the chain with noResults; a keyless empty still lets the next engine try` | Tavily empty with DuckDuckGo available (never called); DuckDuckGo html empty then lite answers |
| AC-2.4 | `search-chain` → `AC-2.4 (044) every step failing is allFailed listing each cause, and addKeyHint when no key is stored` | one key stored vs none; the neutral cause tokens; a Spanish-language run |
| AC-2.5 | `search-chain` → `AC-2.5 (044) a 401 or 403 key is skipped until replaced or retested and the desktop is told once`; `search-chain` → `AC-2.5 (044) searchKeyNotice in both languages` | the same key twice (one notice); a new key tries again; a 429 is not "rejected"; the notice spy never receives the key |
| AC-2.6 | `search-chain` → `AC-2.6 (044) a cancel aborts the request in flight and no further step runs` | abort before the first step; abort during the second; the error is the abort, not allFailed |
| AC-2.7 | `search-chain` → `AC-2.7 (044) offline fails fast, and one silent step shortens the next ones to 5 s`; `search-rules` → `AC-2.7 (044) stepTimeoutMs` | fake timers: first step silent 20 s, the others 5 s each; connection refused is instant |
| AC-2.8 | existing `tests/web.test.ts` cases, run unchanged, plus `search-chain` → `AC-2.8 (044) with no key and native off the call order and results equal the keyless path` | `ctx` with only a `signal`; `ctx.settings` undefined; settings with empty keys |
| AC-3.1 | `search-settings-store` → `AC-3.1 (044) the three keys are sealed on disk, getPublic shows only hasKey, and no log or audit line carries a key` | encryption available (fake `safeStorage`) and unavailable; plaintext absent from the file; `getPublic` JSON has no key |
| AC-3.2 | [manual] the Búsqueda web section (T26) | — |
| AC-3.3 | `search-settings-store` → `AC-3.3 (044) a key with surrounding whitespace is trimmed and an empty save does not overwrite a stored one` (the second half is the renderer's disabled Save: [manual]) | tabs, newlines, only spaces |
| AC-3.4 | `search-test-request` → `AC-3.4 (044) Probar with a rejected key reports rejected, records it and stores nothing new` | 401 and 403; a working key clears the rejection; no key saved |
| AC-3.5 | `web` → `AC-3.5 (044) commandEnv strips the search key variable names too` | `TAVILY_API_KEY`, `EXA_API_KEY`, `BRAVE_API_KEY` in any case |
| AC-4.1 | `search-native` → `AC-4.1 (044) the Anthropic step makes one separate Messages request with the web_search server tool and max_uses 1; the conversation's own request is not touched` (shape as confirmed in T2) | fake SDK records exactly one `create`; mapped `web_search_result` items; no Anthropic key |
| AC-4.2 | `search-native` → `AC-4.2 (044) the Vercel step calls the gateway's perplexity search and maps its results` (only if T2 finds it reachable without a new dependency; otherwise `[gap]`) | no Vercel key |
| AC-4.3 | `search-chain` → `AC-4.3 (044) native off (the default) tries no native step and sends no request to the model provider for search` | native off with both keys present |
| AC-4.4 | `search-native` → `AC-4.4 (044) an error object inside an HTTP 200 is a step failure` | each error code T2 lists |
| AC-4.5 | `search-native` → `AC-4.5 (044) at the monthly cap the paid step is skipped with the capReached note; a new month starts at zero; a company agent's search also lands in the company budget`; `search-rules` → cap arithmetic | cap exactly reached; spend file missing, corrupt, from last month; company agent vs none |

BR-1 is covered by the existing tool tests plus a schema/description pin in `search-chain`; BR-2 by AC-3.1, AC-3.5 and a test that no result, error text, log line or audit detail contains the key (`search-chain` → `BR-2 (044)`); BR-3 by AC-2.1 (keyless always last); BR-4 by AC-4.1 (the conversation's request is not touched); BR-5 by AC-2.2 and AC-2.4.

Pure logic extracted from UI: the Settings section only calls `window.desktop.settings.setApiKey`, `settings.update` and `request({ method: 'search.test' })`; every rule it shows (order, failures, cap, defaults) is in `shared/search` and tested above.

### 6b. Existing tests that must change (none weakened)
| # | File | Change | Why it is not a weakening |
|---|---|---|---|
| E1 | `tests/web.test.ts` › `says it is blocked only when every engine is, and says "no results" when one really answered empty` | the all-blocked case now throws `tool.web.addKeyHint` instead of `tool.web.captcha` (no key stored): the regex checks the new text and still demands that the cause says `blocked` | spec §7 amends 016 AC-1.5 and AC-2.4 asks for this message; the "no results when one answered empty" half is unchanged |
| E2 | tests that build a whole `Settings` or `ProviderSecrets` literal | spread `defaultSettings()` for `providers` and `search` (the compiler lists them) | type shape only |
| E3 | `tests/web.test.ts` › `keeps the provider keys out of commands the model runs` | stays as is; the new names are a new test (AC-3.5) | the old assertion is untouched |

## 7. Security and privacy impact
- **No new tool, no `ToolRisk` change** (BR-1): `web_search` stays `read`, `standalone`. Nothing new acts outward on the person's behalf.
- **New third parties receive the search query** (the model writes it and it can carry private context from the conversation, as with DuckDuckGo today): Tavily (US), Exa (US), Brave (US, optional) when their key is set; Anthropic or Vercel/Perplexity only when the native switch is on. Update in the same PR: `docs/security/PRIVACY.md` (processor table and the web-search paragraph, with the retention and training terms T2 finds on each vendor's page; do not state a vendor term the page does not state), `docs/security/CONTROLS.md` §2 (three new secret slots, sealed, never in env, logs, audit, errors, prompts or tool results; the cap and the notice), `docs/security/RISKS.md` (a leaked search key spends the person's credit; Brave needs a card on file), `docs/modules/security.md`, `docs/modules/web-and-mail.md` (the chain), `docs/references/{settings,ipc-messages,limits,tools,data}.md`, `docs/context.md` (**Secret slot** list and a term for the chain).
- **Secrets:** the three keys are sealed by `SettingsStore.save`; `getPublic` returns flags only; `settings:setApiKey` audits the slot name, never the value (existing line). Keys appear only in the request header or body of their own provider; error texts and `tried` causes carry a status or a neutral word, never a response body or a URL with a key. The rejected key string lives in coordinator memory only. `commandEnv` strips the three conventional variable names too (defence in depth: the app does not export them).
- **Private hosts:** the provider hosts are fixed constants, so the private-host check does not apply to them (016 AC-3.6, amended); `fetch_url` and its checks are unchanged.
- **Cost:** paid steps are opt-in, capped monthly and counted (Q4, Q5, Q9); the free keyed providers have only their own quotas.

## 8. Rollout
- No flag beyond the settings themselves: with no key and native off (the default) behavior is today's keyless chain (AC-2.8). Adding a key in Settings → Providers → Web search switches the first step on; deleting it switches it off. Native search is a separate switch, off by default.
- First run after update: nothing changes until a key is saved. The failure message for a no-key all-failed search now says how to fix it.
- Restart the app after the coordinator changes (the coordinator is a `utilityProcess`).
- Re-check every vendor price and free quota at T2 and again before release (spec §7 "Cost"); the figures shown in the UI come from the T2 table with its check date, not from this plan.

## 9. Open items for the owner
None blocks a task; each has a default the owner may overturn.
1. **Empty answers from the keyless engines.** AC-2.3 says an honest empty answer ends the chain; the three keyless engines today let the next engine try (tested behavior, AC-2.8). Default: keyed and native steps end the chain on an empty answer, the keyless group keeps its loop.
2. **No-key all-failed message.** AC-2.4 asks for the add-a-key advice when no key is stored, which also replaces today's `captcha` text for a keyless-only failure (016 AC-1.5 is amended by spec §7). Default: replace it, and update the one existing test (E1).
3. **Q12 and Q15 read slightly differently for a 429.** Q12: "a 429 is retried at the next search"; Q15: "the same cooldown after a 429 or 5xx". Default: a 429 rests 30 minutes (Q15) and is tried again at the first search after that; it is never treated as a rejected key.
4. **Which model the Anthropic side request uses** is not in the spec. Default: the model an Anthropic agent with an empty model field uses (`providers/anthropic.ts`); T2 records it and the cost of its tokens.
5. **Order inside native search.** Default: Anthropic, then Vercel.
6. **Offline budget.** Default: 20 s for the first silent step, then 5 s per later step (55 s worst case). The 5 s is the planner's number.
7. **Where the provider line shows on the card.** Q13 says "on the tool card"; the card shows the tool result when expanded, which contains the line. Default: no card-head badge (it would change `agent.ts` and `ToolCard`). A badge is a separate small task if the owner wants it.
8. **The monthly cap is editable** (a number field in the Settings section; any amount above zero) because Q5 says "by default USD 2". The spec gives no range. Default: editable, validated only as a finite number above zero.
9. **`search-spend.json` in the personal-data export.** Default: not exported (it is a counter, no content); listed in `docs/references/data.md`.
10. **Vercel native search.** `perplexity_search` may need the AI SDK (`ai`), a new dependency (ADR). Default: T2 checks whether the gateway answers over plain HTTP; if it does not, the Vercel step is left out, AC-4.2 is tagged `[gap]` in the spec at the end, and the owner decides.
11. **Where the Settings section lives.** Q2 asked for one «Búsqueda web» section but not the tab. Default: the end of the Providers tab (no sixteenth tab).
12. **"Probar" uses the saved key** (the renderer never ships a key to the coordinator). Default: disabled until a key is saved.

## 10. Provider facts (confirmed by T2 on 2026-11-28)
Read from each vendor's own documentation (markdown/OpenAPI pages fetched with `curl`; no key sent anywhere). Every request shape in this plan is superseded by the rows below.

| Provider | Confirmed facts (page, checked 2026-11-28) |
|---|---|
| Tavily | `POST https://api.tavily.com/search`, header `Authorization: Bearer <key>`, JSON body (docs.tavily.com/documentation/api-reference/endpoint/search). Fields used: `query`, `max_results` (0..20, default 10), `search_depth: 'basic'` (1 credit; `advanced` is 2), `country`. `country` exists, only with `topic` `general` (the default); values are lowercase English names, `argentina` and `united states` are in the enum, so es -> `argentina`, en -> `united states`. The generated answer is off unless `include_answer` is sent, so it is simply not sent. Response: `results[]` with `title`, `url`, `content`. Errors: 401 bad/missing key, 429 rate limit, 432 plan/key limit exceeded, 433 pay-as-you-go limit exceeded, 434 capacity, 500. Free: 1,000 credits/month, no card (docs.tavily.com/documentation/api-credits); pay-as-you-go USD 0.008/credit. |
| Exa | `POST https://api.exa.ai/search`, header `x-api-key: <key>` (also accepts `Authorization: Bearer`), JSON body (docs.exa.ai/reference/search, OpenAPI). Fields: `query`, `numResults` (1..100, default 10), `contents: { highlights: { maxCharacters: N } }` (short highlights, no `text`). Response `results[]` with `title`, `url`, `highlights: string[]`, plus `costDollars`. Errors: 400, 401 bad key, 402 out of credits or budget (quota), 403, 429, 500, 503. Search from USD 4 per 1,000 requests; Starter gives USD 10 of credits, reset to USD 10 on the 1st of every month, no payment method (exa.ai/docs/reference/pricing). The request shape matches the spec's expectation (endpoint, header, one field name for the count). |
| Brave | `GET https://api.search.brave.com/res/v1/web/search?q=&count=&country=&search_lang=`, header `X-Subscription-Token` (api-dashboard.search.brave.com/documentation/services/web-search). `count` max 20, default 20; `country` is a 2-letter code (AR, US), `search_lang` ISO 639-1 (es, en). Response `web.results[]` with `title`, `url`, `description`. 429 on exceeding the rate limit (rate-limiting guide); 401/403 for a bad key; quota exhausted answers with an error status too. Price USD 5 per 1,000 requests, includes USD 5 free credits every month; a card is required to sign up (spec §7, not restated by the pricing page text). **Attribution: the Terms of Service make it optional ("Customer may provide attribution"); if given it must read "POWERED BY BRAVE" plus Brave's logo.** This differs from the decided "Results by Brave Search": the dictionary uses "Powered by Brave" instead (reported to the owner). |
| Anthropic native search | Messages request with tool `{ type: 'web_search_20260209', name: 'web_search', max_uses: 1, allowed_callers: ['direct'] }` (platform.claude.com web-search-tool; typed by `@anthropic-ai/sdk` 0.134 as `WebSearchTool20260209`, no cast needed). `allowed_callers: ['direct']` is set so the search does not run inside code execution (dynamic filtering is not ZDR-eligible and some models reject the default with a 400). Response content has `server_tool_use` then `web_search_tool_result` whose `content` is a list of `{ type: 'web_search_result', url, title, page_age, encrypted_content }`, or a single `{ type: 'web_search_tool_result_error', error_code }` with HTTP 200. Codes: `too_many_requests`, `invalid_tool_input`, `max_uses_exceeded`, `query_too_long`, `request_too_large`, `unavailable`. An empty list is an honest empty answer. The result has no snippet text (the page text is encrypted); the snippet comes from the `page_age` only, so snippets are empty. Price: USD 10 per 1,000 searches plus tokens. Models: claude-sonnet-5-5, claude-haiku-5-5, claude-opus-5-5 and others (list on the page). |
| Vercel `perplexity_search` | Reachable over plain HTTP: `POST https://ai-gateway.vercel.sh/v1/chat/completions` with `tools: [{ type: 'vercel:perplexity_search', config: { query, max_results } }]` and a `model`. But it is a provider-executed tool inside a model completion (a model call is needed) and the page does not document the response shape that carries the results, so no strict parser can be written or tested honestly. USD 5 per 1,000 requests. **Decision: left out; AC-4.2 is `[gap]` (tasks.md "Blocked").** No dependency was added. |
| Privacy terms (as stated on each page) | **Tavily** (tavily.com/privacy, 2025-11-24): may use portions of query data to improve responses to future queries; may share query data with third-party search index providers where its own index cannot answer; retains personal information as long as the account exists or until deletion. **Exa** (exa.ai/privacy-policy): "Query Data is used to improve our products and technology, including by training and fine-tuning models"; Zero Data Retention only on Growth and Enterprise plans (exa.ai/docs/reference/zero-data-retention). **Brave** (privacy notice): the record of search queries submitted through an API account is retained for a maximum of 90 days for billing protection; Search Query Data is excluded from its DPA; ZDR options exist on its site. **Anthropic**: web search is eligible for Zero Data Retention (excluding dynamic filtering and covered models), as the page states. **Owner decision needed:** Exa's terms say queries train its models on the free plan. PRIVACY.md states this as written. |
