import { createInterface } from 'node:readline';
import { once } from 'node:events';
import { createProxy, DEFAULT_TIMEOUT_MS, DEFAULT_URL, VERSION } from './proxy.js';

export const HELP = `kenalnikah-mcp ${VERSION}
Stdio bridge to the Kenal Nikah MCP server. Reads JSON-RPC messages from stdin,
forwards them to the remote Streamable HTTP endpoint and writes the replies to stdout.

Usage: kenalnikah-mcp [--url <url>]

Options:
  --url <url>     Remote MCP endpoint (env KENALNIKAH_MCP_URL). Default ${DEFAULT_URL}
  -h, --help      Show help
  -v, --version   Show the version

Environment:
  KENALNIKAH_MCP_URL          Remote MCP endpoint
  KENALNIKAH_MCP_TIMEOUT_MS   Per request timeout, default ${DEFAULT_TIMEOUT_MS}

Client configuration:
  {"mcpServers": {"kenalnikah": {"command": "npx", "args": ["-y", "kenalnikah-mcp"]}}}

Docs: https://kenalnikah.id/developers/mcp`;

/**
 * Parses command line flags and environment variables.
 * @param {string[]} argv
 * @param {Record<string, string|undefined>} env
 * @returns {{url: string, timeoutMs: number, help: boolean, version: boolean}}
 */
export function parseOptions(argv, env = {}) {
  const options = { url: env.KENALNIKAH_MCP_URL || DEFAULT_URL, timeoutMs: DEFAULT_TIMEOUT_MS, help: false, version: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '-h' || arg === '--help') options.help = true;
    else if (arg === '-v' || arg === '--version') options.version = true;
    else if (arg.startsWith('--url=')) options.url = arg.slice('--url='.length);
    else if (arg === '--url') {
      if (argv[i + 1] === undefined) throw new Error('--url needs a value');
      options.url = argv[i + 1];
      i += 1;
    } else throw new Error(`Unknown argument: ${arg}`);
  }
  let parsed;
  try {
    parsed = new URL(options.url);
  } catch {
    throw new Error(`Invalid URL: ${options.url}`);
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') throw new Error(`URL must use http or https: ${options.url}`);
  const timeout = Number(env.KENALNIKAH_MCP_TIMEOUT_MS);
  if (env.KENALNIKAH_MCP_TIMEOUT_MS !== undefined && Number.isFinite(timeout) && timeout >= 0) options.timeoutMs = timeout;
  return options;
}

/**
 * Runs the stdio bridge until stdin closes and every forwarded request has settled.
 * @param {object} io
 * @param {string[]} io.argv
 * @param {Record<string, string|undefined>} io.env
 * @param {NodeJS.ReadableStream} io.stdin
 * @param {{write(text: string): unknown}} io.stdout
 * @param {{write(text: string): unknown}} io.stderr
 * @param {typeof fetch} [io.fetch]
 * @returns {Promise<number>} Exit code.
 */
export async function run({ argv, env, stdin, stdout, stderr, fetch = globalThis.fetch }) {
  let options;
  try {
    options = parseOptions(argv, env);
  } catch (err) {
    stderr.write(`kenalnikah-mcp: ${err.message}\nRun "kenalnikah-mcp --help" for usage.\n`);
    return 2;
  }
  if (options.version) {
    stdout.write(`${VERSION}\n`);
    return 0;
  }
  if (options.help) {
    stdout.write(`${HELP}\n`);
    return 0;
  }
  if (typeof fetch !== 'function') {
    stderr.write('kenalnikah-mcp: global fetch is missing, use Node 18 or newer\n');
    return 1;
  }
  const log = (text) => stderr.write(`[kenalnikah-mcp] ${text}\n`);
  const write = (message) => stdout.write(`${JSON.stringify(message)}\n`);
  const proxy = createProxy({ url: options.url, fetch, write, log, timeoutMs: options.timeoutMs });
  log(`${VERSION} forwarding stdio to ${options.url}`);

  const pending = new Set();
  const lines = createInterface({ input: stdin, crlfDelay: Infinity });
  lines.on('line', (line) => {
    const task = proxy.handleLine(line).catch((err) => log(`unexpected error: ${err?.stack ?? err}`));
    pending.add(task);
    task.finally(() => pending.delete(task));
  });
  await once(lines, 'close');
  await Promise.allSettled([...pending]);
  return 0;
}
