// The line an unattended run leaves in its conversation: the hosts it opened, one each, never a path (spec 036 AC-6.2). Pure.
const hostOf = (raw: string): string => {
  try {
    return new URL(raw.includes('://') ? raw : `https://${raw}`).hostname.replace(/\.$/, '')
  } catch {
    return ''
  }
}

/** `title` is the dictionary text of the caller; nothing for no pages. */
export function hostsNote(addresses: string[], title: string): string {
  const hosts = [...new Set(addresses.map(hostOf).filter(Boolean))]
  return hosts.length ? [title, ...hosts.map((host) => `- ${host}`)].join('\n') : ''
}
