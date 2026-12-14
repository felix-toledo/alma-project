import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { delegateSpec } from '../src/coordinator/agent'
import { readAttachmentTool } from '../src/coordinator/attachments/read-tool'
import { knowledgeTools } from '../src/coordinator/knowledge/tools'
import { AnthropicProvider } from '../src/coordinator/providers/anthropic'
import type { TurnRequest } from '../src/coordinator/providers/types'
import { builtinTools } from '../src/coordinator/tools'
import { browserTools } from '../src/coordinator/tools/browser'
import { browserActionTools } from '../src/coordinator/tools/browser-actions'
import { companyTools } from '../src/coordinator/tools/company'
import { companyAuthoringTools } from '../src/coordinator/tools/company-authoring'
import { emailTools } from '../src/coordinator/tools/email'
import { followUpTool } from '../src/coordinator/tools/followup'
import { homeTools, lookAtImageTool } from '../src/coordinator/tools/home'
import { connectMcpTool } from '../src/coordinator/tools/mcp-connect'
import { routineTools } from '../src/coordinator/tools/routines'
import { getSettingsTool, updateSettingsTool } from '../src/coordinator/tools/settings'
import { sendTelegramTool } from '../src/coordinator/tools/telegram'
import { jsonSchemaOf, type ToolDefinition } from '../src/coordinator/tools/types'
import { endVoiceConversationTool } from '../src/coordinator/tools/voice'
import { webTools } from '../src/coordinator/tools/web'
import { whatsAppTools } from '../src/coordinator/tools/whatsapp'
import type { ChatMessage } from '../src/shared/types'
import { DEFAULT_AGENTS } from '../src/shared/defaults'

// Every tool an agent can be offered (the lists agent.ts builds its tool set from).
const ALL_TOOLS: ToolDefinition[] = [
  ...builtinTools,
  ...knowledgeTools,
  ...routineTools,
  ...webTools,
  sendTelegramTool,
  getSettingsTool,
  lookAtImageTool,
  readAttachmentTool,
  ...homeTools,
  ...emailTools,
  ...whatsAppTools,
  ...companyTools,
  ...companyAuthoringTools,
  connectMcpTool,
  updateSettingsTool,
  followUpTool,
  endVoiceConversationTool,
  ...browserTools,
  ...browserActionTools
] as ToolDefinition[]

describe('tool input schemas', () => {
  // Claude rejects a tool whose input_schema has no top-level type ("tools.N.custom.input_schema.type: Field
  // required"), and OpenAI-style function parameters must be an object too.
  it('every tool schema is an object at the top level', () => {
    const offenders = ALL_TOOLS.filter((t) => jsonSchemaOf(t.schema).type !== 'object').map((t) => t.name)
    expect(offenders).toEqual([])
    expect(delegateSpec(DEFAULT_AGENTS as never).inputSchema.type).toBe('object')
  })

  it('a union schema keeps every variant field and only the fields all variants require', () => {
    const schema = jsonSchemaOf(connectMcpTool.schema)
    const properties = schema.properties as Record<string, Record<string, unknown>>
    expect(Object.keys(properties)).toEqual(expect.arrayContaining(['type', 'name', 'command', 'url']))
    expect(properties.type.enum).toEqual(expect.arrayContaining(['stdio', 'http']))
    expect(schema.required).toEqual(expect.arrayContaining(['type', 'name']))
    expect(schema.required).not.toContain('command')
    expect(schema.required).not.toContain('url')
  })

  it('the tool still validates its input with the real union', () => {
    expect(connectMcpTool.schema.safeParse({ type: 'stdio', name: 'x' }).success).toBe(false)
  })
})

// A stand-in for the Messages API: answers a turn with a short streamed text, or with the 400 the real API returns
// when a replayed thinking block no longer matches the system prompt it was signed under.
type Reply = (body: Record<string, unknown>, headers: IncomingMessage['headers']) => 'ok' | 'signature-error'
const seen: { body: Record<string, unknown>; headers: IncomingMessage['headers'] }[] = []
let reply: Reply = () => 'ok'
let server: Server

