import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseArgs, splitList, UsageError } from '../src/args.js';
import { rupiah, renderValue, formatPage } from '../src/format.js';
import { main } from '../src/cli.js';
import { VERSION } from '../src/api.js';

const BASE = 'https://kenalnikah.id/api/v1';

function capture() {
  let text = '';
  return { write: (chunk) => (text += chunk), get text() { return text; } };
}

/** Runs the CLI with a routed fetch mock: routes map "METHOD /path?query" to a response factory. */
async function run(argv, routes = {}, env = {}) {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url, init });
    const key = `${init.method} ${url.replace(/^https?:\/\/[^/]+\/api\/(sandbox\/)?v1/, '')}`;
    const route = routes[key];
    if (!route) throw new TypeError(`fetch failed (${key})`);
    return route(calls.length);
  };
  const stdout = capture();
  const stderr = capture();
  const code = await main(argv, { stdout, stderr, env, fetch, pollIntervalMs: 1 });
  return { code, out: stdout.text, err: stderr.text, calls };
}

const json = (body, status = 200, headers = {}) => () =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
const page = (data, extra = {}) => json({ data, next_cursor: null, has_more: false, total: data.length, ...extra });

test('parseArgs handles long, inline, short, negated flags and --', () => {
  const { flags, positionals } = parseArgs([
    'plan', 'create', '--track', 'taaruf', '--target-date=2027-01-02', '--no-wait', '-q', 'x', '--json', '--', '--literal',
  ]);
  assert.deepEqual(positionals, ['plan', 'create', '--literal']);
  assert.deepEqual(flags, { track: 'taaruf', targetDate: '2027-01-02', wait: false, query: 'x', json: true });
});

test('parseArgs rejects unknown flags and missing values', () => {
  assert.throws(() => parseArgs(['--nope']), UsageError);
  assert.throws(() => parseArgs(['-z']), UsageError);
  assert.throws(() => parseArgs(['--track']), UsageError);
  assert.throws(() => parseArgs(['--track', '--json']), UsageError);
  assert.throws(() => parseArgs(['--json=1']), UsageError);
});

test('splitList trims and drops blanks', () => {
  assert.deepEqual(splitList(' ilmu, keuangan,,acara '), ['ilmu', 'keuangan', 'acara']);
  assert.equal(splitList(undefined), undefined);
});

test('rupiah uses dots as thousand separators', () => {
  assert.equal(rupiah(29000), 'Rp29.000');
  assert.equal(rupiah(1250000), 'Rp1.250.000');
  assert.equal(rupiah(0), 'Rp0');
  assert.equal(rupiah(999), 'Rp999');
  assert.equal(rupiah(undefined), '-');
});

test('renderValue prints nested values as indented text', () => {
  const text = renderValue({ summary: 'Siap', weeks: [{ week: 1, tasks: ['a', 'b'] }], total_steps: 2 });
  assert.equal(text, 'summary: Siap\nweeks:\n  - week: 1\n    tasks:\n      - a\n      - b\ntotal steps: 2');
});

test('formatPage shows a cursor hint when more pages exist', () => {
  const text = formatPage({ data: [1, 2], has_more: true, next_cursor: 'abc', total: 5 }, String);
  assert.equal(text, '1\n\n2\n\nShowing 2 of 5. Next page: --cursor abc');
  assert.equal(formatPage({ data: [] }, String), 'No results.');
});

test('--version and --help', async () => {
  const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(VERSION, pkg.version);
  const v = await run(['--version']);
  assert.equal(v.code, 0);
  assert.equal(v.out.trim(), pkg.version);
  const h = await run(['--help']);
  assert.equal(h.code, 0);
  assert.match(h.out, /Usage: kenalnikah <command>/);
  assert.match(h.out, /plan/);
  const ph = await run(['plan', '--help']);
  assert.match(ph.out, /Usage: kenalnikah plan create --track/);
  assert.equal(ph.calls.length, 0);
});

