import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// The phone keeps the app shell in the service worker's cache under the name SHELL. A change to the phone app that ships
// under the same name never reaches an installed phone (it cost us a round on 2026-11-28).
// When this test fails: bump SHELL in src/remote-client/public/sw.js, then copy the new name and hash here.
const LOCK = { shell: 'alma-shell-v15', hash: '2236bee43ad70721' }

const root = join(process.cwd(), 'src')
// The phone app and the shared folders its bundle is built from (the ones it imports at run time).
const dirs = ['remote-client', 'shared/attach', 'shared/remote'].map((d) => join(root, d))
const files = (dir: string): string[] => readdirSync(dir).flatMap((name) => (statSync(join(dir, name)).isDirectory() ? files(join(dir, name)) : [join(dir, name)]))

/** Hash of every phone-app source, line endings normalised, with the SHELL line itself left out. */
function sourcesHash(): string {
  const hash = createHash('sha256')
  for (const file of dirs.flatMap(files).sort()) {
    const text = readFileSync(file, 'utf8').replace(/\r\n/g, '\n').replace(/^const SHELL = .*$/m, '')
    hash.update(`${file.slice(root.length)}\n${text}\n`)
  }
  return hash.digest('hex').slice(0, 16)
}

describe('the phone app and its service-worker cache name move together', () => {
  it('a change to the phone app (src/remote-client, shared/attach, shared/remote) needs a new SHELL name in sw.js', () => {
    const shell = /const SHELL = '([^']+)'/.exec(readFileSync(join(root, 'remote-client', 'public', 'sw.js'), 'utf8'))?.[1]
    expect({ shell, hash: sourcesHash() }).toEqual(LOCK)
  })
})
