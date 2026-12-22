# 072 — Plan

## 10. Facts checked before the plan (BR-7)
- 2026-12-18: `homeassistant/components/onvif/config_flow.py` at tag 2026.10.1 and on `dev` defines `async_step_user`, `async_step_reauth` (+ `reauth_confirm`: username and password only), `async_step_dhcp`, `async_step_device` and `async_step_configure`. No `async_step_reconfigure`. DHCP discovery updates `data.host` of an entry by MAC only when Home Assistant sees the DHCP traffic, which WSL2's NAT does not give (013 §7).
- Back to the owner (Q15): edit the stored address with Home Assistant stopped.
- The managed engine keeps Home Assistant's config in the WSL distro under `/config`; entries are `/config/.storage/core.config_entries`, JSON `{ data: { entries: [{ entry_id, domain, data: { host, port, username, password, … }, … }] } }`. The engine already stops Home Assistant through its own stop service (`HomeEngine.stop`) and starts it (`startManaged`).
- Audit (BR-17): the window's `home.*` requests are not audited today (`src/coordinator/home/index.ts` writes no audit line); only tool calls are. The panel's change is therefore not audited in this version, as for every other house request of the window; the tool's call is audited under `home.address`. Open to the owner (Q16) without blocking the rest.

## Layers
- **shared** `src/shared/home-address.ts` (pure, tested in `tests/home-address.test.ts`): `checkDeviceAddress(input, current)` (BR-10), `entryHost(json, entryId)` (BR-9) and `withEntryHost(json, entryId, host)` (BR-7: only `data.host` of that ONVIF entry changes).
- **shared** `types.ts`: window requests `home.thing.address.info` `{ id }` → `{ available, current }` and `home.thing.address` `{ id, address }` → `{ name, old, address }`.
- **coordinator** `home/engine.ts`: `readEntries()` and `rewriteEntries(edit)` (stop, write, start), managed only.
- **coordinator** `home/hub.ts`: `addressTarget(id)` → the device id, its ONVIF entry id and name (BR-8; the same part-to-device rule as `removeThing`), and `entryState(entryId)`.
- **coordinator** `home/address.ts`: `changeAddress(deps, id, address)` orchestrates: target, current, check, rewrite, wait up to 90 s for the entry to be `loaded`, write the old address back on failure (AC-1.6), device id unchanged (AC-3.5). Tested with fakes in `tests/home-address-change.test.ts`.
- **coordinator** `home/index.ts`: the two window requests. `tools/home.ts`: `home_set_device_address` (`write`, `preview`, `auditAction: 'home.address'`), added where the other house tools are, so companies never get it (013 BR-19).
- **renderer** `home/DevicePanel.tsx` + `home/AddressForm.tsx`: ghost button «Cambiar dirección» on ONVIF devices of the managed house, small modal with one field, the restart note, «Guardar» / «Cancelar», the error under the field.
- **i18n** `home.address.*` and `tool.home.address.*` in es and en.
- **docs/security** CONTROLS and RISKS: the address guard and the restart.
