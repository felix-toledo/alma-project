import * as z from 'zod/v4'
import { DREAM_CAP } from './dream/settings'
import type { MessageKey } from './i18n/messages'
import { MCP_MASK } from './mcp-secrets'
import { INITIATIVE_BOUNDS, INITIATIVE_CHANNELS, INITIATIVE_SOURCES } from './initiative/settings'
import type { Settings } from './types'

/** Spec 041 Q2 and Q3: which part of `Settings` a chat change may reach. `secret`: only through a password field, never as a value. */
export const SECTION_STATUS: Record<keyof Settings, 'registry' | 'secret' | 'excluded'> = {
  language: 'registry',
  home: 'registry',
  providers: 'secret',
  defaultAgentId: 'registry',
  agents: 'registry',
  approvalMode: 'registry',
  autoReview: 'registry',
  alwaysAllowTools: 'registry',
  mcpServers: 'registry',
  defaultWorkspace: 'registry',
  images: 'registry',
  instagram: 'registry',
  routines: 'excluded',
  // Spec 050 (041 Q2): the registry holds the person's calendars, and adding one means holding a secret address.
  calendars: 'excluded',
  // Spec 046: the client id decides where a Spotify login goes, so a chat must never change it.
  spotify: 'excluded',
  // Spec 061 AC-5.6: a chat never installs, starts, downloads or picks a model.
  ollama: 'excluded',
  background: 'registry',
  privacy: 'registry',
  attachments: 'excluded',
  // Spec 040 AC-2.10: nothing outside the display code may read the tool-activity switch (the owner confirmed it stays closed, 041 Q16).
  chat: 'excluded',
  dream: 'registry',
  browser: 'registry',
  search: 'registry',
  initiatives: 'registry',
  // Spec 057: turning it on lets mail and notes reach a model; only the person's own press does it, a chat never.
  recommendations: 'excluded',
  // Spec 043: who may talk to Alma on the person's behalf is the person's own list; a chat never edits it.
  contacts: 'excluded',
  // Progress of the first-run welcome (spec 042): screen ids and answers, nothing for a chat to edit.
  onboarding: 'excluded',
  vaults: 'excluded',
  activeVault: 'excluded',
  telegram: 'registry',
  voice: 'registry',
  whatsapp: 'registry',
  remote: 'excluded',
  // Spec 056: the global instructions are the person's own words and the skills state has its own doors; a chat edits neither.
  instructions: 'excluded',
  skills: 'excluded',
  catalog: 'excluded',
  companies: 'excluded',
  companySecrets: 'excluded',
  // The person's mail accounts are edited field by field through `mailAccounts.<id>.<field>` and `mailDefaultId` (041 Q15); the sealed passwords never are.
  mailAccounts: 'registry',
  mailDefaultId: 'registry',
  mailSecrets: 'excluded',
  mailMigrated: 'excluded',
  officeToolsAdded: 'excluded',
  multimediaAdded: 'excluded',
  metaDefaultApplied: 'excluded',
  visionMigrated: 'excluded'
}

/** The slots a secret may be typed for (`providers`); the card holds the field and main stores the value. */
export const SECRET_SLOTS = ['anthropic', 'xai', 'deepseek', 'vercel', 'meta', 'openai', 'telegram', 'elevenlabs', 'tavily', 'brave'] as const
export type SecretSlotId = (typeof SECRET_SLOTS)[number]
/** The Home Assistant token is typed on the card like a key, but main hands it to the home engine instead of storing it (spec 041 Q14). */
export const HOME_TOKEN_SLOT = 'homeToken'

export interface SettingDef {
  id: string
  labelKey: MessageKey
  schema: z.ZodType
  section: keyof Settings | 'ui'
  kind: 'value' | 'ui'
  /** The value must name an agent that exists ('' allowed where the dialog allows it). */
  agentRef?: 'required' | 'optional'
}

