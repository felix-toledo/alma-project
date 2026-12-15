// Alma's own browser, read-only (spec 036): six tools that reach the browser in main only through `Host.request`.
// They validate, ask main, frame what a page said as data and map error codes to dictionary keys. No rule lives here that `shared/browser` or the manager decides.
import * as z from 'zod/v4'
import type { AnyBrowserRequest, BrowserRun } from '../../shared/browser/host'
import { BROWSER_LIMITS } from '../../shared/browser/limits'
import { frameBrowserText } from '../../shared/browser/frame'
import { type BrowserReply, browserReply } from '../../shared/browser/reply'
import { personAskedFor } from '../../shared/browser/sites'
import { checkUrl } from '../../shared/browser/url'
import { translate } from '../../shared/i18n/messages'
import { isPrivateHost } from '../../shared/private-host'
import { look, visionModel } from '../vision'
import { defineTool, ToolError, type ToolContext } from './types'

const maxChars = z.number().int().min(BROWSER_LIMITS.outlineMin).max(BROWSER_LIMITS.outlineMax).optional()
// Outline up to 60 000 characters plus the frame and header: the run's default cut (24 000) would cut it short.
const RESULT_CHARS = BROWSER_LIMITS.outlineMax + 2_000
const CATEGORY_WORDS: Record<string, string> = { bank: 'banking', health: 'health', mail: 'mail' }

export const runOf = (ctx: ToolContext): BrowserRun => {
  const channel = ctx.runKind?.channel
  return { threadId: ctx.threadId ?? '', kind: ctx.runKind?.kind ?? 'attended', ...(ctx.runKind?.do ? { do: true } : {}), origin: channel === 'telegram' || channel === 'whatsapp' || channel === 'voice' || channel === 'remote' ? channel : 'desktop' }
}

export const en = (key: Parameters<typeof translate>[1], params?: Record<string, string | number>): string => (translate as (language: 'en', key: string, params?: unknown) => string)('en', key, params)

function errorOf(reply: Extract<BrowserReply, { ok: false }>): ToolError {
  switch (reply.code) {
    case 'no-page':
    case 'closed':
      return new ToolError('tool.browser.noPage')
    case 'in-use':
      return new ToolError('tool.browser.inUse')
    case 'bad-url':
      return new ToolError('tool.browser.badUrl.malformed')
    case 'private':
      return new ToolError('tool.web.private')
    case 'category':
      return new ToolError('tool.browser.category', { category: CATEGORY_WORDS[reply.category ?? ''] ?? 'banking, health or mail' })
    case 'own-list':
      return new ToolError('tool.browser.ownList')
    case 'timeout':
      return new ToolError('tool.browser.timeout')
    case 'offline':
      return new ToolError('tool.browser.offline')
    case 'dns':
      return new ToolError('tool.browser.dns')
    case 'certificate':
      return new ToolError('tool.browser.certificate')
    case 'refused':
      return new ToolError('tool.browser.refused')
    case 'load-failed':
      return new ToolError('tool.browser.loadFailed')
    case 'file':
      return new ToolError('tool.browser.file')
    case 'limit':
      return new ToolError('tool.browser.limit', { count: BROWSER_LIMITS.pages })
    case 'no-vision':
      return new ToolError('tool.browser.noVision')
    case 'stale-ref':
      return new ToolError('tool.browser.staleRef')
    case 'cancelled':
      return new ToolError('tool.browser.cancelled')
    case 'switch-off':
      return new ToolError('tool.browser.switchOff')
    case 'entry-denied':
      return new ToolError('tool.browser.entryDenied')
    case 'needs-address':
      return new ToolError('tool.browser.needsAddress')
    case 'not-found':
      return new ToolError('tool.browser.act.gone')
    case 'hidden':
      return new ToolError('tool.browser.act.hidden')
    case 'covered':
      return new ToolError('tool.browser.act.covered')
    case 'disabled':
      return new ToolError('tool.browser.act.disabled')
    case 'not-text':
      return new ToolError('tool.browser.act.notText')
    case 'key-refused':
      return new ToolError('tool.browser.act.keyRefused')
    case 'no-option':
      return new ToolError('tool.browser.act.noOption', { options: (reply.options ?? []).join(', ') })
    case 'action-limit':
      return new ToolError('tool.browser.act.limit', { count: reply.limit ?? 150 })
    case 'window-hidden':
      return new ToolError('tool.browser.act.windowHidden')
    case 'use-submit':
      return new ToolError('tool.browser.act.useSubmit')
    case 'page-changed':
      return new ToolError('tool.browser.act.pageChanged')
    case 'handoff-timeout':
      return new ToolError('tool.browser.handoff.timeout')
    case 'secret-field':
      return new ToolError('tool.browser.type.secretField')
    case 'not-secret-field':
      return new ToolError('tool.browser.type.notSecretField')
    case 'upload-outside':
      return new ToolError('tool.browser.upload.outside')
    case 'upload-secret-name':
      return new ToolError('tool.browser.upload.secretName')
    case 'upload-executable':
      return new ToolError('tool.browser.upload.executable')
    case 'upload-missing':
      return new ToolError('tool.browser.upload.missing')
    case 'no-actions':
      return new ToolError('tool.browser.act.notAllowed')
    case 'act-failed':
      return new ToolError('tool.browser.failed')
  }
}

