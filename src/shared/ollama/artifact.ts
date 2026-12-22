import type { OllamaArch, PinnedProgram } from './types'

// Pinned from release v0.40.25 on 2026-12-20: zip hashes from the release's sha256sum.txt, exe hashes and unzipped sizes
// measured on the extracted files. Authenticode of both ollama.exe (x64 and arm64): Valid, CN=Ollama Inc. (checked 2026-12-20).
export const PINNED: Record<OllamaArch, PinnedProgram> = {
  x64: {
    version: '0.40.25',
    file: 'ollama-windows-amd64.zip',
    zipSha256: '200af8fb0c11526e1f35fff6302edd18908e571da77d30a228eeed49a73b0ec1',
    zipBytes: 1_808_745_969,
    exeSha256: '78b3535503c3a79d6b8cd6eb1ae5819497b31b4ce73eac458a7c0bb1be1130ff',
    unzippedBytes: 2_443_300_046,
    signer: { cn: 'Ollama Inc.' },
  },
  arm64: {
    version: '0.40.25',
    file: 'ollama-windows-arm64.zip',
    zipSha256: '52b7b14809a96b14f982600a73dac4d23b9d53bdda49ead6018ea0fdb8570d3a',
    zipBytes: 466_513_638,
    exeSha256: '6617952670bd9b76b6ddad27ef8e968458ec9d1b44524c14e943f9439de38225',
    unzippedBytes: 622_736_750,
    signer: { cn: 'Ollama Inc.' },
  },
}

export function pickArtifact(arch: string): PinnedProgram | null {
  return arch === 'x64' || arch === 'arm64' ? PINNED[arch] : null
}

export const releaseApiUrl = (version: string): string => `https://api.github.com/repos/ollama/ollama/releases/tags/v${version}`

export const releaseAssetUrl = (program: PinnedProgram): string => `https://github.com/ollama/ollama/releases/download/v${program.version}/${program.file}`

// Checked on every redirect hop; the dot before githubusercontent.com keeps look-alike hosts out
export function isAllowedDownloadHost(url: string): boolean {
  let parsed: URL
  try { parsed = new URL(url) } catch { return false }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password) return false
  const host = parsed.hostname
  return host === 'github.com' || host === 'api.github.com' || host.endsWith('.githubusercontent.com')
}

/** The subject of a certificate carries the signer as `CN=`; the whole name must match, not a part of it. */
export function signerMatches(subject: string, program: PinnedProgram): boolean {
  return subject.split(/,\s*/).some((part) => part === `CN=${program.signer.cn}`)
}
