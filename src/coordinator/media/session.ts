// Spec 046 Step 1: what Windows says is playing. The script's output is untrusted text: validated here, every field cut (BR-5).
import * as z from 'zod/v4'
import { fold } from '../../shared/music/fold'
import type { MediaStatus } from '../../shared/spotify/types'
import { ToolError } from '../tools/types'

export type MediaCommand = 'play' | 'pause' | 'toggle' | 'next' | 'previous'
export interface MediaSession {
  appId: string
  app: string
  title?: string
  artist?: string
  album?: string
  status: 'playing' | 'paused' | 'stopped' | 'other'
  current: boolean
  can: Record<MediaCommand, boolean>
}

export interface MediaSessionPort {
  sessions(signal: AbortSignal): Promise<MediaSession[]>
  /** `appId` is one the port itself listed; the answer carries the session as it is right after the command. */
  send(appId: string, command: MediaCommand, signal: AbortSignal): Promise<{ result: 'ok' | 'unsupported'; session?: MediaSession }>
}

const MAX_OUTPUT = 100_000
const MAX_SESSIONS = 50
const text = z.string().transform((s) => s.slice(0, 200))
const SessionSchema = z.object({
  appId: text,
  app: text,
  title: text.optional(),
  artist: text.optional(),
  album: text.optional(),
  status: z.enum(['playing', 'paused', 'stopped', 'other']),
  current: z.boolean(),
  can: z.object({ play: z.boolean(), pause: z.boolean(), toggle: z.boolean(), next: z.boolean(), previous: z.boolean() })
})
const ReplySchema = z.object({ result: z.enum(['ok', 'unsupported']).optional(), sessions: z.array(SessionSchema).max(MAX_SESSIONS) })

/** The script prints one JSON object: `{ result?, sessions }`. Malformed or oversized output throws. */
export function parseReply(stdout: string): z.infer<typeof ReplySchema> {
  if (stdout.length > MAX_OUTPUT) throw new ToolError('tool.media.failed')
  return ReplySchema.parse(JSON.parse(stdout.replace(/^\uFEFF/, '')))
}

export const parseSessions = (stdout: string): MediaSession[] => parseReply(stdout).sessions

// A shorter fragment would match almost any app ("o" is in "Spotify").
const MIN_PARTIAL = 3

/** AC-1.5: Windows' current session, or the app the agent named (an exact name, or a part of 3 or more letters); an unknown name lists the apps. */
export function chooseSession(sessions: MediaSession[], app?: string): { kind: 'one'; session: MediaSession } | { kind: 'none' } | { kind: 'noSuchApp'; apps: string[] } {
  if (!sessions.length) return { kind: 'none' }
  if (app === undefined) return { kind: 'one', session: sessions.find((s) => s.current) ?? sessions[0] }
  const wanted = fold(app)
  const found = wanted.length > 0 && wanted.length <= 80 ? sessions.find((s) => fold(s.app) === wanted) ?? (wanted.length >= MIN_PARTIAL ? sessions.find((s) => fold(s.app).includes(wanted)) : undefined) : undefined
  return found ? { kind: 'one', session: found } : { kind: 'noSuchApp', apps: sessions.map((s) => s.app) }
}

/** The answer to the Music tab's `media.status`: which apps have a session and whether each is playing. */
export const toMediaStatus = (sessions: MediaSession[]): MediaStatus => ({
  sessions: sessions.map((s) => ({ app: s.app, ...(s.title ? { title: s.title } : {}), playing: s.status === 'playing' }))
})
