import { UsageError, splitList } from './args.js';
import * as f from './format.js';

const POLL_INTERVAL_MS = 1_000;
const MAX_WAIT_MS = 60_000;

/**
 * @typedef {object} Context
 * @property {(method: string, path: string, init?: object) => Promise<any>} api
 * @property {Record<string, any>} flags
 * @property {string[]} args Positionals after the command name.
 * @property {number} [pollIntervalMs]
 * @property {() => string} newKey Generates an Idempotency-Key.
 */

/** @typedef {{data: unknown, text: string}} Result */

const enc = encodeURIComponent;

function pageQuery(flags, extra = {}) {
  if (flags.limit !== undefined && !/^\d+$/.test(flags.limit)) throw new UsageError('--limit must be a number from 1 to 50');
  return { ...extra, limit: flags.limit, cursor: flags.cursor };
}

function oneArg(args, name) {
  if (args.length !== 1) throw new UsageError(`Expected exactly one ${name}`);
  return args[0];
}

async function listOrGet(ctx, path, listFormatter, detailFormatter) {
  if (ctx.args.length > 1) throw new UsageError('Expected at most one id');
  if (ctx.args.length === 1) {
    const data = await ctx.api('GET', `${path}/${enc(ctx.args[0])}`);
    return { data, text: detailFormatter(data) };
  }
  const data = await ctx.api('GET', path, { query: pageQuery(ctx.flags) });
  return { data, text: f.formatPage(data, listFormatter) };
}

async function list(ctx, path, formatter, extra) {
  const data = await ctx.api('GET', path, { query: pageQuery(ctx.flags, extra) });
  return { data, text: f.formatPage(data, formatter) };
}

function planChanges(flags) {
  const changes = {};
  if (flags.targetDate !== undefined) changes.target_date = flags.targetDate;
  if (flags.stage !== undefined) changes.stage = flags.stage;
  if (flags.focus !== undefined) changes.focus = splitList(flags.focus);
  return changes;
}

async function waitForPlan(ctx, id) {
  const interval = ctx.pollIntervalMs ?? POLL_INTERVAL_MS;
  const deadline = Date.now() + MAX_WAIT_MS;
  let plan = await ctx.api('GET', `/readiness-plans/${enc(id)}`);
  while (plan?.status !== 'completed' && Date.now() + interval <= deadline) {
    await new Promise((resolve) => setTimeout(resolve, interval));
    plan = await ctx.api('GET', `/readiness-plans/${enc(id)}`);
  }
  return plan;
}

async function planCreate(ctx) {
  const { flags } = ctx;
  const missing = ['track', 'targetDate', 'stage'].filter((name) => flags[name] === undefined);
  if (missing.length > 0) {
    const names = missing.map((name) => `--${name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`);
    throw new UsageError(`plan create needs ${names.join(', ')}`);
  }
  const body = { track: flags.track, ...planChanges(flags) };
  const headers = { 'idempotency-key': flags.idempotencyKey ?? ctx.newKey() };
  const accepted = await ctx.api('POST', '/readiness-plans', { body, headers });
  if (flags.wait === false) return { data: accepted, text: f.planAccepted(accepted) };
  const plan = await waitForPlan(ctx, accepted.id);
  return { data: plan, text: f.planDetail(plan) };
}

async function planUpdate(ctx, id) {
  const changes = planChanges(ctx.flags);
  if (Object.keys(changes).length === 0) throw new UsageError('plan update needs --target-date, --stage or --focus');
  const headers = { 'idempotency-key': ctx.flags.idempotencyKey ?? ctx.newKey() };
  const plan = await ctx.api('PATCH', `/readiness-plans/${enc(id)}`, { body: changes, headers });
  return { data: plan, text: f.planDetail(plan) };
}

async function plan(ctx) {
  const [action, ...rest] = ctx.args;
  if (action === 'create') {
    if (rest.length > 0) throw new UsageError('plan create takes options only');
    return planCreate(ctx);
  }
  if (action === 'get') {
    const data = await ctx.api('GET', `/readiness-plans/${enc(oneArg(rest, 'plan id'))}`);
    return { data, text: f.planDetail(data) };
  }
  if (action === 'update') return planUpdate(ctx, oneArg(rest, 'plan id'));
  throw new UsageError('Use plan create, plan get <id> or plan update <id>');
}

/** Command table: usage, one line summary, option help and handler. */
export const COMMANDS = {
  info: {
    usage: 'info',
    summary: 'Show the API index',
    run: async (ctx) => {
      const data = await ctx.api('GET', '/');
      return { data, text: f.apiIndex(data) };
    },
  },
  tracks: {
    usage: 'tracks [id]',
    summary: 'List community tracks (taaruf, kristen, chindo) or show one',
    run: (ctx) => listOrGet(ctx, '/tracks', f.trackSummary, f.trackDetail),
  },
  memberships: {
    usage: 'memberships [id]',
    summary: 'List membership tiers and prices or show one',
    run: (ctx) => listOrGet(ctx, '/memberships', f.membershipSummary, f.membershipDetail),
  },
  invitations: {
    usage: 'invitations',
    summary: 'List digital wedding invitation packages',
    run: (ctx) => list(ctx, '/invitation-packages', f.invitationSummary),
  },
  guides: {
    usage: 'guides [--category panduan|bantuan|perjalanan|alat|jalur] [--query text]',
    summary: 'List guides',
    run: (ctx) => list(ctx, '/guides', f.guideSummary, { category: ctx.flags.category, q: ctx.flags.query }),
  },
  faq: {
    usage: 'faq [query]',
    summary: 'List or search frequently asked questions',
    run: (ctx) => list(ctx, '/faq', f.faqSummary, { q: ctx.args.join(' ') || ctx.flags.query }),
  },
  cities: {
    usage: 'cities',
    summary: 'List cities and their track pages',
    run: (ctx) => list(ctx, '/cities', f.citySummary),
  },
  search: {
    usage: 'search <query> [--kind page|developer]',
    summary: 'Search public site content',
    run: (ctx) => {
      const q = ctx.args.join(' ').trim() || ctx.flags.query;
      if (!q) throw new UsageError('search needs a query');
      return list(ctx, '/search', f.searchHit, { q, kind: ctx.flags.kind });
    },
  },
  page: {
    usage: 'page <path>',
    summary: 'Print a public page as Markdown, e.g. page panduan/apa-itu-taaruf',
    run: async (ctx) => {
      const path = oneArg(ctx.args, 'page path').replace(/^https?:\/\/[^/]+/i, '').replace(/^\/+|\/+$/g, '');
      if (!path) throw new UsageError('page needs a path such as panduan/apa-itu-taaruf');
      const data = await ctx.api('GET', `/pages/${path.split('/').map(enc).join('/')}`);
      return { data, text: f.markdownPage(data) };
    },
  },
  plan: {
    usage:
      'plan create --track <id> --target-date YYYY-MM-DD --stage <stage> [--focus a,b] [--no-wait]\n' +
      '       kenalnikah plan get <id>\n' +
      '       kenalnikah plan update <id> [--target-date YYYY-MM-DD] [--stage <stage>] [--focus a,b]',
    summary: 'Create, read or update an anonymous marriage readiness plan',
    options:
      'Stages: belum-mulai, profil-siap, sedang-kenalan, menuju-lamaran\n' +
      'Focus: ilmu, keuangan, keluarga, kesehatan, dokumen, acara\n' +
      'Target date must be 30 to 730 days ahead. create waits for the plan unless --no-wait.\n' +
      '--idempotency-key <key> reuses a key when retrying.',
    run: plan,
  },
};
