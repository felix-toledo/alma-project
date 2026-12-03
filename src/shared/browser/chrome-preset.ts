// The Chrome DevTools add-on preset of Settings → MCP connectors (spec 037 AC-7.2). Pure.
import type { McpServerConfig } from '../types'

export const CHROME_MCP = 'chrome-devtools'

// `--no-usage-statistics` is assumed accepted by the pinned version (spike T1 not run, plan §8 V-6): a manual check owes the answer.
export const chromePresetServer = (): McpServerConfig => ({ type: 'stdio', command: 'npx', args: ['-y', 'chrome-devtools-mcp@1.11.0', '--no-usage-statistics'], enabled: true })

/** Adds the preset only when there is no entry of that name: one the person already has is never changed. */
export const withChromePreset = (servers: Record<string, McpServerConfig>): Record<string, McpServerConfig> => (servers[CHROME_MCP] ? servers : { ...servers, [CHROME_MCP]: chromePresetServer() })