const bool = z.boolean()
const text = z.string().max(20_000)
const short = z.string().max(500)
const provider = z.enum(['anthropic', 'xai', 'deepseek', 'vercel', 'meta'])
/** An agent may run on the local server; the reviewer and vision may not (spec 061 AC-4.9). */
const agentProvider = z.enum(['anthropic', 'xai', 'deepseek', 'vercel', 'meta', 'ollama'])
const range = (b: { min: number; max: number }): z.ZodNumber => z.number().min(b.min).max(b.max)
const whole = (b: { min: number; max: number }): z.ZodNumber => z.number().int().min(b.min).max(b.max)
const oneOf = (...values: number[]): z.ZodType => z.number().refine((v) => values.includes(v))
const isHttpUrl = (value: string): boolean => {
  try {
    return ['http:', 'https:'].includes(new URL(value).protocol)
  } catch {
    return false
  }
}
const httpUrl = z.string().max(500).refine(isHttpUrl)

/** An address as a model, a card or a dialog may show it: the user name and password inside it are never shown (spec 041 AC-1.3). */
export const maskAddress = (address: string): string => address.replace(/^([a-z][a-z0-9+.-]*:\/\/)[^/?#@]*@/i, `$1${MCP_MASK}@`)
/** The settings whose value is an address a secret is sent to. */
export const ADDRESS_IDS: readonly string[] = ['providers.xai.baseUrl', 'home.externalUrl']
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)

const bounds = INITIATIVE_BOUNDS
const limits = bounds.followupLimits

const VALUES: [string, z.ZodType, ('required' | 'optional')?][] = [
  ['language', z.enum(['es', 'en'])],
  ['defaultAgentId', short, 'required'],
  ['approvalMode', z.enum(['needs-approval', 'auto-review', 'always-allow', 'blocked'])],
  ['defaultWorkspace', short],
  ['alwaysAllowTools', z.array(short).max(200)],
  ['autoReview.provider', provider],
  ['autoReview.model', short],
  ['autoReview.instructions', text],
  ['images.provider', z.enum(['xai', 'openai', 'meta'])],
  ['images.model', short],
  ['images.vision.provider', z.enum(['', 'anthropic', 'xai', 'deepseek', 'vercel', 'meta'])],
  ['images.vision.model', short],
  ['instagram.testMode', bool],
  ['background.runInTray', bool],
  ['background.launchAtLogin', bool],
  ['privacy.threadRetentionDays', oneOf(0, 30, 90, 180, 365)],
  ['dream.enabled', bool],
  ['dream.capUsd', range(DREAM_CAP)],
  ['browser.enabled', bool],
  ['browser.blocked', z.array(short).max(200)],
  ['browser.allowed', z.array(short).max(200)],
  ['browser.actions', bool],
  ['browser.keepLogins', bool],
  ['browser.alwaysAllow', z.array(z.strictObject({ host: short, kind: z.enum(['submit', 'upload']) })).max(200)],
  ['search.native.enabled', bool],
  ['search.native.capUsd', z.number().positive().finite()],
  ['initiatives.enabled', bool],
  ['initiatives.notableAtNight', bool],
  ['initiatives.quietHours.from', hhmm],
  ['initiatives.quietHours.to', hhmm],
  ['initiatives.budgetPerChannel', whole(bounds.budgetPerChannel)],
  ['initiatives.heartbeatCapUsd', range(bounds.heartbeatCapUsd)],
  ['initiatives.followupCapUsd', range(bounds.followupCapUsd)],
  ...INITIATIVE_SOURCES.map((s): [string, z.ZodType] => [`initiatives.sources.${s}`, bool]),
  ...INITIATIVE_CHANNELS.map((c): [string, z.ZodType] => [`initiatives.channels.${c}`, bool]),
  ['initiatives.followupLimits.maxActive', whole(limits.maxActive)],
  ['initiatives.followupLimits.minReplyMinutes', whole(limits.minReplyMinutes)],
  ['initiatives.followupLimits.minLookupMinutes', whole(limits.minLookupMinutes)],
  ['initiatives.followupLimits.maxLifeHours', whole(limits.maxLifeHours)],
  ['initiatives.followupLimits.defaultLifeHours', whole(limits.defaultLifeHours)],
  ['telegram.enabled', bool],
  ['telegram.allowedUsers', z.array(short).max(50)],
  ['telegram.agentId', short, 'required'],
  ['whatsapp.enabled', bool],
  ['whatsapp.agentId', short, 'required'],
  ['voice.enabled', bool],
  ['voice.wakeWord', z.enum(['hola_alma', 'off'])],
  ['voice.wakeThreshold', range({ min: 0.3, max: 0.9 })],
  ['voice.hotkey', short],
  ['voice.micDeviceId', short],
  ['voice.verifySpeaker', bool],
  ['voice.speakerThreshold', range({ min: 0.6, max: 0.95 })],
  ['voice.stt', z.enum(['local', 'openai', 'meta'])],
  ['voice.sttModel', z.enum(['whisper-base', 'whisper-small'])],
  ['voice.tts', z.enum(['kokoro', 'windows', 'elevenlabs'])],
  ['voice.kokoroVoice', short],
  ['voice.windowsVoice', short],
  ['voice.elevenVoiceId', short],
  ['voice.elevenModel', z.enum(['eleven_multilingual_v2', 'eleven_flash_v2_5'])],
  ['voice.sendDelayMs', oneOf(0, 1000, 1500, 2500, 4000)],
  ['voice.agentId', short, 'required'],
  ['home.enabled', bool],
  ['home.mode', z.enum(['managed', 'external'])],
  ['home.mirrored', bool],
  ['home.externalUrl', z.string().max(500).refine((value) => value === '' || isHttpUrl(value))],
  ['providers.xai.baseUrl', httpUrl],
  ['home.agentId', short, 'optional']
]

/** Volume is 0 to 100 in steps of 5, as the tab has it (006 AC-9.4). */
export const UiPrefsPatchSchema = z.strictObject({
  sounds: bool.optional(),
  music: bool.optional(),
  volume: z.number().int().min(0).max(100).refine((v) => v % 5 === 0).optional(),
  motion: bool.optional(),
  theme: z.enum(['dark', 'light']).optional()
})
export type UiPrefsPatch = z.infer<typeof UiPrefsPatchSchema>

const UI: [keyof UiPrefsPatch, z.ZodType][] = [
  ['sounds', bool],
  ['music', bool],
  ['volume', UiPrefsPatchSchema.shape.volume.unwrap()],
  ['motion', bool],
  ['theme', UiPrefsPatchSchema.shape.theme.unwrap()]
]

const label = (id: string): MessageKey => `setting.${id}` as MessageKey

/** One entry per setting the dialog changes, minus Q2, Q3 and Q16. Agents, MCP servers and secret slots are addressed by pattern (`settings-change.ts`). */
export const SETTINGS_REGISTRY: readonly SettingDef[] = [
  ...VALUES.map(([id, schema, agentRef]): SettingDef => ({ id, labelKey: label(id), schema, section: id.split('.')[0] as keyof Settings, kind: 'value', ...(agentRef ? { agentRef } : {}) })),
  ...UI.map(([key, schema]): SettingDef => ({ id: `ui.${key}`, labelKey: label(`ui.${key}`), schema, section: 'ui', kind: 'ui' }))
]

const BY_ID = new Map(SETTINGS_REGISTRY.map((def) => [def.id, def]))
export const settingDef = (id: string): SettingDef | undefined => BY_ID.get(id)

/** The fields of an agent a chat change may set (Q9 and Q5): the model it uses, its tools and its instructions. */
export const AGENT_FIELDS = {
  provider: agentProvider,
  model: short,
  effort: z.enum(['low', 'medium', 'high', 'xhigh', 'max']),
  tools: z.array(short).max(200),
  systemPrompt: text,
  allowMcp: bool,
  autoApproveTools: z.array(short).max(200)
} as const satisfies Record<string, z.ZodType>
export type AgentField = keyof typeof AGENT_FIELDS

const ServerName = z.string().min(1).refine((name) => name !== '__proto__' && name !== 'constructor' && name !== 'prototype')
const Tools = z.array(z.string()).optional()
/** One MCP server as it is stored; shared by the connect request (052) and the change tool (041). */
export const McpEntry = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('stdio'), command: z.string(), args: z.array(z.string()).optional(), env: z.record(z.string(), z.string()).optional(), cwd: z.string().optional(), enabled: z.boolean(), tools: Tools }),
  z.strictObject({ type: z.literal('http'), url: z.string(), headers: z.record(z.string(), z.string()).optional(), clientId: z.string().optional(), clientSecret: z.string().optional(), enabled: z.boolean(), tools: Tools })
])
export { ServerName }
