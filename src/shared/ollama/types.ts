export type OllamaArch = 'x64' | 'arm64'

export interface PinnedProgram {
  version: string
  file: string
  zipSha256: string
  zipBytes: number
  exeSha256: string
  unzippedBytes: number
  signer: { cn: 'Ollama Inc.' }
}

export type OllamaState = 'not-installed' | 'installing' | 'stopped' | 'starting' | 'running' | 'error'

export type OllamaFailure =
  | 'offline' | 'download' | 'sizeUnreadable' | 'untrusted' | 'noDisk' | 'unzip' | 'portTakenOllama' | 'portTakenOther'
  | 'startTimeout' | 'crashed' | 'notPinned' | 'missingFiles' | 'unsupported'

export type OllamaEvent =
  | { type: 'install' } | { type: 'confirmed' } | { type: 'declined' } | { type: 'installed' }
  | { type: 'installFailed'; failure: OllamaFailure } | { type: 'cancelled'; hadProgram: boolean }
  | { type: 'start' } | { type: 'healthy' } | { type: 'startFailed'; failure: OllamaFailure }
  | { type: 'stop' } | { type: 'died' } | { type: 'uninstalled' }

/** The only thing the coordinator sends main to confirm; main derives host, file and version itself (plan §3.5). */
export interface OllamaConfirmRequest {
  action: 'ollama.confirm'
  kind: 'install' | 'update'
  arch: OllamaArch
  bytes: number
}

/** What the window may ask of the local model server (plan §3.5). The coordinator validates each again. */
export type OllamaRequest =
  | { method: 'ollama.status' }
  | { method: 'ollama.install' }
  | { method: 'ollama.update' }
  | { method: 'ollama.cancel' }
  | { method: 'ollama.start' }
  | { method: 'ollama.stop' }
  | { method: 'ollama.test' }
  | { method: 'ollama.models' }
  | { method: 'ollama.pull'; model: string }
  | { method: 'ollama.pullCancel' }
  | { method: 'ollama.remove'; model: string }
  | { method: 'ollama.setDefault'; model: string }
  | { method: 'ollama.uninstall'; deleteModels: boolean }
