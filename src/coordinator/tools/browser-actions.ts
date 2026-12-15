// Alma's own browser, acting (spec 037): eight tools that click, type, hand the browser over and send a form.
// They validate, ask main through `Host.request` and frame what a page said as data. Every rule is decided in `shared/browser` or the manager; a page's text never reaches a call (AC-6.4).
import * as z from 'zod/v4'
import { standingAllowed, type BrowserSubmitView } from '../../shared/browser/submit'
import { doActCard, hostOfOrigin } from '../../shared/recommendation/browser'
import { heldSecretsOf, lastResortAllowed, refusesText } from '../../shared/browser/typing'
import type { PendingApproval } from '../../shared/types'
import { ask, en, framed, joinLines, runOf, trailer } from './browser'
import { defineTool, ToolError, type ToolContext } from './types'

type OkReply = Awaited<ReturnType<typeof ask>>
type Snapshot = NonNullable<OkReply['snapshot']>

/** An action's result: where the page is now and whether it changed, framed as data (AC-1.1, AC-1.6, 036 AC-5.1). */
function acted(ctx: ToolContext, reply: OkReply, said: string): string {
  const changed = reply.changed === undefined ? '' : en(reply.changed ? 'tool.browser.changed.yes' : 'tool.browser.changed.no')
  const downloads = (reply.downloads ?? []).map((file) => en('tool.browser.note.downloaded', { id: file.id, size: `${file.size} B` }))
  return joinLines([framed(reply, joinLines([said, changed])), ...downloads, ...trailer(ctx, reply)])
}

/**
 * Spec 057 AC-6.17: in a Do run each acting call is first shown to the person. `validate` takes the card's snapshot from main (nothing reaches the page), `preview`
 * builds the card from it and `run` carries its id, so main sends nothing to a page that is no longer the one shown. In any other run these do nothing.
 */
const acts = new WeakMap<object, { snapshot: Snapshot; value?: string }>()

function actCard(act: 'click' | 'type' | 'press' | 'select', value: (input: never) => string | undefined) {
  return {
    doAuditAction: 'browser.act',
    async validate(input: object, ctx: ToolContext): Promise<void> {
      if (!ctx.runKind?.do) return
      const ref = (input as { ref?: string }).ref
      const reply = await ask(ctx, { action: 'browser.act.snapshot', run: runOf(ctx), act, ...(ref ? { ref } : {}) })
      if (!reply.snapshot) throw new ToolError('tool.browser.failed')
      const text = value(input as never)
      acts.set(input, { snapshot: reply.snapshot, ...(text !== undefined ? { value: text } : {}) })
      // The host and the control's role, never its name or a typed value (AC-6.18).
      ctx.reportAudit?.({ host: hostOfOrigin(reply.snapshot.card.origin), role: reply.snapshot.role })
    },
    async preview(input: object, ctx: ToolContext): Promise<PendingApproval['preview']> {
      const taken = acts.get(input)
      if (!taken || !ctx.runKind?.do) return undefined
      const { card } = taken.snapshot
      return { browserAct: doActCard({ origin: card.origin, pageTitle: card.pageTitle, control: card.control, ...(taken.value !== undefined ? { value: taken.value } : {}), signedIn: taken.snapshot.signedIn === true }, heldSecretsOf(ctx.settings)) }
    }
  }
}

/** The id of the card an acting call was shown with: sent with the call in a Do run, absent in every other. */
const withCard = (input: object): { snapshotId?: string } => {
  const taken = acts.get(input)
  return taken ? { snapshotId: taken.snapshot.id } : {}
}

export const browserClickTool = defineTool({
  name: 'browser_click',
  description: 'Clicks a link, button or other control of the page now open in the browser, by its reference from the last outline or browser_find. A control that sends a form or commits something (a submit button, or a name like Send, Buy, Pay, Book, Delete) is not clicked: use browser_submit. Read the page again afterwards.',
  risk: 'browse',
  standalone: true,
  schema: z.object({ ref: z.string().min(1) }),
  ...actCard('click', () => undefined),
  async run(input, ctx) {
    const { ref } = input
    const reply = await ask(ctx, { action: 'browser.click', run: runOf(ctx), ref, ...withCard(input) })
    return acted(ctx, reply, en('tool.browser.click.ok'))
  }
})

