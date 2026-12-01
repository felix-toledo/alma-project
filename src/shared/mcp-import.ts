import type { McpServerConfig } from './types'

/** Env and header values must be strings: numbers and booleans are written as text, anything else is dropped. */
function stringValues(value: unknown): Record<string, string> {
  if (typeof value !== 'object' || value === null) return {}
  return Object.fromEntries(Object.entries(value).flatMap(([k, v]) => (['string', 'number', 'boolean'].includes(typeof v) ? [[k, String(v)]] : [])))
}

/** Accepts the common `mcp.json` shape: { "mcpServers": { name: {command,args,env} | {url,headers} } }. */
export function importMcpJson(text: string): Record<string, McpServerConfig> {
  const parsed = JSON.parse(text) as Record<string, unknown>
  const servers = (parsed.mcpServers ?? parsed) as Record<string, unknown>
  const out: Record<string, McpServerConfig> = {}
  for (const [name, value] of Object.entries(servers)) {
    if (typeof value !== 'object' || value === null) continue
    const raw = value as Record<string, unknown>
    const tools = Array.isArray(raw.tools) ? { tools: raw.tools.map(String) } : {}
    if (typeof raw.url === 'string') {
      out[name] = { type: 'http', url: raw.url, headers: stringValues(raw.headers), enabled: true, ...tools }
    } else if (typeof raw.command === 'string') {
      out[name] = {
        type: 'stdio',
        command: raw.command,
        args: Array.isArray(raw.args) ? raw.args.map(String) : [],
        env: stringValues(raw.env),
        ...(typeof raw.cwd === 'string' ? { cwd: raw.cwd } : {}),
        enabled: true,
        ...tools
      }
    }
  }
  return out
}
