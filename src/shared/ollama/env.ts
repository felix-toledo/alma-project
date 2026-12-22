import { OLLAMA_LOOPBACK, OLLAMA_PORT } from './constants'

// Built from nothing (D1): a person's own OLLAMA_* settings or proxies never reach Alma's copy, and the
// server's home is Alma's folder, so the person's ~/.ollama is neither read nor written.
export function serverEnv(input: { base: Record<string, string | undefined>; modelsDir: string; homeDir: string; contextTokens: number }): Record<string, string> {
  const pick = (name: string): string | undefined => {
    const key = Object.keys(input.base).find((k) => k.toLowerCase() === name.toLowerCase())
    return key === undefined ? undefined : input.base[key]
  }
  const systemRoot = pick('SystemRoot') || 'C:\\Windows'
  const temp = pick('TEMP') || `${systemRoot}\\Temp`
  return {
    OLLAMA_HOST: `${OLLAMA_LOOPBACK}:${OLLAMA_PORT}`,
    OLLAMA_NO_CLOUD: '1',
    OLLAMA_MODELS: input.modelsDir,
    OLLAMA_CONTEXT_LENGTH: String(input.contextTokens),
    USERPROFILE: input.homeDir,
    HOME: input.homeDir,
    SystemRoot: systemRoot,
    TEMP: temp,
    TMP: pick('TMP') || temp,
    PATH: `${systemRoot}\\System32`,
  }
}