function sse(res: ServerResponse): void {
  res.writeHead(200, { 'content-type': 'text/event-stream' })
  const send = (event: string, data: unknown) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)
  send('message_start', {
    type: 'message_start',
    message: { id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-opus-5-5', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 5, output_tokens: 0 } }
  })
  send('content_block_start', { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } })
  send('content_block_delta', { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'hola' } })
  send('content_block_stop', { type: 'content_block_stop', index: 0 })
  send('message_delta', { type: 'message_delta', delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 1 } })
  send('message_stop', { type: 'message_stop' })
  res.end()
}

beforeAll(async () => {
  server = createServer((req, res) => {
    let raw = ''
    req.on('data', (chunk) => {
      raw += chunk
    })
    req.on('end', () => {
      const body = JSON.parse(raw) as Record<string, unknown>
      seen.push({ body, headers: req.headers })
      if (reply(body, req.headers) === 'ok') return sse(res)
      res.writeHead(400, { 'content-type': 'application/json' })
      res.end(
        JSON.stringify({
          type: 'error',
          error: {
            type: 'invalid_request_error',
            message: 'messages.1.content.0: Invalid `signature` in `thinking` block. The block is bound to a different conversation. The `system` prompt differs from the one this block was created with.'
          }
        })
      )
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

afterAll(() => {
  delete process.env.ANTHROPIC_BASE_URL
  server.close()
})

beforeEach(() => {
  seen.length = 0
})

const signedHistory: ChatMessage[] = [
  { role: 'user', content: [{ type: 'text', text: 'hola' }], ts: 0 },
  {
    role: 'assistant',
    provider: 'anthropic',
    raw: [
      { type: 'thinking', thinking: 'resumen', signature: 'sig-from-an-older-system-prompt' },
      { type: 'text', text: 'hola', citations: null }
    ],
    content: [{ type: 'text', text: 'hola' }],
    ts: 0
  },
  { role: 'user', content: [{ type: 'text', text: '¿estás activa?' }], ts: 0 }
]

function turn(messages: ChatMessage[]): TurnRequest {
  return {
    model: 'claude-opus-5-5',
    effort: 'medium',
    system: 'Tuesday, 12/14/2026, 19:05',
    tools: [{ name: connectMcpTool.name, description: 'd', inputSchema: jsonSchemaOf(connectMcpTool.schema) }],
    messages,
    signal: new AbortController().signal,
    onText: () => {},
    onThinking: () => {},
    onToolStart: () => {}
  }
}

const hasThinking = (body: Record<string, unknown>): boolean =>
  (body.messages as { content: unknown }[]).some((m) => Array.isArray(m.content) && m.content.some((b: { type: string }) => b.type === 'thinking'))

describe('Anthropic thinking replay', () => {
  it('asks the API to drop thinking blocks signed under an earlier system prompt', async () => {
    // The real API only refuses a stale block when the request didn't opt into dropping it.
    reply = (body, headers) => {
      const binding = (body.thinking as { block_binding?: { prefix_mismatch_behavior?: string } } | undefined)?.block_binding
      const beta = String(headers['anthropic-beta'] ?? '')
      const optedIn = binding?.prefix_mismatch_behavior === 'drop_block' && beta.includes('thinking-binding-controls-2026-08-01')
      return hasThinking(body) && !optedIn ? 'signature-error' : 'ok'
    }
    const result = await new AnthropicProvider('test-key', 'es').streamTurn(turn(signedHistory))
    expect(result.content).toEqual([{ type: 'text', text: 'hola' }])
    expect(seen).toHaveLength(1)
  })

  it('resends the turn once without thinking when the API still refuses a stale block', async () => {
    reply = (body) => (hasThinking(body) ? 'signature-error' : 'ok')
    const result = await new AnthropicProvider('test-key', 'es').streamTurn(turn(signedHistory))
    expect(result.content).toEqual([{ type: 'text', text: 'hola' }])
    expect(seen).toHaveLength(2)
    expect(hasThinking(seen[1].body)).toBe(false)
    expect(seen[1].body.thinking).toBeUndefined()
  })

  it('does not retry forever: a second refusal reaches the caller', async () => {
    reply = () => 'signature-error'
    await expect(new AnthropicProvider('test-key', 'es').streamTurn(turn(signedHistory))).rejects.toThrow(/signature/)
    expect(seen).toHaveLength(2)
  })
})