/** Asks main; anything that is not a well-formed reply is a plain failure, and an error reply a `ToolError` (BR-2). */
export async function ask(ctx: ToolContext, request: AnyBrowserRequest): Promise<Extract<BrowserReply, { ok: true }>> {
  let reply: BrowserReply
  try {
    reply = browserReply.parse(JSON.parse((await ctx.host.request(request)).message))
  } catch {
    throw new ToolError('tool.browser.failed')
  }
  if (!reply.ok) throw errorOf(reply)
  return reply
}

/** What the session reported plus, for a run that did not start on the PC, the line that says where the window is. */
export function trailer(ctx: ToolContext, reply: Extract<BrowserReply, { ok: true }>): string[] {
  const noteKey = { 'non-get': 'nonGet', 'download-refused': 'downloadRefused' } as const
  const lines = reply.notes.map((note) => en(`tool.browser.note.${note === 'non-get' || note === 'download-refused' ? noteKey[note] : note}`))
  if (ctx.runKind?.channel && ctx.runKind.channel !== 'company') lines.push(en('tool.browser.onPc'))
  return lines
}

// Address and title are the page's words too: they sit inside the data frame with the outline.
export const framed = (reply: Extract<BrowserReply, { ok: true }>, body: string): string => frameBrowserText(reply.url, `${en('tool.browser.header', { url: reply.url, title: reply.title })}\n\n${body}`)
export const joinLines = (parts: string[]): string => parts.filter(Boolean).join('\n')

function noteRead(ctx: ToolContext, reply: Extract<BrowserReply, { ok: true }>): void {
  if (!ctx.browserLog) return
  ctx.browserLog.read = true
  ctx.browserLog.addresses.push(reply.url)
}

export const browserOpenTool = defineTool({
  name: 'browser_open',
  description:
    "Opens a public web page in Alma's own browser (a window the person watches) and returns its address, title and an outline of what it shows: headings, text, links and controls with short references. Use it only when fetch_url and web_search cannot read the page. Banking, health and mail sites and the local network are not opened.",
  risk: 'read',
  standalone: true,
  maxResultChars: RESULT_CHARS,
  schema: z.object({ url: z.string(), max_chars: maxChars }),
  async run({ url, max_chars }, ctx) {
    const checked = checkUrl(url)
    if (!checked.ok) throw new ToolError(`tool.browser.badUrl.${checked.reason === 'windows-path' ? 'windowsPath' : checked.reason}`)
    if (isPrivateHost(checked.url.hostname)) throw new ToolError('tool.web.private')
    const run = runOf(ctx)
    const host = checked.url.hostname
    // The code decides, never the model: the site's name must be in a message the person wrote (AC-4.9 a), and never in a run nobody watches (d).
    const entry = run.kind === 'attended' && personAskedFor(host, ctx.personTexts ?? []) ? { host } : undefined
    const reply = await ask(ctx, { action: 'browser.open', run, url: checked.url.href, maxChars: max_chars ?? BROWSER_LIMITS.outline, ...(entry ? { entry } : {}) })
    noteRead(ctx, reply)
    return joinLines([framed(reply, reply.outline), ...trailer(ctx, reply)])
  }
})

