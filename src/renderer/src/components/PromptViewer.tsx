import { useEffect, useState } from 'react'
import type { PromptSection } from '../../../shared/prompt'
import type { PublicSettings, ThreadChannel } from '../../../shared/types'
import { useT } from '../i18n/useT'
import { request } from '../lib/coordinator'

const CHANNELS = ['desktop', 'telegram', 'whatsapp', 'voice', 'remote'] as const

/** "What Alma is told" (spec 056 AC-1.7): read-only, the text comes from the coordinator's own assembler. Labels follow the app language; the text stays English (AC-1.8). */
export function PromptViewer({ settings }: { settings: PublicSettings }): React.JSX.Element {
  const t = useT()
  const [agentId, setAgentId] = useState(settings.defaultAgentId)
  const [channel, setChannel] = useState<(typeof CHANNELS)[number]>('desktop')
  const [sections, setSections] = useState<PromptSection[]>([])
  const { instructions } = settings

  useEffect(() => {
    let live = true
    void request<{ sections: PromptSection[] }>({ method: 'prompt.preview', agentId, channel: channel === 'desktop' ? undefined : (channel as ThreadChannel) }).then((reply) => live && setSections(reply.sections))
    return () => {
      live = false
    }
  }, [agentId, channel, instructions])

  return (
    <div className="card">
      <h3>{t('viewer.title')}</h3>
      <p className="muted small">{t('viewer.about')}</p>
      <div className="row wrap">
        <label>
          {t('viewer.agent')}
          <select value={agentId} onChange={(e) => setAgentId(e.target.value)}>
            {settings.agents.map((agent) => (
              <option key={agent.id} value={agent.id}>
                {agent.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t('viewer.channel')}
          <select value={channel} onChange={(e) => setChannel(e.target.value as (typeof CHANNELS)[number])}>
            {CHANNELS.map((id) => (
              <option key={id} value={id}>
                {t(`viewer.channel.${id}`)}
              </option>
            ))}
          </select>
        </label>
      </div>
      {sections.length === 0 && <p className="muted small">{t('viewer.empty')}</p>}
      {sections.map((section, i) => (
        <details key={`${section.kind}-${i}`} open={section.kind === 'global'}>
          <summary>{t(`viewer.section.${section.kind}`)}</summary>
          <pre className="small" style={{ whiteSpace: 'pre-wrap' }}>
            {section.text}
          </pre>
        </details>
      ))}
      <p className="muted small">{t('viewer.note')}</p>
    </div>
  )
}
