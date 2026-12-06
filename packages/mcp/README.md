# kenalnikah-mcp

Model Context Protocol (MCP) server for Kenal Nikah, for AI agents and assistants. Kenal Nikah
(https://kenalnikah.id) is an Indonesian matchmaking site for people who are serious about marriage, with
three community tracks: Taaruf, Kristen and Chindo.

`npx kenalnikah-mcp` starts a local stdio server that forwards every JSON-RPC message to the hosted
Streamable HTTP server at `https://kenalnikah.id/mcp`. Use it with clients that only support stdio. If
your client supports remote HTTP servers, you can connect to `https://kenalnikah.id/mcp` directly.

The server exposes public content only. No account or API key is needed, and it never returns member
profiles, photos, messages or other personal data.

- Zero dependencies, Node 18 or newer.
- Registry name: `id.kenalnikah/kenalnikah`
- Docs: https://kenalnikah.id/developers/mcp

## Tools

| Tool | What it does |
| --- | --- |
| `list_tracks`, `get_track` | Community tracks: taaruf, kristen, chindo |
| `list_memberships`, `get_membership` | Membership tiers and prices |
| `list_invitation_packages` | Digital wedding invitation packages |
| `list_guides` | Guides by category |
| `search_kenalnikah` | Search public site content |
| `read_kenalnikah_page` | Read a public page as Markdown |
| `search_faq` | Search the FAQ |
| `create_readiness_plan`, `get_readiness_plan`, `update_readiness_plan` | Anonymous marriage readiness plan |

The tool list comes from the remote server, so new tools appear without updating this package.

## Client setup

Claude Desktop, Cursor, Windsurf and other clients with an `mcpServers` config:

```json
{
  "mcpServers": {
    "kenalnikah": {
      "command": "npx",
      "args": ["-y", "kenalnikah-mcp"]
    }
  }
}
```

On Windows, some clients need `"command": "cmd"` and `"args": ["/c", "npx", "-y", "kenalnikah-mcp"]`.

Claude Code:

```sh
# remote, no local process
claude mcp add --transport http kenalnikah https://kenalnikah.id/mcp

# or through this stdio bridge
claude mcp add kenalnikah -- npx -y kenalnikah-mcp
```

VS Code (`.vscode/mcp.json`), remote:

```json
{
  "servers": {
    "kenalnikah": { "type": "http", "url": "https://kenalnikah.id/mcp" }
  }
}
```

A separate documentation server for developers is available at `https://kenalnikah.id/docs/mcp`.

## Options

| Flag or variable | Meaning |
| --- | --- |
| `--url <url>` or `KENALNIKAH_MCP_URL` | Remote endpoint, default `https://kenalnikah.id/mcp` |
| `KENALNIKAH_MCP_TIMEOUT_MS` | Per request timeout, default 60000 |
| `-h`, `--help` / `-v`, `--version` | Help and version |

## How it works

- Reads one JSON-RPC message per line on stdin and POSTs it to the remote endpoint with
  `Accept: application/json, text/event-stream`.
- Accepts both a JSON body and a Server-Sent Events body, and writes each JSON-RPC message it receives as
  one line on stdout.
- Notifications are forwarded and never answered.
- If the remote is unreachable or answers with an HTTP error, requests get a JSON-RPC error
  (code `-32000`) instead of hanging.
- After `initialize` it sends the negotiated `MCP-Protocol-Version` header, and echoes `Mcp-Session-Id`
  if the remote ever sets one.
- stdout carries protocol messages only. Logs go to stderr.

## Related

- SDK: [`kenalnikah-sdk`](https://www.npmjs.com/package/kenalnikah-sdk)
- CLI: [`kenalnikah-cli`](https://www.npmjs.com/package/kenalnikah-cli)

## License

MIT