export const browserReadTool = defineTool({
  name: 'browser_read',
  description: 'Reads the page now open in the browser again (after it changed or was scrolled) and returns its outline, with fresh references.',
  risk: 'read',
  standalone: true,
  maxResultChars: RESULT_CHARS,
  schema: z.object({ max_chars: maxChars }),
  async run({ max_chars }, ctx) {
    const reply = await ask(ctx, { action: 'browser.read', run: runOf(ctx), maxChars: max_chars ?? BROWSER_LIMITS.outline })
    noteRead(ctx, reply)
    return joinLines([framed(reply, reply.outline), ...trailer(ctx, reply)])
  }
})

export const browserFindTool = defineTool({
  name: 'browser_find',
  description: 'Looks for text in the outline of the page now open and returns only the matching items with their role, name and reference. A role (link, button, textbox, heading…) narrows it.',
  risk: 'read',
  standalone: true,
  maxResultChars: RESULT_CHARS,
  schema: z.object({ query: z.string().min(1), role: z.string().optional(), max_chars: maxChars }),
  async run({ query, role, max_chars }, ctx) {
    const reply = await ask(ctx, { action: 'browser.find', run: runOf(ctx), query, ...(role ? { role } : {}), maxChars: max_chars ?? BROWSER_LIMITS.outline })
    noteRead(ctx, reply)
    return joinLines([reply.outline ? framed(reply, reply.outline) : en('tool.browser.noMatch'), ...trailer(ctx, reply)])
  }
})

const DEFAULT_LOOK = 'Describe what the page shows: its layout, the main content and anything that is not in plain text (images, charts, buttons).'

export const browserLookTool = defineTool({
  name: 'browser_look',
  description: 'Looks at a picture of the visible part of the page with a model that can see, and answers what it shows or a question you ask. The picture never enters the conversation.',
  risk: 'read',
  standalone: true,
  schema: z.object({ question: z.string().optional() }),
  async run({ question }, ctx) {
    const reply = await ask(ctx, { action: 'browser.look', run: runOf(ctx) })
    let answer: string
    try {
      const target = await visionModel(ctx.settings)
      // The one-time notice of 030, once per run; the callback knows which providers the person already acknowledged.
      if (ctx.browserLog && !ctx.browserLog.noticed) {
        ctx.browserLog.noticed = true
        await ctx.providerNotice?.(target.provider)
      }
      answer = (await look(ctx.settings, [{ mediaType: 'image/jpeg', data: reply.outline }], question?.trim() || DEFAULT_LOOK, ctx.signal)).text
    } catch (error) {
      throw error instanceof ToolError ? error : new ToolError('tool.browser.noVision', undefined, { cause: error })
    }
    if (ctx.browserLog) ctx.browserLog.read = true
    // What the model saw on a page is page content: framed like the text.
    return joinLines([frameBrowserText(reply.url, answer), ...trailer(ctx, reply)])
  }
})

export const browserScrollTool = defineTool({
  name: 'browser_scroll',
  description: 'Scrolls the page now open up, down, to the top or to the bottom (an amount in screens, 1 to 10, default 1) and says the position as a percentage and whether there is more below. Read it again afterwards.',
  risk: 'read',
  standalone: true,
  schema: z.object({ direction: z.enum(['up', 'down', 'top', 'bottom']), screens: z.number().int().min(BROWSER_LIMITS.screensMin).max(BROWSER_LIMITS.screensMax).optional() }),
  async run({ direction, screens }, ctx) {
    const reply = await ask(ctx, { action: 'browser.scroll', run: runOf(ctx), to: direction, screens: screens ?? 1 })
    if (!reply.scroll) throw new ToolError('tool.browser.failed')
    return joinLines([en(reply.scroll.more ? 'tool.browser.scrollMore' : 'tool.browser.scrollEnd', { percent: Math.round(reply.scroll.percent) }), ...trailer(ctx, reply)])
  }
})

export const browserCloseTool = defineTool({
  name: 'browser_close',
  description: "Closes Alma's browser and throws away everything it held. Use it when you are done with the web.",
  risk: 'read',
  standalone: true,
  schema: z.object({}),
  async run(_input, ctx) {
    await ask(ctx, { action: 'browser.close', run: runOf(ctx) })
    return en('tool.browser.closedOk')
  }
})

export const browserTools = [browserOpenTool, browserReadTool, browserFindTool, browserLookTool, browserScrollTool, browserCloseTool]
export const BROWSER_TOOL_NAMES: readonly string[] = browserTools.map((tool) => tool.name)
