# kenalnikah-sdk

JavaScript client for the public Kenal Nikah API. Kenal Nikah (https://kenalnikah.id) is an Indonesian
matchmaking site for people who are serious about marriage, with three community tracks: Taaruf, Kristen
and Chindo.

The API is keyless and read-mostly. It exposes public content only: tracks, membership pricing, digital
invitation packages, guides, FAQ, cities, site search, pages as Markdown, and an anonymous marriage
readiness plan generator. It never returns member profiles, photos, messages or other personal data.

- Zero runtime dependencies, ESM, uses the global `fetch` (Node 18+, Deno, Bun, browsers, edge runtimes).
- Type declarations included.
- Docs: https://kenalnikah.id/developers/sdk
- OpenAPI: https://kenalnikah.id/openapi.json

## Install

```sh
npm install kenalnikah-sdk
```

## Quick start

```js
import { KenalNikah } from 'kenalnikah-sdk';

const kn = new KenalNikah();

const { data: tracks } = await kn.listTracks();
for (const track of tracks) console.log(track.id, track.name);

const premium = await kn.getMembership('premium');
console.log(premium.price_from_idr);

const page = await kn.readPage('panduan/apa-itu-taaruf');
console.log(page.markdown);
```

## Options

```js
new KenalNikah({
  sandbox: true,                 // https://kenalnikah.id/api/sandbox/v1
  baseUrl: 'https://...',        // override the base URL (wins over sandbox)
  fetch: customFetch,            // custom fetch implementation
  userAgent: 'my-agent/1.0',     // User-Agent header (not sent by default in browsers)
  timeoutMs: 30000,              // per request, 0 disables
});
```

## Methods

| Method | Endpoint |
| --- | --- |
| `getIndex()` | `GET /` |
| `listTracks(params?)` | `GET /tracks` |
| `getTrack(id)` | `GET /tracks/{id}` |
| `listMemberships(params?)` | `GET /memberships` |
| `getMembership(id)` | `GET /memberships/{id}` |
| `listInvitationPackages(params?)` | `GET /invitation-packages` |
| `listGuides({category?, q?, cursor?, limit?})` | `GET /guides` |
| `listFaq({q?, cursor?, limit?})` | `GET /faq` |
| `listCities(params?)` | `GET /cities` |
| `search(q, {kind?, cursor?, limit?})` | `GET /search` |
| `readPage(path)` | `GET /pages/{path}` |
| `createReadinessPlan(input, options?)` | `POST /readiness-plans` |
| `getReadinessPlan(id)` | `GET /readiness-plans/{id}` |
| `updateReadinessPlan(id, changes, options?)` | `PATCH /readiness-plans/{id}` |
| `waitForReadinessPlan(id, options?)` | polls `GET /readiness-plans/{id}` |
| `paginate(list, params?)` | async iterator over every page |
| `request(method, path, options?)` | any other endpoint |

## Pagination

List methods return one page: `{data, next_cursor, has_more, total}`. Pass `limit` (1 to 50, default 20)
and `cursor`, or let `paginate` follow the cursors:

```js
for await (const guide of kn.paginate('listGuides', { category: 'panduan' })) {
  console.log(guide.title, guide.url);
}

for await (const hit of kn.paginate(kn.search, { q: 'khitbah' })) {
  console.log(hit.title);
}
```

## Readiness plans

`createReadinessPlan` sends a random `Idempotency-Key` header (pass `idempotencyKey` to retry safely
with the same key). The API answers `202` with a queued plan; pass `wait: true` to poll until the plan
is completed.

```js
const plan = await kn.createReadinessPlan(
  {
    track: 'taaruf',
    target_date: '2027-09-01', // 30 to 730 days ahead
    stage: 'profil-siap',      // belum-mulai | profil-siap | sedang-kenalan | menuju-lamaran
    focus: ['ilmu', 'keuangan'],
  },
  { wait: true, pollIntervalMs: 1000, maxWaitMs: 60000 },
);
console.log(plan.status, plan.plan);

await kn.updateReadinessPlan(plan.id, { stage: 'menuju-lamaran' });
```

## Errors

Failures throw `KenalNikahError`, built from the RFC 9457 problem document the API returns.

```js
import { KenalNikahError } from 'kenalnikah-sdk';

try {
  await kn.getTrack('unknown');
} catch (err) {
  if (err instanceof KenalNikahError) {
    console.error(err.status, err.code, err.detail);
    if (err.status === 429) console.error(`retry after ${err.retryAfter}s`);
  }
}
```

`status` is 0 and `code` is `network_error` when no response arrived. The rate limit is 120 requests
per minute per IP; responses carry `RateLimit-*` headers and a `429` carries `Retry-After`.

## Related

- CLI: [`kenalnikah-cli`](https://www.npmjs.com/package/kenalnikah-cli)
- MCP server for AI agents: [`kenalnikah-mcp`](https://www.npmjs.com/package/kenalnikah-mcp), or the remote
  endpoint `https://kenalnikah.id/mcp`

## License

MIT
