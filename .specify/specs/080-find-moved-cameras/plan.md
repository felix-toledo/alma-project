# 080 — Plan

Spec: [spec.md](spec.md) (`ready`, set by the owner by voice on 2026-12-20). Builds on 072 (`src/coordinator/home/address.ts`, `shared/home-address.ts`, `HomeEngine.rewriteEntries`) and 073 (`renderer/src/home/CameraMonitor.tsx`).

## 0. BR-3 check, done before this plan
Home Assistant 2026.10.1, `homeassistant/components/onvif/config_flow.py` (read 2026-12-20): the entry's `unique_id` is the device id, which is the camera's MAC when the camera reports its network interfaces, and its serial number otherwise; it is not normalized with `format_mac`. So the MAC is read from `unique_id` in `core.config_entries` when it parses as a MAC (any of `:`, `-`, `.` or no separator), and BR-10 (learn it from the ARP table) covers the serial-number case. Nothing returns to the owner.

## 1. Shape
| Layer | File | What |
|---|---|---|
| shared | `shared/camera-find.ts` (new) | Pure: `parseMac`, `entryMacs(json)` (ONVIF entry id → MAC from `unique_id`), `parseArp(text)` (IP → MAC, language-free: only an IPv4 and a MAC pattern per line), `subnet24(addresses)` (BR-9 adapter choice), `matchCameras(cameras, arp)` → per camera `same`, `moved(address)`, `notFound`, `noMac`, `refused` (BR-2, BR-10 of 072 on every found address). |
| shared | `types.ts` | `FoundCamera`, requests `home.cameras.find` and `home.cameras.move` with `{ deviceId, address }[]`. |
| shared | `i18n/es|en/home.ts`, `tools.ts` | `home.find.*`, `tool.home.find.*` keys. |
| coordinator | `home/find.ts` (new) | `FindDeps` (inject `networkInterfaces`, `poke(ip)`, `readArp()`, `readEntries`, `cameras()`, the learned-MAC store, `now`, `wait`). `findCameras(deps)`: build the /24, poke all 254 addresses (UDP to port 9, no child process per address), wait, read `arp -a` once, match. Time limit 20 s (BR-8, BR-9). |
| coordinator | `home/find.ts` | `learnMacs(deps)`: for a camera with no MAC in its entry that is `loaded`, take the MAC that the ARP table shows for its stored host and keep it in `<dataDir>/home/camera-macs.json` (device id → MAC, never logged) (BR-10). |
| coordinator | `home/address.ts` | `changeAddresses(deps, list)`: one `rewriteEntries` that sets every `data.host` (one restart, BR-7); waits for each entry as `entryLoaded`; the ones not loaded are written back together in a second rewrite; returns moved, rolled back. `changeAddress` stays for 072. |
| coordinator | `home/index.ts` | The two window requests; managed house only (AC-1.1). |
| coordinator | `tools/home.ts` | `home_find_cameras` (`read`, no input, never moves) and `home_move_cameras` (`write`, `alwaysAsk: () => true`, `auditAction: 'home.address'`, no input; `preview` searches and lists "<camera>: old → new"; `run` searches again and moves only what that search shows) (BR-6, BR-12). Offered as the other `home_*` tools, not in companies. |
| renderer | `home/FindCameras.tsx` (new) | The result sheet: one line per camera with its state, «Actualizar» only when at least one moved (BR-7, AC-1.10), the 072 restart note, the outcome. `umbra-ui` modal, ghost button, list. |
| renderer | `HomeView.tsx` | Ghost button «Buscar cámaras» in the header when the house is managed and has an ONVIF camera (BR-11). |
| renderer | `CameraMonitor.tsx` | The same shortcut while at least one tile has no picture (AC-1.11). |
| docs | `docs/security/RISKS.md`, `CONTROLS.md`, `docs/modules/home.md`, `docs/references/ipc-messages.md`, `docs/context.md` | The LAN sweep and the ARP read, the learned MACs, the always-asking move. 072 gets an amendment note. |

## 2. Decisions not in the spec (technical only)
- **Poking without `ping`:** a UDP datagram to each address makes Windows resolve it by ARP, as the script's ping does, without 254 processes. The reply does not matter. If the table stays empty on the owner's PC (AC-1.7), the fallback is `ping -n 1 -w 300` with 32 at a time, behind the same `poke` seam.
- **Adapter (BR-9):** the IPv4, non-internal, private interface whose name is not a virtual one (`vEthernet`, `WSL`, `Tailscale`, `VirtualBox`, `VMware`, `Hyper-V`); several left → the first in `os.networkInterfaces()` order. Its /24, no other.
- **ARP parsing:** `arp -a` text is localized; lines are read by pattern only (`\d+\.\d+\.\d+\.\d+` and `([0-9a-f]{2}[-:]){5}[0-9a-f]{2}`), never by words such as «dinámico».
- **Rollback cost:** a failed camera costs one more restart for the write-back; the spec accepts it (AC-1.6).
- **Audit:** each moved camera writes `home.address` with device id, domain and outcome, as 072; the search writes `home.find` with the counts only, never an address or a MAC (BR-5).

## 3. Risks
- The sweep sends one datagram to each of 254 addresses of the person's own network when they ask. No third party, no stored address. R-new in RISKS.
- A camera that is off is `notFound` and untouched (AC-1.3).
- The learned MAC file holds hardware ids of the person's own cameras; it is local, plain JSON, out of logs and models (BR-5).