export const browserTypeTool = defineTool({
  name: 'browser_type',
  description: 'Types a text into a text field of the page now open, by its reference. With replace, the old text of the field is replaced. Never use it for a password, a card number, a security code or any secret: those are typed by the person (browser_handoff first).',
  risk: 'browse',
  standalone: true,
  schema: z.object({ ref: z.string().min(1), text: z.string().max(5_000), replace: z.boolean().optional() }),
  ...actCard('type', (input: { text: string }) => input.text),
  async run(input, ctx) {
    const { ref, text, replace } = input
    const log = ctx.browserLog
    const last = lastResortAllowed({
      text,
      personTexts: ctx.personTexts ?? [],
      fieldRefusedBefore: log?.refused?.has(ref) === true,
      handoffOffered: log?.handoffOffered === true,
      // main refuses a site entered under 036's exception again, from its own state
      enteredBlocked: false
    })
    // The error never repeats the text (AC-3.1).
    if (refusesText(text, heldSecretsOf(ctx.settings)) && !last) throw new ToolError('tool.browser.type.secretText')
    try {
      const reply = await ask(ctx, { action: 'browser.type', run: runOf(ctx), ref, text, ...(replace ? { replace: true } : {}), ...(last ? { lastResort: true } : {}), ...withCard(input) })
      return acted(ctx, reply, last ? en('tool.browser.type.lastResort') : en('tool.browser.type.ok'))
    } catch (error) {
      // The first refusal of a secret field points to the hand-over; only after it may the person's insistence count (AC-3.13).
      if (error instanceof ToolError && error.text.key === 'tool.browser.type.secretField' && log) {
        log.refused ??= new Set()
        log.refused.add(ref)
        log.handoffOffered = true
      }
      throw error
    }
  }
})

export const browserPressTool = defineTool({
  name: 'browser_press',
  description: 'Presses one key in the page now open: Tab, Shift+Tab, Escape, the arrows, Home, End, PageUp, PageDown, Backspace, Delete or Space. Enter and any other key or combination are refused; to send a form use browser_submit.',
  risk: 'browse',
  standalone: true,
  schema: z.object({ key: z.string().min(1) }),
  ...actCard('press', () => undefined),
  async run(input, ctx) {
    const { key } = input
    const reply = await ask(ctx, { action: 'browser.press', run: runOf(ctx), key, ...withCard(input) })
    return acted(ctx, reply, en('tool.browser.press.ok'))
  }
})

export const browserSelectTool = defineTool({
  name: 'browser_select',
  description: 'Chooses an option of a select or list control of the page now open, by its reference and the visible label of the option.',
  risk: 'browse',
  standalone: true,
  schema: z.object({ ref: z.string().min(1), option: z.string().min(1) }),
  ...actCard('select', (input: { option: string }) => input.option),
  async run(input, ctx) {
    const { ref, option } = input
    const reply = await ask(ctx, { action: 'browser.select', run: runOf(ctx), ref, label: option, ...withCard(input) })
    return acted(ctx, reply, en('tool.browser.select.ok'))
  }
})

export const browserHandoffTool = defineTool({
  name: 'browser_handoff',
  description:
    'Hands the browser to the person, who does what you cannot: type a password, a card number or a code, or pass an anti-robot check. It is the FIRST step whenever a page needs a secret; do not ask the person to tell you the secret in the chat. Give a short reason. It returns when the person gives the browser back (or after 10 minutes), with a fresh outline. You see nothing of the page meanwhile.',
  risk: 'browse',
  standalone: true,
  schema: z.object({ reason: z.string().min(1).max(200) }),
  async run({ reason }, ctx) {
    if (ctx.doNeedsPerson?.()) return en('tool.browser.doNeedsPerson')
    if (ctx.browserLog) ctx.browserLog.handoffOffered = true
    const reply = await ask(ctx, { action: 'browser.handoff', run: runOf(ctx), reason })
    if (ctx.browserLog) {
      ctx.browserLog.read = true
      ctx.browserLog.addresses.push(reply.url)
    }
    return joinLines([framed(reply, reply.outline), en('tool.browser.handoff.back'), ...trailer(ctx, reply)])
  }
})

export const browserTypeSecretTool = defineTool({
  name: 'browser_type_secret',
  description:
    'Asks the person for a secret (a password, a card number or a code) in a card you cannot read, and types it into the field of the page for them. Give the field reference and a short label such as "Your password". The value never reaches you: the result is only typed, cancelled or expired. Only for fields that take a secret; for anything else use browser_type.',
  risk: 'browse',
  standalone: true,
  schema: z.object({ ref: z.string().min(1), label: z.string().min(1).max(100) }),
  async run({ ref, label }, ctx) {
    if (!ctx.inputs) throw new ToolError('tool.browser.act.notAllowed')
    if (ctx.doNeedsPerson?.()) return en('tool.browser.doNeedsPerson')
    const begun = await ask(ctx, { action: 'browser.secret.begin', run: runOf(ctx), ref, label })
    if (!begun.secret) throw new ToolError('tool.browser.failed')
    // The card names the page's origin as main saw it; the value goes window or Telegram -> main -> the page (054, 037 AC-3.10, AC-3.12).
    const outcome = await ctx.inputs.raise(
      { kind: 'secret', requestId: begun.secret.requestId, label: { key: 'browser.secret.card.title', params: { label } }, destination: { host: begun.secret.origin } },
      ctx.inputOrigin ?? 'desktop',
      ctx.signal
    )
    return en(outcome === 'given' ? 'tool.browser.secret.typed' : outcome === 'cancelled' ? 'tool.browser.secret.cancelled' : 'tool.browser.secret.expired')
  }
})

// The snapshot a call's card was built from, by the call's own input object: validate, preview, standingAllow and run share it.
const snapshots = new WeakMap<object, { snapshot: Snapshot; standing?: boolean }>()

