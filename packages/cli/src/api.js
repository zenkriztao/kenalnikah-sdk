// Minimal self-contained client for the Kenal Nikah API, so the CLI has no dependencies.

export const VERSION = '0.1.0';
export const DEFAULT_BASE_URL = 'https://kenalnikah.id/api/v1';
export const SANDBOX_BASE_URL = 'https://kenalnikah.id/api/sandbox/v1';
const TIMEOUT_MS = 30_000;

/** Error carrying the RFC 9457 problem document returned by the API. */
export class ApiError extends Error {
  constructor(message, info = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = info.status ?? 0;
    this.code = info.code ?? null;
    this.title = info.title ?? null;
    this.detail = info.detail ?? null;
    this.retryAfter = info.retryAfter ?? null;
    this.problem = info.problem ?? null;
  }
}

/**
 * Creates a request function bound to a base URL.
 * @param {object} options
 * @param {string} options.baseUrl
 * @param {typeof fetch} options.fetch
 * @param {string} [options.userAgent]
 * @returns {(method: string, path: string, init?: {query?: object, body?: unknown, headers?: object}) => Promise<any>}
 */
export function createApi({ baseUrl, fetch, userAgent = `kenalnikah-cli/${VERSION}` }) {
  if (typeof fetch !== 'function') throw new Error('No fetch available. Use Node 18 or newer.');
  const base = baseUrl.replace(/\/+$/, '');
  return async function call(method, path, { query, body, headers } = {}) {
    const url = `${base}${path}${queryString(query)}`;
    const init = { method, headers: { accept: 'application/json', 'user-agent': userAgent, ...headers } };
    if (body !== undefined) {
      init.body = JSON.stringify(body);
      init.headers['content-type'] = 'application/json';
    }
    if (typeof AbortSignal.timeout === 'function') init.signal = AbortSignal.timeout(TIMEOUT_MS);
    let response;
    try {
      response = await fetch(url, init);
    } catch (err) {
      throw new ApiError(`Cannot reach ${url}: ${describe(err)}`, { code: 'network_error' });
    }
    const text = await response.text();
    const parsed = parseJson(text);
    if (!response.ok) throw toApiError(response, parsed, text);
    if (text && parsed === undefined) throw new ApiError(`Invalid JSON from ${url}`, { status: response.status, code: 'invalid_response' });
    return parsed ?? null;
  };
}

function toApiError(response, parsed, text) {
  const problem = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  const title = problem?.title || response.statusText || 'Request failed';
  const detail = problem?.detail || (problem ? null : text.trim().slice(0, 200) || null);
  const retry = Number(response.headers.get('retry-after'));
  return new ApiError(`${response.status} ${title}${detail ? `: ${detail}` : ''}`, {
    status: response.status,
    code: problem?.code ?? null,
    title,
    detail,
    retryAfter: Number.isFinite(retry) && response.headers.has('retry-after') ? retry : null,
    problem,
  });
}

function describe(err) {
  if (!(err instanceof Error)) return String(err);
  const cause = err.cause && typeof err.cause === 'object' ? err.cause.code || err.cause.message : undefined;
  return cause ? `${err.message} (${cause})` : err.message;
}

function parseJson(text) {
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** @param {Record<string, unknown>|undefined} params */
export function queryString(params) {
  if (!params) return '';
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue;
    search.append(key, Array.isArray(value) ? value.join(',') : String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : '';
}
