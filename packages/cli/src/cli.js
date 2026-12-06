import { randomUUID } from 'node:crypto';
import { parseArgs, UsageError } from './args.js';
import { ApiError, createApi, DEFAULT_BASE_URL, SANDBOX_BASE_URL, VERSION } from './api.js';
import { COMMANDS } from './commands.js';

const GLOBAL_OPTIONS = `Global options:
  --json             Print the raw JSON response
  --sandbox          Use ${SANDBOX_BASE_URL}
  --base-url <url>   Use another API base URL (env KENALNIKAH_BASE_URL)
  --limit <n>        Items per page, 1 to 50
  --cursor <cursor>  Fetch the next page of a list
  -h, --help         Show help
  -v, --version      Show the version`;

/** @returns {string} */
export function helpText(commandName) {
  const command = COMMANDS[commandName];
  if (command) {
    const options = command.options ? `\n\n${command.options}` : '';
    return `Usage: kenalnikah ${command.usage}\n\n${command.summary}.${options}\n\n${GLOBAL_OPTIONS}`;
  }
  const width = Math.max(...Object.keys(COMMANDS).map((name) => name.length)) + 2;
  const list = Object.entries(COMMANDS)
    .map(([name, c]) => `  ${name.padEnd(width)}${c.summary}`)
    .join('\n');
  return `kenalnikah ${VERSION}: command line client for the public Kenal Nikah API (${DEFAULT_BASE_URL}).

Usage: kenalnikah <command> [arguments] [options]

Commands:
${list}

${GLOBAL_OPTIONS}

Examples:
  kenalnikah tracks
  kenalnikah memberships premium
  kenalnikah guides --category panduan
  kenalnikah search "apa itu taaruf"
  kenalnikah page panduan/apa-itu-taaruf
  kenalnikah plan create --track taaruf --target-date 2027-09-01 --stage profil-siap --focus ilmu,keuangan

Docs: https://kenalnikah.id/developers/cli`;
}

/**
 * Formats an API error for stderr.
 * @param {ApiError} err
 */
export function formatApiError(err) {
  const code = err.code ? ` [${err.code}]` : '';
  const retry = err.retryAfter !== null ? ` Retry after ${err.retryAfter} s.` : '';
  return `kenalnikah: ${err.message}${code}${retry}`;
}

function resolveBaseUrl(flags, env) {
  if (flags.baseUrl) return flags.baseUrl;
  if (flags.sandbox) return SANDBOX_BASE_URL;
  return env.KENALNIKAH_BASE_URL || DEFAULT_BASE_URL;
}

/**
 * Runs the CLI and resolves with the process exit code.
 * @param {string[]} argv Arguments without the node and script paths.
 * @param {object} [io] Injection points for tests.
 * @param {{write(text: string): unknown}} [io.stdout]
 * @param {{write(text: string): unknown}} [io.stderr]
 * @param {Record<string, string|undefined>} [io.env]
 * @param {typeof fetch} [io.fetch]
 * @param {number} [io.pollIntervalMs]
 * @returns {Promise<number>} 0 on success, 1 on API or network errors, 2 on usage errors.
 */
export async function main(argv, io = {}) {
  const stdout = io.stdout ?? process.stdout;
  const stderr = io.stderr ?? process.stderr;
  const print = (stream, text) => stream.write(`${text}\n`);
  let parsed;
  try {
    parsed = parseArgs(argv);
  } catch (err) {
    print(stderr, `kenalnikah: ${err.message}\nRun "kenalnikah --help" for usage.`);
    return 2;
  }
  const { flags, positionals } = parsed;
  const [name, ...args] = positionals;
  if (flags.version) {
    print(stdout, VERSION);
    return 0;
  }
  if (!name || name === 'help' || flags.help) {
    print(stdout, helpText(name === 'help' ? args[0] : name));
    return 0;
  }
  const command = COMMANDS[name];
  if (!command) {
    print(stderr, `kenalnikah: unknown command "${name}"\nRun "kenalnikah --help" for usage.`);
    return 2;
  }
  try {
    const api = createApi({ baseUrl: resolveBaseUrl(flags, io.env ?? process.env), fetch: io.fetch ?? globalThis.fetch });
    const ctx = { api, flags, args, pollIntervalMs: io.pollIntervalMs, newKey: randomUUID };
    const result = await command.run(ctx);
    print(stdout, flags.json ? JSON.stringify(result.data, null, 2) : result.text);
    return 0;
  } catch (err) {
    if (err instanceof UsageError) {
      print(stderr, `kenalnikah: ${err.message}\nUsage: kenalnikah ${command.usage}`);
      return 2;
    }
    if (err instanceof ApiError) {
      print(stderr, flags.json && err.problem ? JSON.stringify(err.problem, null, 2) : formatApiError(err));
      return 1;
    }
    print(stderr, `kenalnikah: ${err instanceof Error ? err.message : String(err)}`);
    return 1;
  }
}
