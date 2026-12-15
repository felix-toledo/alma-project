// The paced sender (spec 043 AC-6.1, AC-6.6): read, wait, "composing", send; never a fixed delay, and nothing late.
// Socket, sleep and random are injected so a test drives it with a fake clock.
import { planReply } from '../../shared/contacts/pacing'

export interface PacedSocket {
  sendMessage(jid: string, content: { text: string }): Promise<{ key?: { id?: string | null } } | undefined>
  readMessages(keys: { remoteJid: string; id: string; participant?: string }[]): Promise<unknown>
  sendPresenceUpdate(type: 'composing' | 'paused', jid: string): Promise<unknown>
}

export interface PacedDeps {
  /** The live socket, or null while the channel is offline. */
  socket(): PacedSocket | null
  /** Resolves false when `signal` aborted first. */
  sleep(ms: number, signal: AbortSignal): Promise<boolean>
  random(): number
}

export interface PacedMessage {
  jid: string
  text: string
  /** The inbound message being answered: marked read only because Alma is going to answer (Q14). */
  readKey?: { remoteJid: string; id: string; participant?: string }
  signal: AbortSignal
}

/** `sent` carries the id of what went out, so the channel can recognise its own message later. */
export async function sendPaced(deps: PacedDeps, message: PacedMessage): Promise<{ result: 'sent'; id?: string } | { result: 'dropped' }> {
  const dropped = { result: 'dropped' } as const
  const socket = deps.socket()
  if (!socket || message.signal.aborted) return dropped
  // The same socket all the way: a reconnect in the middle is a new socket, and a reply that waited through it is stale.
  const stillHere = (): boolean => deps.socket() === socket && !message.signal.aborted
  try {
    if (message.readKey) await socket.readMessages([message.readKey])
    const plan = planReply({ chars: message.text.length, random: deps.random })
    if (!(await deps.sleep(plan.waitMs, message.signal)) || !stillHere()) return dropped
    await socket.sendPresenceUpdate('composing', message.jid)
    if (!(await deps.sleep(plan.typingMs, message.signal)) || !stillHere()) return dropped
    await socket.sendPresenceUpdate('paused', message.jid)
    const sent = await socket.sendMessage(message.jid, { text: message.text })
    return { result: 'sent', ...(sent?.key?.id ? { id: sent.key.id } : {}) }
  } catch {
    // A socket that fails mid-way means the reply is not sent late, by anyone.
    return dropped
  }
}
