/**
 * Error type for the Kenal Nikah public API.
 *
 * The API reports failures as RFC 9457 `application/problem+json` documents
 * ({type, title, status, code, detail, instance}). Network failures and
 * unexpected responses use the same error class with `status` 0.
 */
export class KenalNikahError extends Error {
  /**
   * @param {string} message Human readable summary.
   * @param {object} [info]
   * @param {number} [info.status] HTTP status, or 0 when no response was received.
   * @param {string|null} [info.code] Machine readable problem code, e.g. `rate_limited`.
   * @param {string|null} [info.title] Problem title.
   * @param {string|null} [info.detail] Problem detail.
   * @param {string|null} [info.type] Problem type URI.
   * @param {string|null} [info.instance] Problem instance URI.
   * @param {number|null} [info.retryAfter] Seconds to wait before retrying (from `Retry-After`).
   * @param {object|null} [info.problem] The raw problem document, if any.
   * @param {unknown} [info.cause] Underlying error.
   */
  constructor(message, info = {}) {
    super(message, info.cause === undefined ? undefined : { cause: info.cause });
    this.name = 'KenalNikahError';
    this.status = info.status ?? 0;
    this.code = info.code ?? null;
    this.title = info.title ?? null;
    this.detail = info.detail ?? null;
    this.type = info.type ?? null;
    this.instance = info.instance ?? null;
    this.retryAfter = info.retryAfter ?? null;
    this.problem = info.problem ?? null;
  }
}

/**
 * Parses a `Retry-After` header value (delta seconds or an HTTP date).
 * @param {string|null|undefined} value
 * @param {number} [now] Current time in milliseconds, for tests.
 * @returns {number|null} Seconds to wait, or null when absent or invalid.
 */
export function parseRetryAfter(value, now = Date.now()) {
  if (value === null || value === undefined || value === '') return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return seconds;
  const date = Date.parse(value);
  if (Number.isNaN(date)) return null;
  return Math.max(0, Math.ceil((date - now) / 1000));
}

/**
 * Builds a KenalNikahError from a non-2xx fetch Response.
 * @param {Response} response
 * @returns {Promise<KenalNikahError>}
 */
export async function errorFromResponse(response) {
  const text = await response.text().catch(() => '');
  const problem = parseObject(text);
  const p = problem ?? {};
  const title = p.title || response.statusText || 'Request failed';
  const detail = p.detail || (problem ? null : text.trim().slice(0, 200) || null);
  const message = `${response.status} ${title}${detail ? `: ${detail}` : ''}`;
  return new KenalNikahError(message, {
    status: response.status,
    code: p.code ?? null,
    title,
    detail,
    type: p.type ?? null,
    instance: p.instance ?? null,
    retryAfter: parseRetryAfter(response.headers.get('retry-after')),
    problem,
  });
}

/**
 * @param {string} text
 * @returns {Record<string, any>|null}
 */
function parseObject(text) {
  if (!text) return null;
  try {
    const value = JSON.parse(text);
    return value && typeof value === 'object' && !Array.isArray(value) ? value : null;
  } catch {
    return null;
  }
}
