import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  KenalNikah,
  KenalNikahError,
  DEFAULT_BASE_URL,
  SANDBOX_BASE_URL,
  VERSION,
  parseRetryAfter,
  newIdempotencyKey,
} from '../src/index.js';

/** Builds a fetch mock that answers from a queue and records every call. */
function mockFetch(responses) {
  const calls = [];
  const queue = [...responses];
  const fetch = async (url, init = {}) => {
    calls.push({ url, init, headers: init.headers ?? {} });
    const next = queue.shift();
    if (!next) throw new Error(`Unexpected request ${url}`);
    if (next instanceof Error) throw next;
    return typeof next === 'function' ? next(url, init) : next;
  };
  return { fetch, calls };
}

function json(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

function problem(status, body, headers = {}) {
  return new Response(JSON.stringify({ status, ...body }), {
    status,
    headers: { 'content-type': 'application/problem+json', ...headers },
  });
}

test('VERSION matches package.json', async () => {
  const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(VERSION, pkg.version);
});

test('uses the production base URL by default and sandbox on request', () => {
  const fetch = async () => json({});
  assert.equal(new KenalNikah({ fetch }).baseUrl, DEFAULT_BASE_URL);
  assert.equal(new KenalNikah({ fetch, sandbox: true }).baseUrl, SANDBOX_BASE_URL);
  assert.equal(new KenalNikah({ fetch, baseUrl: 'http://localhost:8080/api/v1/' }).baseUrl, 'http://localhost:8080/api/v1');
});

test('sends accept and user-agent headers and builds query strings', async () => {
  const { fetch, calls } = mockFetch([json({ data: [], next_cursor: null, has_more: false, total: 0 })]);
  const client = new KenalNikah({ fetch });
  await client.listGuides({ category: 'panduan', q: 'taaruf awal', limit: 5, cursor: undefined });
  assert.equal(calls[0].url, `${DEFAULT_BASE_URL}/guides?category=panduan&q=taaruf+awal&limit=5`);
  assert.equal(calls[0].init.method, 'GET');
  assert.equal(calls[0].headers.accept, 'application/json');
  assert.equal(calls[0].headers['user-agent'], `kenalnikah-sdk/${VERSION}`);
});

test('userAgent null omits the header, a custom value replaces it', async () => {
  const { fetch, calls } = mockFetch([json({}), json({})]);
  await new KenalNikah({ fetch, userAgent: null }).getIndex();
  await new KenalNikah({ fetch, userAgent: 'my-agent/1.0' }).getIndex();
  assert.equal(calls[0].headers['user-agent'], undefined);
  assert.equal(calls[1].headers['user-agent'], 'my-agent/1.0');
});

test('maps every endpoint to the right path', async () => {
  const ok = () => json({ ok: true });
  const { fetch, calls } = mockFetch(Array.from({ length: 12 }, () => ok));
  const c = new KenalNikah({ fetch });
  await c.getIndex();
  await c.listTracks();
  await c.getTrack('taaruf');
  await c.listMemberships();
  await c.getMembership('premium');
  await c.listInvitationPackages();
  await c.listFaq({ q: 'biaya' });
  await c.listCities();
  await c.search('khitbah', { kind: 'page' });
  await c.readPage('/panduan/apa-itu-taaruf/');
  await c.readPage('https://kenalnikah.id/jodoh-kristen');
  await c.getReadinessPlan('rp_1');
  const paths = calls.map((call) => call.url.slice(DEFAULT_BASE_URL.length));
  assert.deepEqual(paths, [
    '/',
    '/tracks',
    '/tracks/taaruf',
    '/memberships',
    '/memberships/premium',
    '/invitation-packages',
    '/faq?q=biaya',
    '/cities',
    '/search?kind=page&q=khitbah',
    '/pages/panduan/apa-itu-taaruf',
    '/pages/jodoh-kristen',
    '/readiness-plans/rp_1',
  ]);
});

test('encodes path segments', async () => {
  const { fetch, calls } = mockFetch([json({}), json({})]);
  const c = new KenalNikah({ fetch });
  await c.getTrack('a/b c');
  await c.readPage('panduan/ta aruf');
  assert.ok(calls[0].url.endsWith('/tracks/a%2Fb%20c'));
  assert.ok(calls[1].url.endsWith('/pages/panduan/ta%20aruf'));
});

test('rejects empty ids, paths and queries before any request', async () => {
  const { fetch, calls } = mockFetch([]);
  const c = new KenalNikah({ fetch });
  assert.throws(() => c.getTrack(''), TypeError);
  assert.throws(() => c.readPage('  '), TypeError);
  await assert.rejects(c.search(''), TypeError);
  assert.equal(calls.length, 0);
});

test('paginate follows next_cursor until has_more is false', async () => {
  const { fetch, calls } = mockFetch([
    json({ data: [{ id: 1 }, { id: 2 }], next_cursor: 'c2', has_more: true, total: 3 }),
    json({ data: [{ id: 3 }], next_cursor: null, has_more: false, total: 3 }),
  ]);
  const c = new KenalNikah({ fetch });
  const ids = [];
  for await (const item of c.paginate('listFaq', { q: 'nikah', limit: 2 })) ids.push(item.id);
  assert.deepEqual(ids, [1, 2, 3]);
  assert.ok(calls[0].url.endsWith('/faq?q=nikah&limit=2'));
  assert.ok(calls[1].url.endsWith('/faq?q=nikah&limit=2&cursor=c2'));
});

test('paginate accepts a function and works with search', async () => {
  const { fetch, calls } = mockFetch([
    json({ data: [{ title: 'a' }], next_cursor: 'n', has_more: true, total: 2 }),
    json({ data: [{ title: 'b' }], next_cursor: 'ignored', has_more: false, total: 2 }),
  ]);
  const c = new KenalNikah({ fetch });
  const titles = [];
  for await (const hit of c.paginate(c.search, { q: 'wali' })) titles.push(hit.title);
  assert.deepEqual(titles, ['a', 'b']);
  assert.ok(calls[1].url.includes('cursor=n'));
  await assert.rejects(c.paginate('nope').next(), TypeError);
});

test('problem+json errors become KenalNikahError with retryAfter', async () => {
  const { fetch } = mockFetch([
    problem(
      429,
      { type: 'https://kenalnikah.id/problems/rate-limited', title: 'Too Many Requests', code: 'rate_limited', detail: 'Coba lagi nanti.', instance: '/api/v1/faq' },
      { 'retry-after': '17' },
    ),
  ]);
  const c = new KenalNikah({ fetch });
  await assert.rejects(c.listFaq(), (err) => {
    assert.ok(err instanceof KenalNikahError);
    assert.equal(err.status, 429);
    assert.equal(err.code, 'rate_limited');
    assert.equal(err.title, 'Too Many Requests');
    assert.equal(err.detail, 'Coba lagi nanti.');
    assert.equal(err.instance, '/api/v1/faq');
    assert.equal(err.retryAfter, 17);
    assert.equal(err.problem.code, 'rate_limited');
    assert.match(err.message, /429 Too Many Requests: Coba lagi nanti\./);
    return true;
  });
});

test('non-JSON error bodies still produce a readable error', async () => {
  const { fetch } = mockFetch([new Response('<html>Bad gateway</html>', { status: 502, statusText: 'Bad Gateway' })]);
  await assert.rejects(new KenalNikah({ fetch }).listTracks(), (err) => {
    assert.equal(err.status, 502);
    assert.equal(err.code, null);
    assert.equal(err.title, 'Bad Gateway');
    assert.match(err.detail, /Bad gateway/);
    return true;
  });
});

test('network failures become KenalNikahError with code network_error', async () => {
  const { fetch } = mockFetch([new TypeError('fetch failed')]);
  await assert.rejects(new KenalNikah({ fetch }).listTracks(), (err) => {
    assert.ok(err instanceof KenalNikahError);
    assert.equal(err.status, 0);
    assert.equal(err.code, 'network_error');
    assert.ok(err.cause instanceof TypeError);
    return true;
  });
});

test('invalid JSON on success is reported', async () => {
  const { fetch } = mockFetch([new Response('not json', { status: 200 })]);
  await assert.rejects(new KenalNikah({ fetch }).listTracks(), { code: 'invalid_response' });
});

test('createReadinessPlan sends JSON and a random Idempotency-Key', async () => {
  const accepted = { id: 'rp_1', status: 'queued', status_url: 'x', sandbox: false, message: 'ok' };
  const { fetch, calls } = mockFetch([json(accepted, 202), json(accepted, 202)]);
  const c = new KenalNikah({ fetch });
  const input = { track: 'taaruf', target_date: '2027-06-01', stage: 'profil-siap', focus: ['ilmu', 'keuangan'] };
  assert.deepEqual(await c.createReadinessPlan(input), accepted);
  await c.createReadinessPlan(input);
  const [first, second] = calls;
  assert.equal(first.init.method, 'POST');
  assert.ok(first.url.endsWith('/readiness-plans'));
  assert.equal(first.headers['content-type'], 'application/json');
  assert.deepEqual(JSON.parse(first.init.body), input);
  assert.match(first.headers['idempotency-key'], /^[0-9a-f-]{36}$/);
  assert.notEqual(first.headers['idempotency-key'], second.headers['idempotency-key']);
});

test('createReadinessPlan honours a caller-supplied Idempotency-Key', async () => {
  const { fetch, calls } = mockFetch([json({ id: 'rp_1', status: 'queued' }, 202)]);
  await new KenalNikah({ fetch }).createReadinessPlan({ track: 'kristen' }, { idempotencyKey: 'my-key-1' });
  assert.equal(calls[0].headers['idempotency-key'], 'my-key-1');
});

test('createReadinessPlan with wait polls until completed', async () => {
  const queued = { id: 'rp_9', status: 'queued' };
  const done = { id: 'rp_9', status: 'completed', revision: 1, plan: { steps: ['a'] } };
  const { fetch, calls } = mockFetch([json(queued, 202), json(queued), json(queued), json(done)]);
  const c = new KenalNikah({ fetch });
  const plan = await c.createReadinessPlan({ track: 'chindo' }, { wait: true, pollIntervalMs: 1 });
  assert.deepEqual(plan, done);
  assert.equal(calls.length, 4);
  assert.ok(calls.slice(1).every((call) => call.url.endsWith('/readiness-plans/rp_9')));
});

test('waiting gives up after maxWaitMs', async () => {
  const queued = () => json({ id: 'rp_2', status: 'queued' });
  const { fetch } = mockFetch(Array.from({ length: 50 }, () => queued));
  const c = new KenalNikah({ fetch });
  await assert.rejects(c.waitForReadinessPlan('rp_2', { pollIntervalMs: 5, maxWaitMs: 20 }), { code: 'plan_timeout' });
});

test('updateReadinessPlan sends PATCH with an Idempotency-Key', async () => {
  const { fetch, calls } = mockFetch([json({ id: 'rp_3', status: 'completed', revision: 2 })]);
  const plan = await new KenalNikah({ fetch }).updateReadinessPlan('rp_3', { stage: 'menuju-lamaran' });
  assert.equal(plan.revision, 2);
  assert.equal(calls[0].init.method, 'PATCH');
  assert.deepEqual(JSON.parse(calls[0].init.body), { stage: 'menuju-lamaran' });
  assert.ok(calls[0].headers['idempotency-key']);
});

test('parseRetryAfter handles seconds, dates and junk', () => {
  const now = Date.parse('2026-12-05T00:00:00Z');
  assert.equal(parseRetryAfter('30', now), 30);
  assert.equal(parseRetryAfter('Sat, 05 Dec 2026 00:01:00 GMT', now), 60);
  assert.equal(parseRetryAfter('soon', now), null);
  assert.equal(parseRetryAfter(null, now), null);
});

test('newIdempotencyKey returns UUID v4 strings', () => {
  const key = newIdempotencyKey();
  assert.match(key, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
});

test('constructor fails clearly without fetch', () => {
  const original = globalThis.fetch;
  try {
    globalThis.fetch = undefined;
    assert.throws(() => new KenalNikah(), TypeError);
  } finally {
    globalThis.fetch = original;
  }
});
