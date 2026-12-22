// One fixed Windows PowerShell script reads the Authenticode signature of a file. The script text never depends on the input:
// the path travels in an environment variable, never concatenated into it (the media-session pattern, spec 046).
import { z } from 'zod'
import { run } from '../managed/run'
import { system32 } from '../../shared/system32'

export const SIGNATURE_SCRIPT = `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$s = Get-AuthenticodeSignature -LiteralPath $env:ALMA_SIGN_PATH
$subject = ''
if ($s.SignerCertificate) { $subject = $s.SignerCertificate.Subject }
[pscustomobject]@{ status = [string]$s.Status; subject = $subject } | ConvertTo-Json -Compress
`

const Reply = z.object({ status: z.string(), subject: z.string() })

const TIMEOUT_MS = 60_000

export async function readSignature(exe: string, signal: AbortSignal, deps: { run: typeof run } = { run }): Promise<{ valid: boolean; unsigned: boolean; subject: string }> {
  try {
    const systemRoot = process.env.SystemRoot || 'C:\\Windows'
    const args = ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(SIGNATURE_SCRIPT, 'utf16le').toString('base64')]
    const result = await deps.run(system32('WindowsPowerShell\\v1.0\\powershell.exe'), args, { signal, timeoutMs: TIMEOUT_MS, env: { SystemRoot: systemRoot, ALMA_SIGN_PATH: exe } })
    if (result.code !== 0) return { valid: false, unsigned: false, subject: '' }
    const reply = Reply.safeParse(JSON.parse(result.stdout.toString('utf8').trim()))
    return reply.success ? { valid: reply.data.status === 'Valid', unsigned: reply.data.status === 'NotSigned', subject: reply.data.subject } : { valid: false, unsigned: false, subject: '' }
  } catch {
    return { valid: false, unsigned: false, subject: '' }
  }
}
