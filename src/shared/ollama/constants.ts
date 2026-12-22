export const OLLAMA_PORT = 21434
export const OLLAMA_LOOPBACK = '127.0.0.1'
export const OLLAMA_MODEL_DISK_MARGIN_GIB = 2
export const OLLAMA_WARN_BELOW_RAM_GIB = 8
// Kept, unused in 1.0.0: Windows has no reliable video-memory reading (spec 061 table, D8)
export const OLLAMA_WARN_BELOW_VRAM_GIB = 4
export const OLLAMA_START_TIMEOUT_SECONDS = 90
export const OLLAMA_IDLE_STOP_MINUTES = 10
export const OLLAMA_CONTEXT_TOKENS = { small: 16384, medium: 32768, large: 65536 } as const
export const OLLAMA_CONTEXT_NOTICE_PERCENT = 90

export const GIB = 1024 ** 3

export function ollamaBaseUrl(): string {
  return `http://${OLLAMA_LOOPBACK}:${OLLAMA_PORT}/v1`
}

/** The server's own address, without the /v1 of the compatible API. */
export const ollamaOrigin = (): string => `http://${OLLAMA_LOOPBACK}:${OLLAMA_PORT}`
