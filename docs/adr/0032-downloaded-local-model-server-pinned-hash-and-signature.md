---
status: proposed
---

# Alma downloads the local model server at a click, checks a pinned hash and the publisher's signature, and runs it itself

The "Local (Ollama)" provider (spec 061) needs a program Alma does not ship: the Ollama server. Alma downloads the **standalone Windows ZIP** of one pinned version (`ollama-windows-amd64.zip` or `ollama-windows-arm64.zip`, never `OllamaSetup.exe`) from the publisher's GitHub release only after the person presses the button and accepts a native dialog (Constitution V). The SHA-256 of each architecture's archive, taken from the release's `sha256sum.txt`, and the SHA-256 of the unzipped `ollama.exe`, are constants of the Alma release; the Authenticode signature of `ollama.exe` (verified on 2026-12-20: valid, `CN=Ollama Inc.`, DigiCert) is checked as well. Alma unzips it into its own data folder and starts `ollama.exe serve` itself on a fixed loopback port, with a built environment (never the person's), when the person or an agent run of provider `ollama` needs it. It stops it on quit, after an idle time, and on a click. It never adopts or touches an Ollama the person installed.

## Why

Alma already downloads and runs pinned programs at the person's click (the Home Assistant engine, spec 013, ADR 0007). The installer `OllamaSetup.exe` (about 2.1 GB) was rejected by the owner because it installs a tray application that starts and updates itself outside Alma's control, against spec 061 BR-1, BR-13 and BR-17. A GPU-specific ZIP (ROCm and similar) is not offered: the base ZIP already carries the CUDA 12, CUDA 13 and Vulkan libraries (to be confirmed on hardware).

## Considered options

- **Bundle the program in the installer.** Rejected by the owner (spec 061 Q1): the installer would grow by about 2 GB for a feature most people will not use.
- **`OllamaSetup.exe`.** Rejected (above).
- **Adopt the person's own Ollama through an address field.** Rejected by the owner (spec 061 Q16): it is the xAI base-URL workaround this feature replaces.
- **A pinned hash only.** Kept as the check that always applies; the signature is added because the publisher signs the executable (an unsigned executable would not fail BR-3).
- **A signature only.** Rejected: a signature says who signed, not that it is the version the Alma release was tested with.
- **Pinned ZIP hash and pinned executable hash (chosen).** The archive hash is checked once at install; the executable hash is re-checked before every start (spec 061 AC-2.8), at the cost of hashing 44 MB instead of the 80 files (2.4 GB).

## Consequences

- Every Alma release that moves the program version moves four constants per architecture (version, archive hash, executable hash, unzipped size) and re-verifies the signature; the update is announced in the release notes and asks the native dialog again (spec 061 BR-17).
- After the install, the libraries under `lib/ollama/` are covered by the archive hash at install time only, not at each start. They are in a folder only the person's own user can write; a process running as that user could also replace Alma itself. Recorded in `docs/security/RISKS.md`.
- The server listens on loopback with no authentication: any program of the person's user can call it. The environment sets `OLLAMA_NO_CLOUD=1` so the program does not run cloud models.
- If Alma is killed hard (not quit), the server can outlive it. `main` stops it on quit and reaps a leftover recorded by Alma at the next launch, by process id and executable path, so Alma never ends a process it did not start.
- ARM64 is supported by the same code path; whether the ARM64 build runs the models Alma lists is verified on hardware, not assumed.
