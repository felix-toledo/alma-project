import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, expectTypeOf, it } from 'vitest'
import { erasePersonalFiles, exportPersonalData } from '../src/coordinator/privacy'
import { BUILTIN_TOOLS, PROVIDER_NAMES, defaultSettings } from '../src/shared/defaults'
import { ECONOMY_MODELS } from '../src/shared/dream/model'
import { PRICES, costOf } from '../src/shared/company'
import { isPrivateHost } from '../src/shared/private-host'
import { SEE_PROVIDERS } from '../src/shared/images/models'
import { ONBOARDING_PROVIDERS } from '../src/shared/onboarding/providers'
import { AGENT_FIELDS, SECTION_STATUS, SETTINGS_REGISTRY, settingDef } from '../src/shared/settings-registry'
import type { CloudProviderId, ProviderId, SecretProviderId, Settings } from '../src/shared/types'

const source = (path: string): string => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

describe('ollama isolation', () => {
  it('AC-4.9 no other model call lists Ollama', () => {
    expect(SEE_PROVIDERS).not.toContain('ollama')
    expect(ONBOARDING_PROVIDERS).not.toContain('ollama')
    expect(ECONOMY_MODELS.map((row) => row.provider as string)).not.toContain('ollama')
    for (const id of ['autoReview.provider', 'images.vision.provider']) {
      const schema = settingDef(id)?.schema
      expect(schema?.safeParse('ollama').success, id).toBe(false)
      expect(schema?.safeParse('xai').success, id).toBe(true)
    }
    expectTypeOf<'ollama'>().toExtend<ProviderId>()
    expectTypeOf<'ollama'>().not.toExtend<CloudProviderId>()
    expectTypeOf<'ollama'>().not.toExtend<SecretProviderId>()
    expectTypeOf<Settings['autoReview']['provider']>().toEqualTypeOf<CloudProviderId>()
    // the modules that list providers for a key or a cloud-only call take the cloud type
    for (const path of ['src/shared/images/models.ts', 'src/shared/onboarding/providers.ts', 'src/shared/contacts/settings.ts', 'src/shared/dream/model.ts']) expect(source(path), path).toContain('CloudProviderId')
    expect(source('src/shared/contacts/settings.ts')).not.toContain("'ollama'")
  })

  it('AC-4.10 a company agent on Ollama costs zero', () => {
    expect(PRICES.ollama).toEqual({ input: 0, output: 0, cacheRead: 0 })
    expect(costOf('ollama', { inputTokens: 5_000_000, outputTokens: 2_000_000, cacheReadTokens: 1_000_000 }, undefined)).toBe(0)
    expect(PROVIDER_NAMES.ollama).toBe('Ollama')
  })

  it('AC-5.6 the settings tool cannot reach the feature', () => {
    expect(SECTION_STATUS.ollama).toBe('excluded')
    expect(SETTINGS_REGISTRY.filter((def) => def.id.toLowerCase().includes('ollama') || def.section === ('ollama' as never))).toEqual([])
    expect(AGENT_FIELDS.provider.safeParse('ollama').success).toBe(true)
    expect(defaultSettings().ollama).toEqual({ installed: false, defaultModel: '' })
  })

  // Gate added (Constitution II): a web tool that stopped checking the host, or a window that learned the address, fails here.
  it('AC-5.5 the web tools still refuse loopback and the renderer never names the server', () => {
    for (const host of ['127.0.0.1', 'localhost', '[::1]', '0.0.0.0']) expect(isPrivateHost(host), host).toBe(true)
    for (const path of ['src/coordinator/tools/web.ts', 'src/coordinator/tools/browser.ts', 'src/shared/browser/request.ts']) expect(source(path), path).toContain('isPrivateHost(')
    const walk = (dir: string): string[] =>
      readdirSync(new URL(`../${dir}`, import.meta.url), { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? walk(`${dir}/${entry.name}`) : [`${dir}/${entry.name}`]))
    for (const path of [...walk('src/renderer/src'), ...walk('src/main')].filter((file) => /\.(ts|tsx)$/.test(file))) {
      expect(source(path), path).not.toMatch(/21434|ollamaBaseUrl|ollamaOrigin|OLLAMA_PORT|ollama\/constants/)
    }
  })

  it('AC-6.3 adds no tool', () => {
    expect(BUILTIN_TOOLS.filter((tool) => tool.toLowerCase().includes('ollama'))).toEqual([])
    const tools = readdirSync(new URL('../src/coordinator/tools', import.meta.url)).filter((file) => file.endsWith('.ts'))
    expect(tools.length).toBeGreaterThan(0)
    for (const file of tools) expect(source(`src/coordinator/tools/${file}`).toLowerCase(), file).not.toContain('ollama')
  })

  it('AC-6.4 export and erase never name the ollama folders', () => {
    const data = mkdtempSync(join(tmpdir(), 'alma-ollama-'))
    try {
      for (const file of ['ollama/program/ollama.exe', 'ollama/models/blob', 'ollama/server.json']) {
        mkdirSync(join(data, file, '..'), { recursive: true })
        writeFileSync(join(data, file), 'x')
      }
      mkdirSync(join(data, 'threads'))
      const target = mkdtempSync(join(tmpdir(), 'alma-export-'))
      const out = exportPersonalData(data, target)
      expect(existsSync(join(out, 'ollama'))).toBe(false)
      expect(readdirSync(out)).toEqual(['threads'])
      mkdirSync(join(data, 'inbox'))
      erasePersonalFiles(join(data, 'inbox'))
      expect(existsSync(join(data, 'ollama', 'models', 'blob'))).toBe(true)
      rmSync(target, { recursive: true, force: true })
    } finally {
      rmSync(data, { recursive: true, force: true })
    }
    // the handlers in the coordinator never mention the folders either
    const handlers = source('src/coordinator/index.ts')
    const from = handlers.indexOf("case 'privacy.export'")
    const to = handlers.indexOf("audit({ action: 'privacy.erase'", from)
    expect(from).toBeGreaterThan(0)
    expect(to).toBeGreaterThan(from)
    expect(handlers.slice(from, to).toLowerCase()).not.toContain('ollama')
    expect(source('src/coordinator/privacy.ts').toLowerCase()).not.toContain('ollama')
  })
})
