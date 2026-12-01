import type { McpServerConfig } from './types'

/** What the settings window sees in place of a header or env value; sent back unchanged it means «keep as is». */
export const MCP_MASK = '••••••••'

const secrets = (config: McpServerConfig): Record<string, string> | undefined => (config.type === 'stdio' ? config.env : config.headers)

/** Applies `fn` to every header / env value; the rest of the config is untouched. */
export function mapMcpSecrets(
  servers: Record<string, McpServerConfig>,
  fn: (value: string, name: string, key: string) => string
): Record<string, McpServerConfig> {
  return Object.fromEntries(
    Object.entries(servers).map(([name, config]) => {
      const values = secrets(config)
      if (!values) return [name, config]
      const mapped = Object.fromEntries(Object.entries(values).map(([key, value]) => [key, fn(typeof value === 'string' ? value : typeof value === 'number' || typeof value === 'boolean' ? String(value) : '', name, key)]))
      return [name, config.type === 'stdio' ? { ...config, env: mapped } : { ...config, headers: mapped }]
    })
  )
}

export const maskMcp = (servers: Record<string, McpServerConfig>): Record<string, McpServerConfig> =>
  mapMcpSecrets(servers, (value) => (value ? MCP_MASK : ''))

/** A value still equal to the mask takes the stored one; with none stored (server renamed, type switched) the patch is rejected rather than saving an empty secret. Anything else is a new value. */
export const unmaskMcp = (patch: Record<string, McpServerConfig>, stored: Record<string, McpServerConfig>): Record<string, McpServerConfig> =>
  mapMcpSecrets(patch, (value, name, key) => {
    if (value !== MCP_MASK) return value
    const kept = stored[name] && secrets(stored[name])?.[key]
    if (!kept) throw new Error(`MCP connector "${name}" has no stored value for "${key}"; enter it again`)
    return kept
  })
