import { createHash } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { rename, rm } from 'node:fs/promises'
import { once } from 'node:events'

export type DownloadFailure = 'host' | 'http' | 'truncated' | 'aborted' | 'tooLarge'

export class DownloadError extends Error {
  constructor(readonly kind: DownloadFailure, message: string) {
    super(message)
  }
}

export interface DownloadOptions {
  signal: AbortSignal
  onBytes(n: number): void
  fetch: typeof fetch
  /** Asked for the first address and for every redirect hop. */
  allowHost(url: string): boolean
  /** More bytes than this is not the file that was asked for: the download stops. */
  maxBytes?: number
}

const MAX_HOPS = 5

/** Streams a body to `dest` through `dest.part`, hashing the bytes written; the file appears only if every announced byte arrived. */
export async function downloadToFile(url: string, dest: string, options: DownloadOptions): Promise<{ sha256: string; bytes: number }> {
  const part = `${dest}.part`
  let out: ReturnType<typeof createWriteStream> | undefined
  try {
    let current = url
    let response: Response | undefined
    for (let hop = 0; hop <= MAX_HOPS; hop++) {
      if (!options.allowHost(current)) throw new DownloadError('host', 'download host not allowed')
      response = await options.fetch(current, { redirect: 'manual', signal: options.signal })
      const location = response.status >= 300 && response.status < 400 ? response.headers.get('location') : null
      if (!location) break
      await response.body?.cancel().catch(() => {})
      current = new URL(location, current).href
      response = undefined
    }
    if (!response) throw new DownloadError('http', 'too many redirects')
    if (!response.ok || !response.body) throw new DownloadError('http', `download answered ${response.status}`)
    const announced = Number(response.headers.get('content-length'))
    const hash = createHash('sha256')
    let bytes = 0
    out = createWriteStream(part)
    const failed = once(out, 'error').then(([error]) => Promise.reject(error))
    failed.catch(() => {})
    for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
      if (options.signal.aborted) throw new DownloadError('aborted', 'download aborted')
      hash.update(chunk)
      if (!out.write(chunk)) await Promise.race([once(out, 'drain'), failed])
      bytes += chunk.length
      if (options.maxBytes !== undefined && bytes > options.maxBytes) throw new DownloadError('tooLarge', 'download larger than expected')
      options.onBytes(chunk.length)
    }
    out.end()
    await Promise.race([once(out, 'finish'), failed])
    if (Number.isFinite(announced) && announced > 0 && bytes !== announced) throw new DownloadError('truncated', `download ended after ${bytes} of ${announced} bytes`)
    await rename(part, dest)
    return { sha256: hash.digest('hex'), bytes }
  } catch (error) {
    // Windows keeps the file locked until the stream has closed
    if (out && !out.closed) {
      out.destroy()
      await once(out, 'close')
    }
    await rm(part, { force: true })
    throw error
  }
}
