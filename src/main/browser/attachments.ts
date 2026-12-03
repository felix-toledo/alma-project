// The attachment store of 030 seen from main (spec 037 AC-5.1, AC-5.2): downloads go in and uploads come out through the same `<inbox>/attachments/<id>/<name>` plus `<id>.json` layout the coordinator's store reads.
// Main may not import the coordinator, so the layout is written here with the shared rules; the coordinator's `lookup` finds what is saved.
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { classifyFile } from '../../shared/attach/classify'
import { storedFileName } from '../../shared/attach/names'
import type { BrowserAttachments } from './manager'

interface Record {
  id: string
  threadId: string
  originalName: string
  storedName: string
  size: number
  kind: 'image' | 'text' | 'pdf' | 'office'
  createdAt: number
  removedAt?: number
}

const REFUSED = 'refused'
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

export function fileAttachments(root: string, now: () => number = Date.now): BrowserAttachments {
  const recordOf = (id: string): Record | undefined => {
    if (!ID.test(id)) return undefined
    try {
      const record = JSON.parse(readFileSync(join(root, `${id}.json`), 'utf8')) as Record
      return record.removedAt === undefined ? record : undefined
    } catch {
      return undefined
    }
  }
  const pathOf = (threadId: string, id: string): string | undefined => {
    const record = recordOf(id)
    const path = record && record.threadId === threadId ? join(root, record.id, record.storedName) : undefined
    return path && existsSync(path) ? path : undefined
  }
  return {
    async save(threadId, file) {
      const verdict = classifyFile(file.name, file.bytes, file.bytes.length)
      if (!verdict.ok) throw new Error(REFUSED)
      const record: Record = { id: randomUUID(), threadId, originalName: file.name, storedName: storedFileName(file.name), size: file.bytes.length, kind: verdict.kind, createdAt: now() }
      mkdirSync(join(root, record.id), { recursive: true })
      writeFileSync(join(root, record.id, record.storedName), file.bytes, { mode: 0o600 })
      writeFileSync(join(root, `${record.id}.json`), JSON.stringify(record))
      return { id: record.id, name: file.name, size: record.size }
    },
    has: (threadId, id) => pathOf(threadId, id) !== undefined,
    ids(threadId) {
      try {
        return readdirSync(root)
          .filter((name) => name.endsWith('.json'))
          .map((name) => name.slice(0, -'.json'.length))
          .filter((id) => recordOf(id)?.threadId === threadId)
      } catch {
        return []
      }
    },
    pathOf,
    async info(path) {
      return { name: basename(path), size: statSync(path).size }
    }
  }
}