test('tracks lists tracks as readable text', async () => {
  const tracks = [
    { id: 'taaruf', name: 'Taaruf', summary: 'Kenalan dengan adab.', page_url: 'https://kenalnikah.id/taaruf' },
    { id: 'kristen', name: 'Jodoh Kristen', summary: 'Seiman.', page_url: 'https://kenalnikah.id/jodoh-kristen' },
  ];
  const r = await run(['tracks'], { 'GET /tracks': page(tracks) });
  assert.equal(r.code, 0);
  assert.equal(
    r.out,
    'taaruf  Taaruf\n  Kenalan dengan adab.\n  https://kenalnikah.id/taaruf\n\n' +
      'kristen  Jodoh Kristen\n  Seiman.\n  https://kenalnikah.id/jodoh-kristen\n',
  );
  assert.equal(r.calls[0].url, `${BASE}/tracks`);
  assert.match(r.calls[0].init.headers['user-agent'], /^kenalnikah-cli\//);
});

test('tracks <id> shows how it works', async () => {
  const track = { id: 'taaruf', name: 'Taaruf', summary: 'S', page_url: 'u', how_it_works: [{ title: 'Ajukan', body: 'Kirim CV.' }] };
  const r = await run(['tracks', 'taaruf'], { 'GET /tracks/taaruf': json(track) });
  assert.equal(r.code, 0);
  assert.match(r.out, /How it works:\n {2}1\. Ajukan\n {5}Kirim CV\./);
});

test('memberships formats prices in rupiah', async () => {
  const m = {
    id: 'premium',
    name: 'Premium',
    price_from_idr: 29000,
    prices: [{ period: 'month1', label: '1 bulan', days: 30, price_idr: 49000, normal_price_idr: 99000, intro: true }],
  };
  const r = await run(['memberships'], { 'GET /memberships': page([m]) });
  assert.equal(r.out, 'premium  Premium  from Rp29.000\n  1 bulan (30 days): Rp49.000, normal Rp99.000, intro price\n');
});

test('--json prints the raw response', async () => {
  const body = { data: [{ id: 'x' }], next_cursor: 'n', has_more: true, total: 9 };
  const r = await run(['invitations', '--json', '--limit', '1'], { 'GET /invitation-packages?limit=1': json(body) });
  assert.equal(r.code, 0);
  assert.deepEqual(JSON.parse(r.out), body);
});

test('guides, faq, search and cities pass query parameters', async () => {
  const empty = page([]);
  const g = await run(['guides', '--category', 'panduan', '--query', 'wali'], { 'GET /guides?category=panduan&q=wali': empty });
  assert.equal(g.code, 0);
  assert.equal(g.out, 'No results.\n');
  const faq = await run(['faq', 'biaya', 'langganan'], { 'GET /faq?q=biaya+langganan': empty });
  assert.equal(faq.code, 0);
  const s = await run(['search', 'apa itu taaruf', '--kind', 'page'], { 'GET /search?q=apa+itu+taaruf&kind=page': empty });
  assert.equal(s.code, 0);
  const c = await run(['cities', '--cursor', 'c2'], { 'GET /cities?cursor=c2': empty });
  assert.equal(c.code, 0);
});

test('search without a query is a usage error', async () => {
  const r = await run(['search']);
  assert.equal(r.code, 2);
  assert.match(r.err, /search needs a query/);
  assert.equal(r.calls.length, 0);
});

test('page prints markdown and accepts full URLs', async () => {
  const doc = { path: 'panduan/apa-itu-taaruf', markdown: '# Apa itu taaruf\n\nIsi.\n' };
  const r = await run(['page', 'https://kenalnikah.id/panduan/apa-itu-taaruf'], { 'GET /pages/panduan/apa-itu-taaruf': json(doc) });
  assert.equal(r.code, 0);
  assert.equal(r.out, '# Apa itu taaruf\n\nIsi.\n');
});

test('API problems exit 1 with the problem detail', async () => {
  const problem = { type: 'about:blank', title: 'Not Found', status: 404, code: 'not_found', detail: 'Jalur tidak ditemukan.' };
  const r = await run(['tracks', 'nope'], { 'GET /tracks/nope': json(problem, 404) });
  assert.equal(r.code, 1);
  assert.equal(r.out, '');
  assert.equal(r.err, 'kenalnikah: 404 Not Found: Jalur tidak ditemukan. [not_found]\n');
  const j = await run(['tracks', 'nope', '--json'], { 'GET /tracks/nope': json(problem, 404) });
  assert.deepEqual(JSON.parse(j.err), problem);
});

test('rate limits show Retry-After', async () => {
  const problem = { title: 'Too Many Requests', status: 429, code: 'rate_limited', detail: 'Pelan-pelan.' };
  const r = await run(['faq'], { 'GET /faq': json(problem, 429, { 'retry-after': '30' }) });
  assert.equal(r.code, 1);
  assert.match(r.err, /429 Too Many Requests: Pelan-pelan\. \[rate_limited\] Retry after 30 s\./);
});

test('network errors exit 1', async () => {
  const r = await run(['cities']);
  assert.equal(r.code, 1);
  assert.match(r.err, /Cannot reach https:\/\/kenalnikah\.id\/api\/v1\/cities/);
});

test('unknown command and bad flags exit 2', async () => {
  assert.equal((await run(['nope'])).code, 2);
  assert.equal((await run(['tracks', '--bogus'])).code, 2);
  assert.equal((await run(['tracks', '--limit', 'ten'])).code, 2);
});

test('--sandbox, --base-url and KENALNIKAH_BASE_URL select the base URL', async () => {
  const r1 = await run(['cities', '--sandbox'], { 'GET /cities': page([]) });
  assert.ok(r1.calls[0].url.startsWith('https://kenalnikah.id/api/sandbox/v1/cities'));
  const r2 = await run(['cities', '--base-url', 'http://localhost:9/api/v1/'], { 'GET /cities': page([]) });
  assert.equal(r2.calls[0].url, 'http://localhost:9/api/v1/cities');
  const r3 = await run(['cities'], { 'GET /cities': page([]) }, { KENALNIKAH_BASE_URL: 'http://env.test/api/v1' });
  assert.equal(r3.calls[0].url, 'http://env.test/api/v1/cities');
});

test('plan create posts the input with an Idempotency-Key and waits for completion', async () => {
  const done = {
    id: 'rp_1',
    status: 'completed',
    revision: 1,
    expires_at: '2027-01-01T00:00:00Z',
    input: { track: 'taaruf', target_date: '2027-09-01', stage: 'profil-siap', focus: ['ilmu', 'keuangan'] },
    plan: { summary: 'Mulai dari ilmu.' },
  };
  let polls = 0;
  const r = await run(
    ['plan', 'create', '--track', 'taaruf', '--target-date', '2027-09-01', '--stage', 'profil-siap', '--focus', 'ilmu,keuangan'],
    {
      'POST /readiness-plans': json({ id: 'rp_1', status: 'queued', status_url: 'x', sandbox: false, message: 'Diproses.' }, 202),
      'GET /readiness-plans/rp_1': () => {
        polls += 1;
        return polls < 2 ? json({ id: 'rp_1', status: 'queued' })() : json(done)();
      },
    },
  );
  assert.equal(r.code, 0, r.err);
  const post = r.calls[0];
  assert.deepEqual(JSON.parse(post.init.body), done.input);
  assert.match(post.init.headers['idempotency-key'], /^[0-9a-f-]{36}$/);
  assert.equal(polls, 2);
  assert.match(r.out, /Readiness plan rp_1 \(completed, revision 1\)/);
  assert.match(r.out, /focus ilmu, keuangan/);
  assert.match(r.out, /summary: Mulai dari ilmu\./);
});

test('plan create --no-wait prints the queued status', async () => {
  const r = await run(
    ['plan', 'create', '--track', 'kristen', '--target-date', '2027-03-01', '--stage', 'belum-mulai', '--no-wait', '--idempotency-key', 'k1'],
    { 'POST /readiness-plans': json({ id: 'rp_2', status: 'queued', message: 'Diproses.' }, 202) },
  );
  assert.equal(r.code, 0);
  assert.equal(r.calls[0].init.headers['idempotency-key'], 'k1');
  assert.match(r.out, /Readiness plan rp_2 is queued\.\nDiproses\.\nCheck it with: kenalnikah plan get rp_2/);
});

test('plan create without required options is a usage error', async () => {
  const r = await run(['plan', 'create', '--track', 'taaruf']);
  assert.equal(r.code, 2);
  assert.match(r.err, /--target-date, --stage/);
});

test('plan get and plan update', async () => {
  const done = { id: 'rp_3', status: 'completed', revision: 2, input: { track: 'chindo', target_date: '2027-05-05', stage: 'menuju-lamaran' }, plan: null };
  const g = await run(['plan', 'get', 'rp_3'], { 'GET /readiness-plans/rp_3': json(done) });
  assert.equal(g.code, 0);
  assert.match(g.out, /revision 2/);
  const u = await run(['plan', 'update', 'rp_3', '--stage', 'menuju-lamaran'], { 'PATCH /readiness-plans/rp_3': json(done) });
  assert.equal(u.code, 0);
  assert.equal(u.calls[0].init.method, 'PATCH');
  assert.deepEqual(JSON.parse(u.calls[0].init.body), { stage: 'menuju-lamaran' });
  assert.ok(u.calls[0].init.headers['idempotency-key']);
  assert.equal((await run(['plan', 'update', 'rp_3'])).code, 2);
  assert.equal((await run(['plan', 'delete', 'rp_3'])).code, 2);
});

test('bin script runs with node and prints the version', () => {
  const bin = fileURLToPath(new URL('../bin/kenalnikah.js', import.meta.url));
  const result = spawnSync(process.execPath, [bin, '--version'], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout.trim(), VERSION);
  const bad = spawnSync(process.execPath, [bin, 'nope'], { encoding: 'utf8' });
  assert.equal(bad.status, 2);
});
