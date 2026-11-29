import { Fragment, useMemo, useState } from 'react'
import type { Answer } from '../../../shared/initiative/feedback'
import type { Block, ChatMessage, PendingApproval, Thread } from '../../../shared/types'
import type { Draft } from '../lib/state'
import { splitMessage } from '../../../shared/attachments'
import { draftToolsView, hasPersonOutput, planToolSlots, type ToolBlockView } from '../../../shared/chat/toolActivity'
import { initiativeFooter } from '../../../shared/initiative/footer'
import { useLanguage, useT } from '../i18n/useT'
import { request } from '../lib/coordinator'
import { SentAttachments } from './AttachmentChips'
import { Markdown } from './Markdown'
// biome-ignore lint/suspicious/noImportCycles: tool cards render nested message lists (sub-agent runs)
import { ToolCard } from './ToolCard'
import { ChevronDown, ChevronRight, Sparkles } from 'lucide-react'
import { Icon } from '../umbra/Icon'

type ToolResult = Extract<Block, { type: 'tool_result' }>

interface Props {
  thread: Thread
  messages: ChatMessage[]
  draft?: Draft
  drafts: Record<string, Draft>
  approvals: PendingApproval[]
  running: boolean
  showToolActivity: boolean
}

function Thinking({ text, live }: { text: string; live?: boolean }): React.JSX.Element {
  const t = useT()
  const [open, setOpen] = useState(false)
  return (
    <div className="thinking">
      <button className="thinking-toggle" onClick={() => setOpen(!open)}>
        {live ? <span className="spinner" /> : <Icon icon={Sparkles} size="sm" />} {t('chat.reasoning')} {open ? <Icon icon={ChevronDown} size="sm" /> : <Icon icon={ChevronRight} size="sm" />}
      </button>
      {open && <div className="thinking-body">{text}</div>}
    </div>
  )
}

/** Why Alma wrote this on its own, and the three answers (spec 035 AC-4.1): the same small ghost buttons as the approval card, no toast. */
function InitiativeFooter({ message }: { message: ChatMessage }): React.JSX.Element | null {
  const language = useLanguage()
  const [local, setLocal] = useState<Answer>()
  const footer = initiativeFooter(message, language, local)
  if (!footer || !message.initiative) return null
  const { id } = message.initiative
  const answer = (value: Answer): void => {
    setLocal(value)
    void request({ method: 'initiative.feedback', id, answer: value })
  }
  return (
    <div className="row">
      <span className="muted small">{footer.why}</span>
      {footer.actions.map((action) => (
        <button key={action.answer} className="ghost small touch-target" onClick={() => answer(action.answer)}>
          {action.label}
        </button>
      ))}
    </div>
  )
}

