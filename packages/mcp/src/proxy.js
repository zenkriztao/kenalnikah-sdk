// Forwards newline-delimited JSON-RPC messages to a remote Streamable HTTP MCP server.

export const VERSION = '0.1.0';
export const DEFAULT_URL = 'https://kenalnikah.id/mcp';
export const DEFAULT_TIMEOUT_MS = 60_000;

/** JSON-RPC error codes used by the proxy. */
export const ErrorCode = Object.freeze({
  PARSE_ERROR: -32700,
  INVALID_REQUEST: -32600,
  /** Implementation defined: the remote server is unreachable or answered badly. */
  REMOTE_ERROR: -32000,
});

class RemoteHttpError extends Error {
  constructor(status, body) {
    const snippet = body.replace(/\s+/g, ' ').trim().slice(0, 200);
    super(`HTTP ${status}${snippet ? `: ${snippet}` : ''}`);
    this.status = status;
  }
}

/**
 * Creates a proxy that forwards one JSON-RPC message per stdin line.
 * @param {object} options
 * @param {(message: object) => void} options.write Writes one JSON-RPC message to the client.
 * @param {string} [options.url] Remote MCP endpoint.
 * @param {typeof fetch} [options.fetch]
 * @param {(text: string) => void} [options.log] Diagnostic logger (stderr).
 * @param {number} [options.timeoutMs] Per request timeout, 0 disables it.
 * @param {string} [options.userAgent]
 * @returns {{handleLine(line: string): Promise<void>}}
 */
export function createProxy({
  write,
  url = DEFAULT_URL,
  fetch = globalThis.fetch,
  log = () => {},
  timeoutMs = DEFAULT_TIMEOUT_MS,
  userAgent = `kenalnikah-mcp/${VERSION}`,
}) {
  const session = { protocolVersion: null, sessionId: null };

  async function post(message, ids) {
    const headers = {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      'user-agent': userAgent,
    };
    if (session.protocolVersion) headers['mcp-protocol-version'] = session.protocolVersion;
    if (session.sessionId) headers['mcp-session-id'] = session.sessionId;
    const init = { method: 'POST', headers, body: JSON.stringify(message) };
    if (timeoutMs > 0) init.signal = AbortSignal.timeout(timeoutMs);
    const response = await fetch(url, init);
    const sessionId = response.headers.get('mcp-session-id');
    if (sessionId) session.sessionId = sessionId;
    const type = (response.headers.get('content-type') ?? '').toLowerCase();
    if (response.ok && type.includes('text/event-stream')) {
      return readSse(response.body, ids, (reason) => log(`skipped SSE event: ${reason}`));
    }
    const text = await response.text();
    const replies = jsonRpcMessages(text);
    if (replies === null) {
      if (!response.ok) throw new RemoteHttpError(response.status, text);
      throw new Error('remote answered with invalid JSON');
    }
    if (!response.ok && replies.length === 0) throw new RemoteHttpError(response.status, text);
    return replies;
  }

  function remember(message, replies) {
    if (message?.method !== 'initialize') return;
    const reply = replies.find((r) => r.id === message.id);
    const version = reply?.result?.protocolVersion;
    if (typeof version === 'string') session.protocolVersion = version;
  }

  async function handleLine(line) {
    const text = line.trim();
    if (!text) return;
    let message;
    try {
      message = JSON.parse(text);
    } catch {
      write(rpcError(null, ErrorCode.PARSE_ERROR, 'Parse error: each stdin line must be one JSON-RPC message'));
      return;
    }
    if (message === null || typeof message !== 'object') {
      write(rpcError(null, ErrorCode.INVALID_REQUEST, 'Invalid Request'));
      return;
    }
    const ids = requestIds(message);
    try {
      const replies = await post(message, ids);
      remember(message, replies);
      replies.forEach(write);
      const answered = new Set(replies.filter((r) => r.method === undefined).map((r) => r.id));
      for (const id of ids.filter((value) => !answered.has(value))) {
        write(rpcError(id, ErrorCode.REMOTE_ERROR, `Kenal Nikah MCP server at ${url} returned no response`));
      }
    } catch (err) {
      const reason = describe(err, timeoutMs);
      log(`${methodsOf(message)} failed: ${reason}`);
      const data = { url, ...(err instanceof RemoteHttpError ? { status: err.status } : {}) };
      for (const id of ids) {
        write(rpcError(id, ErrorCode.REMOTE_ERROR, `Kenal Nikah MCP server at ${url} failed: ${reason}`, data));
      }
    }
  }

  return { handleLine };
}

/**
 * Reads JSON-RPC messages from a Server-Sent Events body. Stops early once every
 * request id has a response, so an open stream never blocks the client.
 * @param {ReadableStream<Uint8Array>|null} body
 * @param {Array<string|number>} ids Request ids awaiting a response.
 * @param {(reason: string) => void} [onSkip]
 * @returns {Promise<object[]>}
 */
export async function readSse(body, ids, onSkip = () => {}) {
  const messages = [];
  if (!body) return messages;
  const waiting = new Set(ids);
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    for (;;) {
      const { value, done } = await reader.read();
      buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
      const events = buffer.split(/\r\n\r\n|\n\n|\r\r/);
      buffer = done ? '' : events.pop();
      for (const event of events) {
        for (const message of parseSseEvent(event, onSkip)) {
          messages.push(message);
          if (message.method === undefined) waiting.delete(message.id);
        }
      }
      if (done || (ids.length > 0 && waiting.size === 0)) break;
    }
  } finally {
    reader.cancel().catch(() => {});
  }
  return messages;
}

/**
 * Parses one SSE event block into JSON-RPC messages (empty for comments and pings).
 * @param {string} event
 * @param {(reason: string) => void} [onSkip]
 * @returns {object[]}
 */
export function parseSseEvent(event, onSkip = () => {}) {
  const data = event
    .split(/\r\n|\n|\r/)
    .filter((line) => line.startsWith('data:'))
    .map((line) => line.slice(5).replace(/^ /, ''))
    .join('\n');
  if (!data.trim()) return [];
  const messages = jsonRpcMessages(data);
  if (messages === null) {
    onSkip(`invalid JSON: ${data.slice(0, 80)}`);
    return [];
  }
  return messages;
}

/**
 * Parses text into JSON-RPC message objects. Returns null for invalid JSON.
 * @param {string} text
 * @returns {object[]|null}
 */
function jsonRpcMessages(text) {
  if (!text.trim()) return [];
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  const list = Array.isArray(value) ? value : [value];
  return list.filter((m) => m !== null && typeof m === 'object' && m.jsonrpc === '2.0');
}

/** Ids of the requests (not notifications or responses) in a message or batch. */
export function requestIds(message) {
  const list = Array.isArray(message) ? message : [message];
  return list
    .filter((m) => m && typeof m === 'object' && typeof m.method === 'string' && m.id !== undefined && m.id !== null)
    .map((m) => m.id);
}

/** Builds a JSON-RPC error response. */
export function rpcError(id, code, message, data) {
  const error = data === undefined ? { code, message } : { code, message, data };
  return { jsonrpc: '2.0', id, error };
}

function methodsOf(message) {
  const list = Array.isArray(message) ? message : [message];
  return list.map((m) => m?.method ?? 'response').join(', ');
}

function describe(err, timeoutMs) {
  if (!(err instanceof Error)) return String(err);
  if (err.name === 'TimeoutError') return `timed out after ${Math.round(timeoutMs / 1000)} s`;
  const cause = err.cause && typeof err.cause === 'object' ? err.cause.code || err.cause.message : undefined;
  return cause ? `${err.message} (${cause})` : err.message;
}
