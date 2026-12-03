import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createCredentialStore } from '../src/main/oauth/credentials'

const SENTINEL = 'access-sentinel-not-a-real-token'
let dir = ''
let sealed = true
let undecryptable = new Set<string>()

const seal = (text: string): string | undefined => (sealed ? `enc:${Buffer.from(text.split('').reverse().join('')).toString('base64')}` : undefined)
const open = (cipher: string): string | undefined => {
  if (undecryptable.has(cipher) || !cipher.startsWith('enc:')) return undefined
  return Buffer.from(cipher.slice(4), 'base64').toString().split('').reverse().join('')
}
const make = (name = 'oauth-credentials.json') => createCredentialStore({ file: join(dir, name), seal, open })
const file = (name = 'oauth-credentials.json'): string => join(dir, name)

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'alma-oauth-credentials-'))
  sealed = true
  undecryptable = new Set()
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

describe('credential store', () => {
  it('AC-3.9 (051) tokens are sealed in the credential store and never in settings', () => {
    const store = make()
    store.set('mcp:monday@https://mcp.monday.com', JSON.stringify({ tokens: { access_token: SENTINEL } }))
    expect(store.persistent).toBe(true)
    const disk = readFileSync(file(), 'utf8')
    expect(disk).not.toContain(SENTINEL)
    expect(disk).toContain('mcp:monday@https://mcp.monday.com')
    expect(JSON.parse(disk)).toMatchObject({ version: 1 })
    // a new instance (a restart) reads it back
    expect(make().get('mcp:monday@https://mcp.monday.com')).toContain(SENTINEL)
    expect(make().get('mcp:other@https://x.example')).toBeUndefined()
  })

  it('AC-3.11 (051) with no secure storage nothing is written and the login works for the session', () => {
    sealed = false
    const store = make()
    expect(store.persistent).toBe(false)
    store.set('mcp:a@https://a.example', SENTINEL)
    expect(store.get('mcp:a@https://a.example')).toBe(SENTINEL)
    expect(() => readFileSync(file())).toThrow()
    expect(make().get('mcp:a@https://a.example')).toBeUndefined()
    store.delete('mcp:a@https://a.example')
    expect(store.get('mcp:a@https://a.example')).toBeUndefined()
  })

  it('AC-3.10 (051) delete and deleteWhere remove slots from memory and from the file', () => {
    const store = make()
    store.set('mcp:a@https://one.example', 'x1')
    store.set('mcp:a@https://two.example', 'x2')
    store.set('mcp:ab@https://one.example', 'x3')
    store.set('google:p@https://g.example', 'x4')
    store.deleteWhere('mcp:a@')
    expect(store.get('mcp:a@https://one.example')).toBeUndefined()
    expect(store.get('mcp:a@https://two.example')).toBeUndefined()
    const again = make()
    expect(again.get('mcp:a@https://one.example')).toBeUndefined()
    expect(again.get('mcp:ab@https://one.example')).toBe('x3')
    again.delete('google:p@https://g.example')
    expect(make().get('google:p@https://g.example')).toBeUndefined()
    expect(make().get('mcp:ab@https://one.example')).toBe('x3')
  })

  it('AC-3.9 (051) a corrupt file starts empty without throwing, and the next write works', () => {
    writeFileSync(file(), '{ not json')
    const store = make()
    expect(store.get('anything')).toBeUndefined()
    store.set('mcp:a@https://a.example', 'x')
    expect(make().get('mcp:a@https://a.example')).toBe('x')
    // one bad entry does not take the others with it
    writeFileSync(file('b.json'), JSON.stringify({ version: 1, slots: { good: seal('ok'), bad: 42 } }))
    const second = make('b.json')
    expect(second.get('good')).toBe('ok')
    second.set('new', 'v')
    expect(make('b.json').get('good')).toBe('ok')
  })

  it('AC-3.9 (051) a slot that cannot be opened is kept as it is on the next write', () => {
    const first = make()
    first.set('mcp:a@https://a.example', 'secret-a')
    const cipher = (JSON.parse(readFileSync(file(), 'utf8')) as { slots: Record<string, string> }).slots['mcp:a@https://a.example']
    undecryptable.add(cipher)
    const store = make()
    expect(store.get('mcp:a@https://a.example')).toBeUndefined()
    store.set('mcp:b@https://b.example', 'secret-b')
    undecryptable.clear()
    expect(make().get('mcp:a@https://a.example')).toBe('secret-a')
    expect(make().get('mcp:b@https://b.example')).toBe('secret-b')
  })

  it('AC-3.9 (051) a write that fails throws nothing, keeps the old file and keeps the value for the session', () => {
    const store = make()
    store.set('mcp:a@https://a.example', 'one')
    const before = readFileSync(file(), 'utf8')
    // make the temp file impossible to create: a directory sits where it would go
    mkdirSync(`${file()}.tmp`)
    expect(() => store.set('mcp:b@https://b.example', 'two')).not.toThrow()
    expect(readFileSync(file(), 'utf8')).toBe(before)
    expect(store.get('mcp:b@https://b.example')).toBe('two')
  })
})