function viewOf(kind: 'submit' | 'upload', snapshot: Snapshot): BrowserSubmitView {
  const eligible = standingAllowed([{ host: snapshot.pageHost, kind }], { kind, pageHost: snapshot.pageHost, control: snapshot.card.control, otherSite: snapshot.card.otherSite, enteredBlocked: snapshot.enteredBlocked })
  return {
    kind,
    ...snapshot.card,
    ...(snapshot.file ? { fileName: snapshot.file.name, fileSize: snapshot.file.size } : {}),
    ...(eligible ? { siteAllow: { host: snapshot.pageHost, kind } } : {})
  }
}

const previewOf = (kind: 'submit' | 'upload') => async (input: object): Promise<PendingApproval['preview']> => {
  const taken = snapshots.get(input)
  return taken ? { browserSubmit: viewOf(kind, taken.snapshot) } : undefined
}

const standingOfCall = (kind: 'submit' | 'upload') => (input: object, ctx: ToolContext): boolean => {
  const taken = snapshots.get(input)
  if (!taken) return false
  const { snapshot } = taken
  const allowed = standingAllowed(ctx.settings.browser.alwaysAllow, { kind, pageHost: snapshot.pageHost, control: snapshot.card.control, otherSite: snapshot.card.otherSite, enteredBlocked: snapshot.enteredBlocked })
  if (allowed) taken.standing = true
  return allowed
}

export const browserSubmitTool = defineTool({
  name: 'browser_submit',
  description: 'Sends what was filled in on the page now open, or commits an action (a form, a purchase, a message, a post, a deletion), by clicking the control with the given reference exactly once. The person is shown the site, the control and every value and must allow it (unless they chose to always allow it on that site). Fill the fields first with browser_type and browser_select.',
  risk: 'publish',
  standalone: true,
  auditAction: 'browser.submit',
  previewRequired: true,
  schema: z.object({ ref: z.string().min(1) }),
  async validate(input, ctx) {
    const reply = await ask(ctx, { action: 'browser.submit.snapshot', run: runOf(ctx), ref: input.ref })
    if (!reply.snapshot) throw new ToolError('tool.browser.failed')
    snapshots.set(input, { snapshot: reply.snapshot })
    // Scalars only: the host, the control's role and how many fields (AC-2.7).
    ctx.reportAudit?.({ host: reply.snapshot.pageHost, role: reply.snapshot.role, fields: reply.snapshot.card.fields.length + reply.snapshot.card.moreFields })
  },
  preview: previewOf('submit'),
  standingAllow: standingOfCall('submit'),
  async run(input, ctx) {
    const taken = snapshots.get(input)
    if (!taken) throw new ToolError('tool.browser.failed')
    ctx.reportAudit?.({ outcome: taken.standing ? 'allowed-no-card' : 'allowed' })
    const reply = await ask(ctx, { action: 'browser.submit', run: runOf(ctx), ref: input.ref, snapshotId: taken.snapshot.id })
    return acted(ctx, reply, en('tool.browser.submit.done'))
  }
})

export const browserUploadTool = defineTool({
  name: 'browser_upload',
  description: 'Puts a file in a file field of the page now open, by the field reference and either an attachment id of this conversation or a path inside the working folder. The person is shown the file, its size and the site and must allow it (unless they chose to always allow it on that site). Secret-looking names, programs and files elsewhere are refused.',
  risk: 'publish',
  standalone: true,
  auditAction: 'browser.upload',
  previewRequired: true,
  schema: z.object({ ref: z.string().min(1), attachment_id: z.string().optional(), path: z.string().optional() }),
  async validate(input, ctx) {
    const reply = await ask(ctx, { action: 'browser.upload.snapshot', run: runOf(ctx), ref: input.ref, file: { ...(input.attachment_id ? { attachmentId: input.attachment_id } : {}), ...(input.path ? { path: input.path, workspace: ctx.workspace } : {}) } })
    if (!reply.snapshot) throw new ToolError('tool.browser.failed')
    snapshots.set(input, { snapshot: reply.snapshot })
    // The size and the host, never the name (AC-5.4).
    ctx.reportAudit?.({ host: reply.snapshot.pageHost, role: reply.snapshot.role, size: reply.snapshot.file?.size ?? 0 })
  },
  preview: previewOf('upload'),
  standingAllow: standingOfCall('upload'),
  async run(input, ctx) {
    const taken = snapshots.get(input)
    if (!taken) throw new ToolError('tool.browser.failed')
    ctx.reportAudit?.({ outcome: taken.standing ? 'allowed-no-card' : 'allowed' })
    const reply = await ask(ctx, { action: 'browser.upload', run: runOf(ctx), ref: input.ref, snapshotId: taken.snapshot.id })
    return acted(ctx, reply, en('tool.browser.upload.done'))
  }
})

export const browserActionTools = [browserClickTool, browserTypeTool, browserPressTool, browserSelectTool, browserHandoffTool, browserTypeSecretTool, browserSubmitTool, browserUploadTool]
export const BROWSER_ACTION_TOOL_NAMES: readonly string[] = browserActionTools.map((tool) => tool.name)
