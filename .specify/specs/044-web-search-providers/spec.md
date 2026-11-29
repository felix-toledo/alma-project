---
status: ready
---

# 044 — Web search providers (user keys and fallback chain)

<!-- Written by `planner` on 2026-11-28 from the owner's request (translated): "Search lately often throws 'The search engine
asked for an anti-bot check'. Let's find better options, it's very important that this works."
The owner was not available for a Clarify interview, so no `grill-with-docs` round was run: every undecided rule is in §8 with the
planner's recommended default and options. ACs that depend on an open question say "pending Qn".
Precondition, NOT part of this spec: a separate `/fix` makes the keyless DuckDuckGo path detect the HTTP 202 block signal, fall back
from html.duckduckgo.com to the DuckDuckGo lite endpoint, and put a blocked engine on a 30-minute cooldown. This spec assumes that
fix has landed and builds the chain on top of it. Facts verified in src/coordinator/tools/web.ts on 2026-11-28. -->

## 1. Summary
`web_search` stops depending on one scraped page. The person can paste an API key for a real search API (Tavily and/or Exa, with Brave Search as an
optional third) in Settings; when a key is there, Alma searches with it first. If it fails (bad key, quota spent, outage), Alma falls back
along a fixed chain that ends at today's keyless DuckDuckGo path, and when everything fails the agent gets a clear message telling
the person how to fix it ("add a Tavily or Exa key in Settings"). Optionally, a search provided by the model provider itself
(Anthropic's server-side web search, or Vercel AI Gateway's Perplexity search) can join the chain. The tool's name, risk, inputs
and output shape do not change for agents.

## 2. Problem and goal
Today `web_search` (016 AC-1.2, BR-6) POSTs the query to `https://html.duckduckgo.com/html/` with no key and no fallback; when
DuckDuckGo serves its anti-bot page the run fails with `tool.web.captcha` ("The search engine asked for an anti-bot check…").
That has become frequent, and search is one of the most used tools (news, prices, documentation). Discarded alternatives, checked
on 2026-11-28: Google Programmable Search JSON API (closed to new customers, ends January 2027), Bing Search API (retired 2025),
public SearXNG instances (bot limiter blocks automated clients).

Done means: with a working key, search answers reliably; with a broken key or a spent quota, search still answers from the next
provider in the chain without the person noticing more than a note; with no key at all, behaviour is today's (after the precondition
fix); and when nothing works the message says exactly what to do, in the app language.

## 3. Scope
**In:**
- Brave Search API (`GET https://api.search.brave.com/res/v1/web/search`, header `X-Subscription-Token`) as a provider.
- Tavily (`POST https://api.tavily.com/search`, `Authorization: Bearer`) as a provider.
- Exa (`POST https://api.exa.ai/search`, header `x-api-key`; endpoint and fields to be confirmed against its docs at plan time) as a provider. Owner decision 2026-11-28: Tavily and Exa are the two main keyed providers (free, no card), Brave is optional for people who already have a card on file.
- Storing their keys sealed (`safeStorage`) in new secret slots, the Settings field(s), and a key test.
- Optional provider-native search as a chain step: Anthropic `web_search` server tool (`web_search_20260209` on current models),
  called as a separate side request from inside the tool, and Vercel AI Gateway `perplexity_search` with the existing Vercel key.
- The fallback chain, its order, which failures move to the next step, and the final message.
- Mapping each provider's results to the existing output (`tool.web.results`, numbered title / URL / snippet, external-data label).
- Docs: `docs/security/PRIVACY.md` (new processors), `CONTROLS.md`, `RISKS.md` in the same PR.

**Out (and why):**
- The 202 detection, DuckDuckGo lite fallback and per-engine cooldown: the precondition `/fix` (above).
- `fetch_url` (016 §Page reading): unchanged; this spec only finds results.
- Letting the chat model use a provider's native search directly in the conversation (as a server tool in the main request):
  it would bypass the `web_search` tool, its approval mode and its output label; only the side-request form is considered.
- Google CSE, Bing API, public SearXNG: discarded (§2). Self-hosted SearXNG: possible later, its own spec.
- Image, news or video verticals: only web results.

