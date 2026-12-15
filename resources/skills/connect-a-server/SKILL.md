---
name: connect-a-server
description: Explains the connector catalog and how to connect a server. Use when the person wants Alma to work with an outside service.
---
# Connect a server

1. Servers are added in Settings > MCP connectors. The catalog lists the ones Alma knows, grouped, each with how it signs in: nothing to do, a browser login, a token the person pastes, or an app they create at the vendor.
2. If the person names a service, say which kind it is and what they will be asked for. Never ask them to type a token in the chat.
3. To add one from the conversation use `connect_mcp`; the person approves a card and a Windows dialog. Pin versions: never "latest".
4. Remember that connecting a server does not let an agent use it: that is a setting of each agent.

## When it is off
If the connector does not appear or fails, tell the person to open Settings > MCP connectors and read the reason shown next to it.
