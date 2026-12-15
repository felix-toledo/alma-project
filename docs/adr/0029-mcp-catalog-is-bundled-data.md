---
status: proposed
---

# The MCP catalog is data bundled in the app, validated at start-up, never fetched

Alma ships `resources/mcp-catalog.json`: the servers the person can switch on without configuring them (spec 056). Each entry has a setup tier (`ready`, `login`, `token`, `own-app`), an `https` address or `npx` with an exact version, the names of the secrets it asks for, and the date its facts were last checked. The file is parsed with Zod when the app starts; one that fails to parse makes the Catalog view say it is unavailable and does nothing else. Switching an entry on saves an ordinary MCP server (spec 017) through the same guard as the settings tab. Moving a version or an address is a code change with `verifiedOn` moved, and re-verifying every entry is a step of the release checklist.

## Why

The owner chose "included in the app" over a list fetched from the network (spec 056 D5). A catalog that is fetched at run time is a way to change what the person's machine will run, from a server the person never chose; a bundled one changes only when the person installs a release. It also opens with no network.

## Considered options

- **Fetched from a hosted list at run time.** Rejected by the owner (D5).
- **Left to the model: Alma looks the server up on the web (spec 052 today).** Kept as the way to connect a server that is *not* in the catalog; a catalog entry is used first when there is one, so a well-known server needs no lookup.
- **Bundled data (chosen).**

## Consequences

- Entries rot: a vendor moves an address or deprecates a package. The mitigation is the `verifiedOn` date, the release step, and a `failing` state that shows the reason instead of a frozen switch.
- Every stdio entry is pinned to an exact version, so a moved tag cannot change what runs; the cost is a release to move it.
- Remote entries that need the person's own app at the vendor (Slack, Google Drive, Dropbox) ship with a step-by-step guide and stay blocked until spec 051's own-OAuth-app slice is built.
- The catalog is not an allow-list: Alma may still connect a server that is not in it by spec 052's rules.