## 4. Users and stories
- **US-1** As a person, I want web search to keep working when DuckDuckGo blocks Alma, so that my agents can answer about current things.
- **US-2** As a person, I want to paste a Tavily, Exa or Brave key once and have Alma use it, so that search is reliable.
- **US-3** As a person, I want my search key stored safely and never shown again, so that it cannot leak.
- **US-4** As a person, I want Alma to fall back to another search when my key fails, so that a spent quota does not break my agents.
- **US-5** As a person, I want a clear message when no search works, so that I know how to fix it.
- **US-6** As a person, I want to decide whether paid provider-native search is used, so that I am not charged without knowing.
- **US-7** As an agent, I want the same tool and the same result format whatever provider answered, so that nothing in my prompts changes.

## 5. Acceptance criteria

### Providers (US-2, US-7)
- **AC-1.1** (US-2) Given a Brave key, when `web_search` runs, then it sends `GET https://api.search.brave.com/res/v1/web/search` with `q`, `count` = `max_results`, the language/country derived from `language` (pending Q11) and header `X-Subscription-Token: <key>`, and maps each `web.results[]` item's `title`, `url` and `description` to the numbered list. Test: tests/search-providers.test.ts › "AC-1.1 (044) Brave request: GET, count, search_lang and country from the language, X-Subscription-Token; web.results mapped to the list".
- **AC-1.2** (US-2) Given a Tavily key, when `web_search` runs, then it sends `POST https://api.tavily.com/search` with `Authorization: Bearer <key>`, body `query`, `max_results` and the search depth of Q10, and maps each `results[]` item's `title`, `url` and `content` to the numbered list; Tavily's generated `answer` is not requested. (pending Q10) Test: tests/search-providers.test.ts › "AC-1.2 (044) Tavily request: POST, Bearer, query, max_results, basic depth, no answer requested; results mapped".
- **AC-1.3** (US-7) Given any provider answered, when the result is returned, then it is `tool.web.results` with the same numbered layout and the external-data label as today (016 AC-1.2), plus one line naming the provider (and Brave's attribution when Brave answered, pending Q8). Test: tests/search-chain.test.ts › "AC-1.3 (044) every provider answer is tool.web.results plus the via line, and Brave adds its attribution".
- **AC-1.7** (US-2) Given an Exa key, when `web_search` runs, then it sends the request of the Exa search endpoint with the key in its header, the query and `max_results`, asks for short text highlights only (not full page contents, to keep the cost down), and maps each result's title, URL and highlight to the numbered list; the exact request shape is confirmed against Exa's documentation at plan time. Test: tests/search-providers.test.ts › "AC-1.7 (044) Exa request: key header, query, max_results, short highlights only; results mapped".
- **AC-1.4** (US-7) Given a provider returns HTML entities or tags in titles or snippets, when mapped, then they are stripped and decoded like DuckDuckGo results (016 AC-1.1). Test: tests/search-providers.test.ts › "AC-1.4 (044) entities and tags in titles and snippets are decoded and stripped".
- **AC-1.5** (US-7) Given a provider returns more results than `max_results`, when mapped, then only the first `max_results` are kept; results without a URL or with a non-http(s) URL are dropped. Test: tests/search-providers.test.ts › "AC-1.5 (044) only the first max_results are kept; results with no URL or a non-http(s) URL are dropped".
- **AC-1.6** (US-2) Given a provider's JSON is malformed or lacks the results array, when parsed, then it counts as a provider failure (AC-2.2), never as "no results". Test: tests/search-providers.test.ts › "AC-1.6 (044) a missing results array or invalid JSON is a malformed failure, not \"no results\"".

### Chain and fallback (US-1, US-4, US-5)
- **AC-2.1** (US-4) Given keys and options configured, when `web_search` runs, then providers are tried in this order, skipping those not configured: user key provider(s) (order pending Q3) → provider-native search (only if enabled, pending Q4) → DuckDuckGo html → DuckDuckGo lite (precondition fix). Test: tests/search-rules.test.ts › "AC-2.1 (044) planSteps order"; tests/search-chain.test.ts › "AC-2.1 (044) the steps run in that order".
- **AC-2.2** (US-4) Given a step fails with an invalid key (401/403), a spent quota or rate limit (429, or the provider's quota error), a 5xx, a timeout (20 s, 016 BR-4), malformed output or an anti-bot block, when it fails, then the next step is tried and the result notes which provider answered. Test: tests/search-chain.test.ts › "AC-2.2 (044) 401, 403, 429, 5xx, timeout, malformed and a block each move to the next step, and the result names the one that answered".
- **AC-2.3** (US-4) Given a step returns zero results successfully, when the chain runs, then it stops and returns `tool.web.noResults` (no fallback on an honest empty answer). (pending Q16) Test: tests/search-chain.test.ts › "AC-2.3 (044) a keyed or native empty answer ends the chain with noResults; a keyless empty still lets the next engine try".
- **AC-2.4** (US-5) Given every step failed, when the chain ends, then the tool fails with a new `ToolError` (new key `tool.web.allFailed`) that lists each provider tried with its short cause and, when no key is stored, says to add a Tavily or Exa key in Configuración (new key `tool.web.addKeyHint`). Test: tests/search-chain.test.ts › "AC-2.4 (044) every step failing is allFailed listing each cause, and addKeyHint when no key is stored".
- **AC-2.5** (US-4) Given a user key failed with 401/403, when the run ends, then the person sees a one-time notice on the desktop that the key was rejected (new key `settings.search.keyRejected`) and further searches skip that key until it is replaced or retested. (pending Q12) Test: tests/search-chain.test.ts › "AC-2.5 (044) a 401 or 403 key is skipped until replaced or retested and the desktop is told once".
- **AC-2.6** (US-1) Given a run is cancelled, when a provider request is in flight, then it is aborted, no further step is tried and the tool reports the cancellation as today (016 AC-1.7). Test: tests/search-chain.test.ts › "AC-2.6 (044) a cancel aborts the request in flight and no further step runs".
- **AC-2.7** (US-1) Given no network, when `web_search` runs, then each step fails fast and AC-2.4's message is returned without waiting 20 s per step more than once. (exact budget in plan) Test: tests/search-chain.test.ts › "AC-2.7 (044) offline fails fast, and one silent step shortens the next ones to 5 s".
- **AC-2.8** (US-1) Given no key and native search off, when `web_search` runs, then behaviour equals the precondition fix's DuckDuckGo path exactly (no regression of 016 AC-1.1–1.8). Test: tests/search-chain.test.ts › "AC-2.8 (044) with no key and native off the call order and results equal the keyless path".

### Keys and Settings (US-2, US-3)
- **AC-3.1** (US-3) Given the person saves a Tavily, Exa or Brave key, when settings are written, then it is sealed with the OS secure store in its secret slot (`tavily`, `exa`, `brave`, pending Q14), the renderer only learns that a key exists (public settings), and it never appears in logs, audit entries, errors, prompts or tool results. Test: tests/search-settings-store.test.ts › "AC-3.1 (044) the three keys are sealed on disk, getPublic shows only hasKey, and no log or audit line carries a key".
- **AC-3.2** (US-2) [manual] Configuración shows the search key field(s) (pending Q2) with "Guardar", "Borrar", a "Probar" button that runs one test query and shows the provider's verdict, and links to each provider's key page. Uses `console-ui` / `umbra-ui` components. Checked in the settings dialog.
- **AC-3.3** (US-3) Given a key with surrounding whitespace, when saved, then whitespace is removed; an empty field does not overwrite a stored key. Test: tests/search-settings-store.test.ts › "AC-3.3 (044) a key with surrounding whitespace is trimmed; the setApiKey allow-list holds the three slots and rejects an unknown one" (the disabled Save for an empty field is the renderer's, manual).
- **AC-3.4** (US-2) Given "Probar" with a wrong key, when the test runs, then it shows the provider's rejection (401/403) in the danger colour and stores nothing new. Test: tests/search-test-request.test.ts › "AC-3.4 (044) Probar with a rejected key reports rejected, records it and stores nothing new".
- **AC-3.5** (US-3) Given commands run by agents (`run_command`), when their environment is built, then no search key is present (like 010 BR-10 for the Telegram token). Test: tests/web.test.ts › "AC-3.5 (044) commandEnv strips the search key variable names too".

### Provider-native search (US-6)
- **AC-4.1** (US-6) Given native search is enabled and an Anthropic key exists, when that chain step runs, then the tool makes one separate Messages request with the `web_search` server tool (`max_uses` 1, pending Q5) and maps the returned `web_search_result` items to the numbered list; the conversation's own model request is not changed. Test: tests/search-native.test.ts › "AC-4.1 (044) the Anthropic step makes one separate Messages request with the web_search server tool and max_uses 1; the conversation own request is not touched".
- **AC-4.2** (US-6) Given native search is enabled and a Vercel key exists, when that chain step runs, then the tool calls the gateway's `perplexity_search` and maps its results the same way. [gap] Left out: the gateway only exposes `vercel:perplexity_search` as a provider-executed tool inside a model completion, and its documentation does not show the response shape that carries the results (plan §10); no strict parser can be written or tested honestly. No dependency was added.
- **AC-4.3** (US-6) Given native search is disabled (default, pending Q4), when the chain runs, then no native step is tried and no request goes to the model provider for search. Test: tests/search-native.test.ts › "AC-4.3 (044) native off (the default) tries no native step and sends no request to the model provider for search".
- **AC-4.4** (US-6) Given a server-tool error object in the response (HTTP 200 with an error code), when parsed, then it counts as a step failure (AC-2.2). Test: tests/search-native.test.ts › "AC-4.4 (044) an error object inside an HTTP 200 is a step failure, and the next step answers".
- **AC-4.5** (US-6) Given the monthly cap for paid search is reached, when a paid step is next, then it is skipped and the note says the cap was reached (new key `tool.web.capReached`). (pending Q5) Test: tests/search-native.test.ts › "AC-4.5 (044) at the monthly cap the paid step is skipped with the capReached note; below it the cost is counted"; tests/company.test.ts › "AC-4.5 (044) a flat USD spend is added to the company and the member…".

## 6. Business rules
- **BR-1** `web_search` keeps its name, risk `read`, `standalone`, inputs (`query`, `max_results` 1–10, default 6) and output label. (016 BR-1, BR-3, BR-4)
- **BR-2** Search keys are secrets: sealed with `safeStorage`, never in logs, audit entries, errors, fixtures, prompts or tool results, never in the environment of agent commands. (Constitution V)
- **BR-3** The keyless DuckDuckGo path (with the precondition fix) is always the last search step; nothing in this spec removes it.
- **BR-4** Provider-native search is only ever a side request made by the `web_search` tool, never a server tool in the agent's own model request (§3 Out).
- **BR-5** A failure of one step never surfaces as a tool error while another step remains; only "all failed" or a successful empty answer end the chain (subject to Q16).
- All other rules (which providers, order, paid use, caps, scope by agent) are open in §8.

## 7. Constraints and risks
- **Amends** [016](../016-web-and-mail/spec.md): AC-1.2 and BR-6 (the endpoint is no longer only DuckDuckGo), AC-1.5 (anti-bot moves to the next step instead of failing), AC-3.6 (fixed endpoint list grows; the private-host check still does not apply to these fixed hosts). Also [006](../006-settings/spec.md) (new secret slots and settings field), [022](../022-security-and-privacy/spec.md), and `docs/context.md` (**Secret slot** list). The amendments are noted on 016/006 in the implementation PR.
- **Layers:** `coordinator` (`tools/web.ts` and one module per provider behind one strategy interface, per Constitution IV; pure parsers per provider tested with recorded fixtures), `shared` (types, defaults, i18n keys `tool.web.*`, `settings.search.*`), `main` (sealing, settings), `renderer` (Settings field; `console-ui` / `umbra-ui`).
- **Security / privacy:** new third parties receive the person's search queries: Tavily (US), Exa (US), Brave (US, optional), and, if native search is on, Anthropic or Vercel/Perplexity (→ `PRIVACY.md` processor table). New secrets (→ `CONTROLS.md` §2). New risk: a leaked search key spends the person's credit (Brave requires a card on file) (→ `RISKS.md`). Queries are written by the model and can contain private context from the conversation; this was already true for DuckDuckGo.
- **Cost (checked 2026-11-28 on vendor pages and blogs, to re-check at plan time):** Tavily 1000 credits/month free, no card (pay-as-you-go USD 0.008 per credit); Exa about USD 10 of free credit a month, no card; Brave no longer has a free plan, only a monthly credit of about USD 5 (about 1000 queries), card required, attribution required, then USD 5 per 1000; Google Custom Search is closed to new customers and shuts down on 2027-01-01 (not offered); Anthropic's web search is billed per search (the brief says about USD 10 per 1000) plus the side request's tokens. Figures are from the request and must be re-checked at plan time; none is a rule.
- **Performance / platform:** each extra step adds up to the 20 s timeout; the chain must keep the worst case bounded (AC-2.7). Offline: all steps fail; message per AC-2.4.

## 8. Open Questions
Every question has the planner's recommended default; nothing below is decided.

- [x] Q1 Providers. **Decided (owner, 2026-11-28): Tavily and Exa as the main keyed providers (both free, no card), Brave optional for people who already have a card on file.**
- [x] Q2 Settings shape. The request says "one Settings field". Recommend: one «Búsqueda web» section with a provider selector and one key field per provider the person fills (each in its own secret slot). Options: (a) as recommended; (b) a single field whose key format picks the provider; (c) two always-visible fields. **Decided (owner, 2026-11-28): the recommended option.**
- [x] Q3 Order when several keys exist. **Decided (owner, 2026-11-28, with the providers above): Tavily first, then Exa, then Brave; then the keyless engines (DuckDuckGo html, DuckDuckGo lite, Bing).**
- [x] Q4 Paid provider-native search. Is it used automatically when a key for that provider exists? Recommend: opt-in switch, off by default, with the price shown next to it. Options: (a) opt-in; (b) automatic when the agent's own provider has it; (c) never (drop AC-4.x). **Decided (owner, 2026-11-28): the recommended option.**
- [x] Q5 Cost caps. Recommend: a monthly cap on paid steps (native search) of USD 2 by default, counted locally per month like the company budget; `max_uses` 1 per side request; no local cap on Brave/Tavily (their own free quotas apply). Options: a query count cap; no cap. **Decided (owner, 2026-11-28): the recommended option.**
- [x] Q6 Which agents and channels. Recommend: every agent and channel that has `web_search` today (it is an App tool), including company agents and voice. Options: exclude company agents from paid steps; per-agent switch. **Decided (owner, 2026-11-28): the recommended option.**
- [x] Q7 Keep DuckDuckGo after a key exists. Recommend: yes, as last resort (BR-3). Options: skip DuckDuckGo when a key is set (fewer third parties see queries). **Decided (owner, 2026-11-28): the recommended option.**
- [x] Q8 Brave attribution (only when Brave is used). Brave's terms require attribution. Recommend: the result text ends with "Results by Brave Search" and the tool card shows it. Confirm the wording against Brave's terms at plan time. **Decided (owner, 2026-11-28): the recommended option.**
- [x] Q9 Company budgets. Company agents' monthly budget (spec 007) is estimated from tokens; paid search is extra. Recommend: count native-search spend into the company budget when a company agent triggers it. Options: ignore. **Decided (owner, 2026-11-28): the recommended option.**
- [x] Q10 Tavily depth. Recommend: `basic` (1 credit). Options: `advanced` (2 credits, better snippets). **Decided (owner, 2026-11-28): the recommended option.**
- [x] Q11 Language and region mapping. Recommend: Brave `search_lang` = `es` / `en` and `country` = `AR` / `US` from `language`; Tavily `country` likewise if supported. Options: no region (global results). **Decided (owner, 2026-11-28): the recommended option.**
- [x] Q12 Rejected key handling. Recommend: a rejected key (401/403) is skipped until replaced or retested, with a one-time desktop notice; a 429 is retried at the next search. Options: always try every key. **Decided (owner, 2026-11-28): the recommended option.**
- [x] Q13 Show which provider answered. Recommend: one line in the tool result and on the tool card. Options: only on the tool card; nowhere. **Decided (owner, 2026-11-28): the recommended option.**
- [x] Q14 Secret slot names. Recommend `tavily`, `exa` and `brave` (added to the **Secret slot** list). Confirm. **Decided (owner, 2026-11-28): the recommended option.**
- [x] Q15 Cooldown for keyed providers. The precondition fix adds a 30-minute cooldown for blocked DuckDuckGo endpoints. Recommend: the same cooldown after a 429 or 5xx for keyed providers. Options: none. **Decided (owner, 2026-11-28): the recommended option.**
- [x] Q16 Empty results. Recommend: a successful empty answer ends the chain (AC-2.3). Options: try the next provider once on empty. **Decided (owner, 2026-11-28): the recommended option.**
