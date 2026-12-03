import type { McpServerConfig } from './types'

/** What the settings window sees in place of a header or env value; sent back unchanged it means «keep as is». */
export const MCP_MASK = '••••••••'

/** The key under which an http entry's own-app secret goes through the same sealing, masking and keeping as a header (spec 051 AC-6.1). */
export const MCP_CLIENT_SECRET_KEY = '(client secret)'

const secrets = (config: McpServerConfig): Record<string, string> | undefined => (config.type === 'stdio' ? config.env : config.headers)

const clientSecretOf = (config: McpServerConfig | undefined): string | undefined => (config?.type === 'http' ? config.clientSecret : undefined)

const secretOf = (config: McpServerConfig | undefined, key: string): string | undefined =>
  key === MCP_CLIENT_SECRET_KEY ? clientSecretOf(config) : config && secrets(config)?.[key]

/** Applies `fn` to every header / env value and to an http `clientSecret`; the rest of the config is untouched. */
export function mapMcpSecrets(
  servers: Record<string, McpServerConfig>,
  fn: (value: string, name: string, key: string) => string
): Record<string, McpServerConfig> {
  return Object.fromEntries(
    Object.entries(servers).map(([name, config]) => {
      const values = secrets(config)
      const withSecret = config.type === 'http' && config.clientSecret ? { ...config, clientSecret: fn(config.clientSecret, name, MCP_CLIENT_SECRET_KEY) } : config
      if (!values) return [name, withSecret]
      const mapped = Object.fromEntries(Object.entries(values).map(([key, value]) => [key, fn(typeof value === 'string' ? value : typeof value === 'number' || typeof value === 'boolean' ? String(value) : '', name, key)]))
      return [name, withSecret.type === 'stdio' ? { ...withSecret, env: mapped } : { ...withSecret, headers: mapped }]
    })
  )
}

export const maskMcp = (servers: Record<string, McpServerConfig>): Record<string, McpServerConfig> =>
  mapMcpSecrets(servers, (value) => (value ? MCP_MASK : ''))

/** A value still equal to the mask takes the stored one; with none stored (server renamed, type switched) the patch is rejected rather than saving an empty secret. Anything else is a new value. */
export const unmaskMcp = (patch: Record<string, McpServerConfig>, stored: Record<string, McpServerConfig>): Record<string, McpServerConfig> =>
  mapMcpSecrets(patch, (value, name, key) => {
    if (value !== MCP_MASK) return value
    const kept = secretOf(stored[name], key)
    if (!kept) throw new Error(`MCP connector "${name}" has no stored value for "${key}"; enter it again`)
    return kept
  })
