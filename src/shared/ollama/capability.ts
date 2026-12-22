export type ToolSupport = 'able' | 'not' | 'unknown'

export interface OllamaModelView {
  name: string
  sizeBytes: number
  tools: ToolSupport
  maxContext?: number
}

// Decided only from the capabilities the server reports (BR-10); anything unreadable is 'unknown'
export function toolSupport(show: unknown): ToolSupport {
  const capabilities = (show as { capabilities?: unknown } | null | undefined)?.capabilities
  if (!Array.isArray(capabilities) || capabilities.length === 0 || !capabilities.every((c) => typeof c === 'string')) return 'unknown'
  return capabilities.includes('tools') ? 'able' : 'not'
}
