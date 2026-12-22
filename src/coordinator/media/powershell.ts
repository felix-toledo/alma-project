// Spec 046 Step 1: one fixed Windows PowerShell 5.1 script reads and drives the media sessions through WinRT. The script text never
// depends on the input (BR-4): the only inputs are three environment variables, never concatenated into it.
import { execFile } from 'node:child_process'
import { ToolError } from '../tools/types'
import { type MediaCommand, type MediaSession, type MediaSessionPort, parseReply } from './session'

export interface PowerShellRun {
  exec(file: string, args: string[], opts: { env: Record<string, string>; signal: AbortSignal; timeoutMs: number }): Promise<{ code: number; stdout: string }>
}

export const MEDIA_TIMEOUT_MS = 5000

// ALMA_MEDIA_MODE is `list` or `send`; ALMA_MEDIA_APP is an app id the script itself listed; ALMA_MEDIA_COMMAND is one of the five commands.
export const WINRT_SCRIPT = `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime]
$null = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties, Windows.Media.Control, ContentType = WindowsRuntime]
$asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1' })[0]
# One budget for the whole script, below the kill timer of the caller, not a wait per call.
$clock = [System.Diagnostics.Stopwatch]::StartNew()
function Wait-Op($op, $type) {
  $task = $asTask.MakeGenericMethod($type).Invoke($null, @($op))
  $left = 3500 - $clock.ElapsedMilliseconds
  if ($left -le 0 -or -not $task.Wait([int]$left)) { throw 'timeout' }
  $task.Result
}
function Name-Of($id) {
  $n = ($id -replace '^.*!', '') -replace '\\.exe$', ''
  if ($n -match '_') { $n = ($n -split '_')[0] }
  if ($n -match '\\.') { $n = ($n -split '\\.')[-1] }
  $n
}
$manager = Wait-Op ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])
$currentId = $null
if ($manager.GetCurrentSession()) { $currentId = $manager.GetCurrentSession().SourceAppUserModelId }
function Describe($s) {
  $info = $s.GetPlaybackInfo()
  $c = $info.Controls
  $props = Wait-Op ($s.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])
  $status = switch ([int]$info.PlaybackStatus) { 4 { 'playing' } 5 { 'paused' } 3 { 'stopped' } default { 'other' } }
  $item = [ordered]@{
    appId = [string]$s.SourceAppUserModelId
    app = [string](Name-Of $s.SourceAppUserModelId)
    status = $status
    current = ($s.SourceAppUserModelId -eq $currentId)
    can = [ordered]@{ play = [bool]$c.IsPlayEnabled; pause = [bool]$c.IsPauseEnabled; toggle = [bool]$c.IsPlayPauseToggleEnabled; next = [bool]$c.IsNextEnabled; previous = [bool]$c.IsPreviousEnabled }
  }
  if ($props.Title) { $item.title = [string]$props.Title }
  if ($props.Artist) { $item.artist = [string]$props.Artist }
  if ($props.AlbumTitle) { $item.album = [string]$props.AlbumTitle }
  $item
}
$result = $null
if ($env:ALMA_MEDIA_MODE -eq 'send') {
  $target = $manager.GetSessions() | Where-Object { $_.SourceAppUserModelId -eq $env:ALMA_MEDIA_APP } | Select-Object -First 1
  if (-not $target) { throw 'no such session' }
  $can = (Describe $target).can
  $key = $env:ALMA_MEDIA_COMMAND
  if (-not $can.Contains($key)) { throw 'bad command' }
  if (-not $can[$key]) { $result = 'unsupported' }
  else {
    $call = switch ($key) { 'play' { $target.TryPlayAsync() } 'pause' { $target.TryPauseAsync() } 'toggle' { $target.TryTogglePlayPauseAsync() } 'next' { $target.TrySkipNextAsync() } 'previous' { $target.TrySkipPreviousAsync() } }
    $result = if (Wait-Op $call ([bool])) { 'ok' } else { 'unsupported' }
    Start-Sleep -Milliseconds 300
  }
}
$sessions = @($manager.GetSessions() | ForEach-Object { try { Describe $_ } catch { } })
$out = [ordered]@{ sessions = $sessions }
if ($result) { $out.result = $result }
$out | ConvertTo-Json -Compress -Depth 6
`

/** The real runner: `execFile` with the kill timer and a small environment (no secret of Alma's travels to the child). */
export const realPowerShellRun: PowerShellRun = {
  exec(file, args, opts) {
    const keep = ['SystemRoot', 'windir', 'PATH', 'TEMP', 'TMP', 'USERPROFILE', 'APPDATA', 'LOCALAPPDATA']
    const base = Object.fromEntries(keep.flatMap((k) => (process.env[k] === undefined ? [] : [[k, process.env[k] as string]])))
    const exe = file === 'powershell.exe' && process.env.SystemRoot ? `${process.env.SystemRoot}\\System32\\WindowsPowerShell\\v1.0\\powershell.exe` : file
    return new Promise((resolve) => {
      execFile(exe, args, { env: { ...base, ...opts.env }, signal: opts.signal, timeout: opts.timeoutMs, killSignal: 'SIGKILL', windowsHide: true, maxBuffer: 1_000_000, encoding: 'utf8' }, (error, stdout) => {
        const code = error ? (typeof (error as NodeJS.ErrnoException).code === 'number' ? ((error as NodeJS.ErrnoException).code as unknown as number) : 1) : 0
        resolve({ code, stdout: String(stdout) })
      })
    })
  }
}

export function createMediaSessionPort(deps: { run: PowerShellRun; platform: string }): MediaSessionPort {
  const fail = (cause?: unknown): ToolError => new ToolError('tool.media.failed', undefined, { cause })
  const run = async (env: Record<string, string>, signal: AbortSignal): Promise<ReturnType<typeof parseReply>> => {
    signal.throwIfAborted()
    if (deps.platform !== 'win32') throw fail()
    const args = ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(WINRT_SCRIPT, 'utf16le').toString('base64')]
    // The runner kills the process at the same limit; this guard covers a runner that does not (a fake, or one that hangs).
    let timer: ReturnType<typeof setTimeout> | undefined
    const guard = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(fail()), MEDIA_TIMEOUT_MS)
    })
    try {
      const out = await Promise.race([deps.run.exec('powershell.exe', args, { env, signal, timeoutMs: MEDIA_TIMEOUT_MS }), guard])
      if (out.code !== 0) throw fail()
      return parseReply(out.stdout)
    } catch (error) {
      if (signal.aborted) throw error
      throw error instanceof ToolError ? error : fail(error)
    } finally {
      clearTimeout(timer)
    }
  }
  return {
    async sessions(signal) {
      return (await run({ ALMA_MEDIA_MODE: 'list' }, signal)).sessions
    },
    async send(appId, command: MediaCommand, signal) {
      const reply = await run({ ALMA_MEDIA_MODE: 'send', ALMA_MEDIA_APP: appId, ALMA_MEDIA_COMMAND: command }, signal)
      const session: MediaSession | undefined = reply.sessions.find((s) => s.appId === appId)
      return { result: reply.result ?? 'unsupported', ...(session ? { session } : {}) }
    }
  }
}
