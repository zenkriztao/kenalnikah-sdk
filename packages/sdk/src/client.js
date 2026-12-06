import { KenalNikahError, errorFromResponse } from './errors.js';

export const VERSION = '0.1.0';
export const DEFAULT_BASE_URL = 'https://kenalnikah.id/api/v1';
export const SANDBOX_BASE_URL = 'https://kenalnikah.id/api/sandbox/v1';

const DEFAULT_TIMEOUT_MS = 30_000;
const DEFAULT_POLL_INTERVAL_MS = 1_000;
const DEFAULT_MAX_WAIT_MS = 60_000;

/**
 * Client for the public, keyless Kenal Nikah REST API.
 *
 * Every list method returns one page: `{data, next_cursor, has_more, total}`.
 * Use {@link KenalNikah#paginate} to iterate over every item.
 */
export class KenalNikah {
  #fetch;
  #baseUrl;
  #userAgent;
  #timeoutMs;

  /**
   * @param {object} [options]
   * @param {string} [options.baseUrl] Override the API base URL.
   * @param {boolean} [options.sandbox] Use the sandbox base URL (ignored when baseUrl is set).
   * @param {typeof fetch} [options.fetch] Custom fetch implementation.
   * @param {string|null} [options.userAgent] User-Agent header. Sent by default outside browsers; null omits it.
   * @param {number} [options.timeoutMs] Per-request timeout, 0 disables it. Default 30000.
   */
  constructor(options = {}) {
    const fetchImpl = options.fetch ?? globalThis.fetch;
    if (typeof fetchImpl !== 'function') {
      throw new TypeError('No fetch implementation found. Use Node 18+ or pass options.fetch.');
    }
    const base = options.baseUrl ?? (options.sandbox ? SANDBOX_BASE_URL : DEFAULT_BASE_URL);
    this.#fetch = (url, init) => fetchImpl(url, init);
    this.#baseUrl = String(base).replace(/\/+$/, '');
    const defaultAgent = typeof globalThis.document === 'undefined' ? `kenalnikah-sdk/${VERSION}` : null;
    this.#userAgent = options.userAgent === undefined ? defaultAgent : options.userAgent;
    this.#timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  }

  /** The base URL every request is sent to. */
  get baseUrl() {
    return this.#baseUrl;
  }

  /**
   * Sends a request and returns the parsed JSON body.
   * @param {string} method HTTP method.
   * @param {string} path Path relative to the base URL, starting with `/`.
   * @param {object} [options]
   * @param {Record<string, unknown>} [options.query] Query parameters; null and undefined are skipped.
   * @param {unknown} [options.body] JSON body.
   * @param {Record<string, string>} [options.headers] Extra headers.
   * @returns {Promise<any>}
   */
  async request(method, path, { query, body, headers } = {}) {
    const url = `${this.#baseUrl}${path}${toQueryString(query)}`;
    const init = { method, headers: { accept: 'application/json', ...headers } };
    if (this.#userAgent) init.headers['user-agent'] = this.#userAgent;
    if (body !== undefined) {
      init.body = JSON.stringify(body);
      init.headers['content-type'] = 'application/json';
    }
    if (this.#timeoutMs > 0 && typeof AbortSignal.timeout === 'function') {
      init.signal = AbortSignal.timeout(this.#timeoutMs);
    }
    let response;
    try {
      response = await this.#fetch(url, init);
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      throw new KenalNikahError(`Network error on ${method} ${url}: ${reason}`, {
        code: 'network_error',
        cause: err,
      });
    }
    if (!response.ok) throw await errorFromResponse(response);
    return readJson(response);
  }

  /** API index: name, version, endpoints and documentation links. */
  getIndex() {
    return this.request('GET', '/');
  }

  /** Lists the community tracks (taaruf, kristen, chindo). */
  listTracks(params) {
    return this.request('GET', '/tracks', { query: params });
  }

  /** @param {string} id Track id: `taaruf`, `kristen` or `chindo`. */
  getTrack(id) {
    return this.request('GET', `/tracks/${segment(id, 'id')}`);
  }

  /** Lists membership tiers with prices. */
  listMemberships(params) {
    return this.request('GET', '/memberships', { query: params });
  }

  /** @param {string} id Membership id: `gratis`, `plus`, `premium` or `prioritas`. */
  getMembership(id) {
    return this.request('GET', `/memberships/${segment(id, 'id')}`);
  }

  /** Lists digital wedding invitation packages. */
  listInvitationPackages(params) {
    return this.request('GET', '/invitation-packages', { query: params });
  }

  /** Lists guides, optionally filtered by `category` and searched with `q`. */
  listGuides(params) {
    return this.request('GET', '/guides', { query: params });
  }

  /** Lists FAQ entries, optionally searched with `q`. */
  listFaq(params) {
    return this.request('GET', '/faq', { query: params });
  }

  /** Lists cities with their track landing pages. */
  listCities(params) {
    return this.request('GET', '/cities', { query: params });
  }

  /**
   * Searches public site content.
   * @param {string|{q: string}} query Search text, or a params object with `q`.
   * @param {object} [params] `kind`, `cursor`, `limit`.
   */
  search(query, params = {}) {
    const merged = typeof query === 'object' && query !== null ? { ...query } : { ...params, q: query };
    if (typeof merged.q !== 'string' || merged.q.trim() === '') {
      return Promise.reject(new TypeError('search() needs a non-empty query'));
    }
    return this.request('GET', '/search', { query: merged });
  }

  /**
   * Reads a public page as Markdown.
   * @param {string} path Site path such as `panduan/apa-itu-taaruf`, `/panduan/...` or a full kenalnikah.id URL.
   */
  readPage(path) {
    return this.request('GET', `/pages/${pagePath(path)}`);
  }

  /**
   * Creates an anonymous marriage readiness plan.
   * @param {object} input `{track, target_date, stage, focus?}`.
   * @param {object} [options]
   * @param {string} [options.idempotencyKey] Reuse a key to retry safely. A random key is used by default.
   * @param {boolean} [options.wait] Poll until the plan is completed and return the full plan.
   * @param {number} [options.pollIntervalMs] Poll interval when waiting. Default 1000.
   * @param {number} [options.maxWaitMs] Give up waiting after this long. Default 60000.
   */
  async createReadinessPlan(input, options = {}) {
    const key = options.idempotencyKey ?? newIdempotencyKey();
    const accepted = await this.request('POST', '/readiness-plans', {
      body: input,
      headers: { 'idempotency-key': key },
    });
    if (!options.wait) return accepted;
    return this.waitForReadinessPlan(accepted.id, options);
  }

  /** @param {string} id Readiness plan id. */
  getReadinessPlan(id) {
    return this.request('GET', `/readiness-plans/${segment(id, 'id')}`);
  }

  /**
   * Updates a readiness plan.
   * @param {string} id Readiness plan id.
   * @param {object} changes Any of `target_date`, `stage`, `focus`.
   * @param {object} [options]
   * @param {string} [options.idempotencyKey] Reuse a key to retry safely.
   */
  updateReadinessPlan(id, changes, options = {}) {
    return this.request('PATCH', `/readiness-plans/${segment(id, 'id')}`, {
      body: changes,
      headers: { 'idempotency-key': options.idempotencyKey ?? newIdempotencyKey() },
    });
  }

  /**
   * Polls a readiness plan until its status is `completed`.
   * @param {string} id Readiness plan id.
   * @param {object} [options] `pollIntervalMs`, `maxWaitMs`.
   */
  async waitForReadinessPlan(id, options = {}) {
    const interval = options.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS;
    const deadline = Date.now() + (options.maxWaitMs ?? DEFAULT_MAX_WAIT_MS);
    for (;;) {
      const plan = await this.getReadinessPlan(id);
      if (plan.status === 'completed') return plan;
      if (plan.status === 'failed') {
        throw new KenalNikahError(`Readiness plan ${id} failed`, { code: 'plan_failed', problem: plan });
      }
      if (Date.now() + interval > deadline) {
        throw new KenalNikahError(`Readiness plan ${id} is still ${plan.status}`, { code: 'plan_timeout' });
      }
      await sleep(interval);
    }
  }

  /**
   * Iterates over every item of a paginated list, following `next_cursor`.
   * @param {string|Function} list A list method name such as `'listGuides'`, or a function returning a page.
   * @param {object} [params] Parameters passed to every page request.
   * @returns {AsyncGenerator<any>}
   */
  async *paginate(list, params = {}) {
    const fn = typeof list === 'string' ? this[list] : list;
    if (typeof fn !== 'function') throw new TypeError(`Unknown list method: ${String(list)}`);
    let cursor = params.cursor;
    do {
      const page = await fn.call(this, cursor ? { ...params, cursor } : { ...params });
      for (const item of page?.data ?? []) yield item;
      cursor = page?.has_more ? page.next_cursor : null;
    } while (cursor);
  }
}

/**
 * @param {Record<string, unknown>|undefined} params
 * @returns {string}
 */
export function toQueryString(params) {
  if (!params) return '';
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue;
    search.append(key, Array.isArray(value) ? value.join(',') : String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : '';
}

/**
 * Normalizes a site path or URL into an encoded `/pages/` suffix.
 * @param {string} path
 * @returns {string}
 */
export function pagePath(path) {
  if (typeof path !== 'string' || path.trim() === '') throw new TypeError('readPage() needs a path');
  let value = path.trim();
  if (/^https?:\/\//i.test(value)) value = new URL(value).pathname;
  return value
    .replace(/^\/+|\/+$/g, '')
    .split('/')
    .filter(Boolean)
    .map((part) => encodeURIComponent(safeDecode(part)))
    .join('/');
}

function safeDecode(part) {
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
}

function segment(value, name) {
  if (typeof value !== 'string' || value.trim() === '') throw new TypeError(`${name} must be a non-empty string`);
  return encodeURIComponent(value.trim());
}

async function readJson(response) {
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch (err) {
    throw new KenalNikahError(`Invalid JSON from ${response.url || 'API'}`, {
      status: response.status,
      code: 'invalid_response',
      cause: err,
    });
  }
}

/** @returns {string} A random UUID v4 used as Idempotency-Key. */
export function newIdempotencyKey() {
  const cryptoApi = globalThis.crypto;
  if (cryptoApi && typeof cryptoApi.randomUUID === 'function') return cryptoApi.randomUUID();
  const bytes = new Uint8Array(16);
  if (cryptoApi && typeof cryptoApi.getRandomValues === 'function') cryptoApi.getRandomValues(bytes);
  else for (let i = 0; i < 16; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
