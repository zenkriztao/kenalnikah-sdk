# Kenal Nikah SDK, CLI and MCP server

Developer tools for the public Kenal Nikah API. Kenal Nikah (https://kenalnikah.id) is an Indonesian
matchmaking site for people who are serious about marriage, with three community tracks: Taaruf (Muslim),
Kristen and Chindo.

The API and the MCP server are keyless and expose public content only: community tracks, membership
pricing, digital invitation packages, guides, FAQ, cities, site search, pages as Markdown, and an
anonymous marriage readiness plan generator. They never return member profiles, photos, messages or any
other personal data.

| Package | npm | What it is |
| --- | --- | --- |
| [`packages/sdk`](packages/sdk) | `kenalnikah-sdk` | JavaScript client with type declarations, zero dependencies |
| [`packages/cli`](packages/cli) | `kenalnikah-cli` | `kenalnikah` command for the terminal, zero dependencies |
| [`packages/mcp`](packages/mcp) | `kenalnikah-mcp` | stdio MCP server for AI agents, proxies to `https://kenalnikah.id/mcp` |

All three need Node 18 or newer and are released under the MIT license.

## Quick start

```sh
# SDK
npm install kenalnikah-sdk

# CLI
npx kenalnikah-cli tracks
npx kenalnikah-cli search "apa itu taaruf"

# MCP server for Claude Desktop, Cursor and other stdio clients
npx -y kenalnikah-mcp
```

```js
import { KenalNikah } from 'kenalnikah-sdk';

const kn = new KenalNikah();
const { data } = await kn.listMemberships();
console.log(data.map((m) => `${m.name}: ${m.price_from_idr}`));
```

MCP clients that support remote servers can connect to `https://kenalnikah.id/mcp` directly
(Streamable HTTP, no auth). The server is listed in the official MCP Registry as
`id.kenalnikah/kenalnikah`; see [`server.json`](server.json).

## API at a glance

- Base URL: `https://kenalnikah.id/api/v1` (sandbox: `https://kenalnikah.id/api/sandbox/v1`)
- No authentication. JSON responses. Errors use RFC 9457 `application/problem+json`.
- Rate limit: 120 requests per minute per IP, with `RateLimit-*` headers and `429` plus `Retry-After`.
- Lists return `{data, next_cursor, has_more, total}`; pass `cursor` and `limit` (1 to 50, default 20).
- OpenAPI: https://kenalnikah.id/openapi.json
- Docs: https://kenalnikah.id/developers

## Development

There are no dependencies to install.

```sh
npm test                 # runs node:test in every package
npm run pack:check       # npm pack --dry-run for every package
```

Each package is published on its own; see [PUBLISHING.md](PUBLISHING.md).

## Contributing and issues

Report bugs at https://github.com/zenkriztao/kenalnikah-sdk/issues. Please do not include personal data
in issues.

## License

MIT, see [LICENSE](LICENSE).
