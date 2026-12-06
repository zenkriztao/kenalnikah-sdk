# kenalnikah-cli

Command line client for the public Kenal Nikah API. Kenal Nikah (https://kenalnikah.id) is an Indonesian
matchmaking site for people who are serious about marriage, with three community tracks: Taaruf, Kristen
and Chindo.

The CLI reads public content only: tracks, membership pricing, digital invitation packages, guides, FAQ,
cities, site search, pages as Markdown, and the anonymous marriage readiness plan generator. No account
or API key is needed.

- Zero dependencies, Node 18 or newer.
- Docs: https://kenalnikah.id/developers/cli

## Install

```sh
npm install -g kenalnikah-cli
kenalnikah --help

# or without installing
npx kenalnikah-cli tracks
```

## Commands

```text
kenalnikah info                      API index
kenalnikah tracks [id]               taaruf, kristen, chindo
kenalnikah memberships [id]          gratis, plus, premium, prioritas
kenalnikah invitations               digital invitation packages
kenalnikah guides [--category c] [--query text]
kenalnikah faq [query]
kenalnikah cities
kenalnikah search <query> [--kind page|developer]
kenalnikah page <path>               e.g. panduan/apa-itu-taaruf
kenalnikah plan create --track <id> --target-date YYYY-MM-DD --stage <stage> [--focus a,b] [--no-wait]
kenalnikah plan get <id>
kenalnikah plan update <id> [--target-date YYYY-MM-DD] [--stage <stage>] [--focus a,b]
```

Guide categories: `panduan`, `bantuan`, `perjalanan`, `alat`, `jalur`.
Plan stages: `belum-mulai`, `profil-siap`, `sedang-kenalan`, `menuju-lamaran`.
Plan focus: `ilmu`, `keuangan`, `keluarga`, `kesehatan`, `dokumen`, `acara`.
The target date must be 30 to 730 days ahead. `plan create` waits until the plan is ready unless you pass
`--no-wait`, and sends a random `Idempotency-Key` (override with `--idempotency-key`).

## Global options

| Option | Meaning |
| --- | --- |
| `--json` | Print the raw JSON response (errors print the problem document to stderr) |
| `--sandbox` | Use `https://kenalnikah.id/api/sandbox/v1` |
| `--base-url <url>` | Use another base URL (also `KENALNIKAH_BASE_URL`) |
| `--limit <n>` | Items per page, 1 to 50 (default 20) |
| `--cursor <cursor>` | Next page of a list, as printed at the end of the output |
| `-h`, `--help` | Help, also per command: `kenalnikah plan --help` |
| `-v`, `--version` | Version |

## Examples

```sh
$ kenalnikah memberships premium
premium  Premium  from Rp29.000
  1 bulan (30 days): Rp49.000, normal Rp99.000, intro price
...

$ kenalnikah search "apa itu taaruf" --limit 3
$ kenalnikah page panduan/apa-itu-taaruf > taaruf.md
$ kenalnikah plan create --track taaruf --target-date 2027-09-01 --stage profil-siap --focus ilmu,keuangan
$ kenalnikah faq biaya --json | jq '.data[].question'
```

Prices in the example are illustrative; the live API is the source of truth.

## Exit codes

| Code | Meaning |
| --- | --- |
| 0 | Success |
| 1 | API error (the problem detail is printed to stderr) or network failure |
| 2 | Invalid usage |

The API allows 120 requests per minute per IP. A `429` prints the `Retry-After` delay.

## Related

- SDK: [`kenalnikah-sdk`](https://www.npmjs.com/package/kenalnikah-sdk)
- MCP server for AI agents: [`kenalnikah-mcp`](https://www.npmjs.com/package/kenalnikah-mcp)

## License

MIT
