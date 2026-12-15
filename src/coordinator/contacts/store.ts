// contacts-state.json (spec 043 §4): the install salt, one-time codes (hashes), and reply counters. Unknown senders' messages are
// never written here: the inbox lives in memory only (C7, 011 BR-4).
import { randomBytes } from 'node:crypto'
import { copyFileSync, existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import * as z from 'zod/v4'
import { INBOX_CAP } from '../../shared/contacts/limits'
import type { InboxEntry } from '../../shared/contacts/view'

const CodeSchema = z.strictObject({ hash: z.string(), kind: z.enum(['invite', 'bind']), expiresAt: z.number(), spent: z.boolean(), name: z.string().optional() })

const RequestSchema = z.strictObject({
  id: z.string(),
  space: z.string(),
  handle: z.string(),
  name: z.string(),
  summary: z.string(),
  words: z.string(),
  state: z.enum(['pending', 'refused', 'expired', 'allowed', 'reply-ready', 'sent', 'discarded', 'failed']),
  createdAt: z.number(),
  reply: z.string().optional(),
  /** The contact was told the request ended without it (refused or expired): on its next message, never unprompted (BR-5). */
  told: z.boolean().optional()
})

const StateSchema = z.object({
  salt: z.string().default(''),
  codes: z.array(CodeSchema).default([]),
  /** Send times of automatic replies in the last hour, by space. */
  replies: z.record(z.string(), z.array(z.number())).default({}),
  /** `space|senderKey` to the time of the last automatic reply. */
  lastReply: z.record(z.string(), z.number()).default({}),
  /** What the contact agent spent in each space on one day (`dayKey`). */
  spend: z.record(z.string(), z.strictObject({ day: z.string(), usd: z.number() })).default({}),
  /** `space|senderKey` to the thread of that contact's conversation. */
  threads: z.record(z.string(), z.string()).default({}),
  /** Owner requests, with the contact's words: erased with the history (plan §4). */
  requests: z.array(RequestSchema).default([])
})
export type ContactsState = z.infer<typeof StateSchema>

const empty = (): ContactsState => StateSchema.parse({})

export class ContactsStore {
  private current: ContactsState
  private entries: InboxEntry[] = []

  constructor(
    private readonly file: string,
    private readonly log: (line: string) => void,
    private readonly newSalt: () => string = () => randomBytes(16).toString('hex')
  ) {
    this.current = this.load()
    // A run that was in progress when the app closed will never finish.
    this.current = { ...this.current, requests: this.current.requests.map((r) => (r.state === 'allowed' ? { ...r, state: 'failed' as const } : r)) }
    // Created once; every later start reads the same one, so audit keys stay comparable.
    if (!this.current.salt) this.update((s) => ({ ...s, salt: this.newSalt() }))
  }

  get state(): ContactsState {
    return this.current
  }

  update(change: (state: ContactsState) => ContactsState): void {
    this.current = change(this.current)
    this.save()
  }

  inbox(): InboxEntry[] {
    return [...this.entries]
  }

  /** AC-4.4: the 201st drops the oldest. */
  addInbox(entry: InboxEntry): void {
    this.entries = [...this.entries, entry].slice(-INBOX_CAP)
  }

  clearInbox(): void {
    this.entries = []
  }

  removeInbox(id: string): InboxEntry | undefined {
    const found = this.entries.find((e) => e.id === id)
    this.entries = this.entries.filter((e) => e.id !== id)
    return found
  }

  /** «Borrar mi historial»: the file, a leftover temp file and the memory inbox. The salt is made again on the next start. */
  clear(): void {
    this.entries = []
    this.current = empty()
    for (const path of [this.file, `${this.file}.tmp`, `${this.file}.bad`]) {
      try {
        rmSync(path, { force: true })
      } catch (error) {
        this.log(`[contacts] could not erase a state file: ${(error as NodeJS.ErrnoException).code ?? 'unknown'}`)
      }
    }
    this.update((s) => ({ ...s, salt: this.newSalt() }))
  }

  private load(): ContactsState {
    if (!existsSync(this.file)) return empty()
    let raw: unknown
    try {
      raw = JSON.parse(readFileSync(this.file, 'utf8'))
    } catch {
      this.log('[contacts] ignored an unreadable state file')
      this.backup()
      return empty()
    }
    const whole = StateSchema.safeParse(raw)
    if (whole.success) return whole.data
    // One section that does not fit costs only itself.
    const sections = typeof raw === 'object' && raw !== null && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {}
    const bad: string[] = []
    const state = Object.fromEntries(
      Object.entries(StateSchema.shape).map(([key, schema]) => {
        const parsed = schema.safeParse(sections[key])
        if (!parsed.success) bad.push(key)
        return [key, parsed.success ? parsed.data : schema.safeParse(undefined).data]
      })
    ) as ContactsState
    this.log(`[contacts] ignored unreadable state sections: ${bad.join(', ') || 'all'}`)
    this.backup()
    return state
  }

  private backup(): void {
    try {
      copyFileSync(this.file, `${this.file}.bad`)
    } catch {
      // No backup is better than no start.
    }
  }

  private save(): void {
    const tmp = `${this.file}.tmp`
    try {
      writeFileSync(tmp, JSON.stringify(this.current), { encoding: 'utf8', mode: 0o600 })
      renameSync(tmp, this.file)
    } catch (error) {
      this.log(`[contacts] could not save the state: ${(error as NodeJS.ErrnoException).code ?? 'unknown'}`)
    }
  }
}