export function MessageList({ thread, messages, draft, drafts, approvals, running, showToolActivity }: Props): React.JSX.Element {
  const t = useT()
  const language = useLanguage()
  // Messages whose folded tool cards the person opened (spec 040 AC-2.7); never saved.
  const [unfolded, setUnfolded] = useState<Set<number>>(new Set())
  const results = useMemo(() => {
    const map = new Map<string, ToolResult>()
    for (const message of messages) {
      for (const block of message.content) if (block.type === 'tool_result') map.set(block.tool_use_id, block)
    }
    return map
  }, [messages])

  const committedToolIds = useMemo(
    () => new Set(messages.flatMap((m) => m.content.filter((b) => b.type === 'tool_use').map((b) => (b as { id: string }).id))),
    [messages]
  )

  const renderTool = (block: Extract<Block, { type: 'tool_use' }>): React.JSX.Element => (
    <ToolCard
      key={block.id}
      thread={thread}
      use={block}
      result={results.get(block.id)}
      state={thread.toolStates[block.id]}
      approval={approvals.find((a) => a.toolUseId === block.id)}
      drafts={drafts}
      approvals={approvals}
      showToolActivity={showToolActivity}
    />
  )

  const toolView = (block: Extract<Block, { type: 'tool_use' }>): ToolBlockView => ({
    id: block.id,
    status: thread.toolStates[block.id]?.status,
    hasPendingApproval: approvals.some((a) => a.toolUseId === block.id || (block.name === 'delegate_task' && !!thread.subagents[block.id] && a.subagentId === thread.subagents[block.id].id)),
    hasPersonOutput: hasPersonOutput(block, results.get(block.id), language)
  })

  const uncommitted = draft?.tools.filter((tool) => !committedToolIds.has(tool.id)) ?? []
  const draftView = draftToolsView(uncommitted.length, showToolActivity)
  const last = messages[messages.length - 1]
  const waitingForModel = running && !draft && (!last || last.role === 'user')

  return (
    <div className="message-list">
      {messages.map((message, index) => {
        if (message.role === 'user') {
          const text = message.content.filter((b) => b.type === 'text').map((b) => (b as { text: string }).text).join('\n')
          // an attachment-only message has no text but still shows what was sent (spec 030 AC-2.7)
          if (!text && !message.attachments?.length) return null
          const sent = splitMessage(text)
          return (
            <div key={index} className="msg user">
              <div className="bubble">
                {sent.text}
                {sent.count > 0 && (
                  <details className="sent-attachments">
                    <summary>{t('chat.attachmentsFolded', { count: sent.count })}</summary>
                    <pre>{sent.attachments}</pre>
                  </details>
                )}
                {message.attachments && message.attachments.length > 0 && <SentAttachments items={message.attachments} />}
              </div>
            </div>
          )
        }
        const uses = message.content.filter((b): b is Extract<Block, { type: 'tool_use' }> => b.type === 'tool_use')
        const open = unfolded.has(index)
        const slots = planToolSlots(uses.map(toolView), showToolActivity, open)
        const toggle = (): void => setUnfolded((set) => {
          const next = new Set(set)
          if (!next.delete(index)) next.add(index)
          return next
        })
        return (
          <div key={index} className="msg assistant">
            {message.content.map((block, i) => {
              if (block.type === 'thinking') return <Thinking key={i} text={block.thinking} />
              if (block.type === 'text') return <Markdown key={i} text={block.text} />
              if (block.type !== 'tool_use') return null
              const slot = slots[uses.indexOf(block)]
              return (
                <Fragment key={block.id}>
                  {slot.summary &&
                    (slot.summary.live ? (
                      <div className="working">
                        <span className="spinner" /> {t('chat.tools.working')}
                      </div>
                    ) : (
                      <button className="thinking-toggle touch-target" onClick={toggle} aria-expanded={open}>
                        {t('chat.tools.used', { count: slot.summary.count })} {open ? <Icon icon={ChevronDown} size="sm" /> : <Icon icon={ChevronRight} size="sm" />}
                      </button>
                    ))}
                  {slot.card && renderTool(block)}
                </Fragment>
              )
            })}
            {message.notice && <div className="notice">{message.notice}</div>}
            <InitiativeFooter message={message} />
          </div>
        )
      })}

      {draft && (
        <div className="msg assistant live">
          {draft.thinking && !draft.text && draft.tools.length === 0 && <Thinking text={draft.thinking} live />}
          {draft.text && <Markdown text={draft.text} />}
          {draftView === 'line' && (
            <div className="working">
              <span className="spinner" /> {t('chat.tools.working')}
            </div>
          )}
          {draftView === 'cards' &&
            uncommitted.map((tool) => (
              <div key={tool.id} className="tool-card pending">
                <div className="tool-head">
                  <span className="spinner" /> <strong>{tool.name}</strong> <span className="muted">{t('chat.preparing')}</span>
                </div>
              </div>
            ))}
        </div>
      )}

      {waitingForModel && (
        <div className="msg assistant">
          <div className="working">
            <span className="spinner" /> {t('chat.thinking')}
          </div>
        </div>
      )}
    </div>
  )
}
