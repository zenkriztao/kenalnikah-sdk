/** Raised for invalid command line usage. The CLI exits with code 2. */
export class UsageError extends Error {
  constructor(message) {
    super(message);
    this.name = 'UsageError';
  }
}

const BOOLEAN_FLAGS = new Set(['json', 'sandbox', 'help', 'version', 'wait']);
const VALUE_FLAGS = new Set([
  'base-url',
  'category',
  'query',
  'kind',
  'limit',
  'cursor',
  'track',
  'target-date',
  'stage',
  'focus',
  'idempotency-key',
]);
const SHORT_FLAGS = { h: 'help', v: 'version', q: 'query' };

/**
 * Parses argv into flags (camelCased) and positionals.
 * Supports `--flag value`, `--flag=value`, `--no-<boolean>`, `-h`, `-v`, `-q value` and `--`.
 * @param {string[]} argv
 * @returns {{flags: Record<string, string|boolean>, positionals: string[]}}
 */
export function parseArgs(argv) {
  const flags = {};
  const positionals = [];
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--') {
      positionals.push(...argv.slice(i + 1));
      break;
    }
    const long = toLongFlag(arg);
    if (long === null) {
      positionals.push(arg);
      continue;
    }
    const { name, inline } = long;
    if (name.startsWith('no-') && BOOLEAN_FLAGS.has(name.slice(3))) {
      flags[camel(name.slice(3))] = false;
    } else if (BOOLEAN_FLAGS.has(name)) {
      if (inline !== undefined) throw new UsageError(`--${name} does not take a value`);
      flags[camel(name)] = true;
    } else if (VALUE_FLAGS.has(name)) {
      const value = inline ?? argv[i + 1];
      if (value === undefined || (inline === undefined && value.startsWith('-') && value !== '-')) {
        throw new UsageError(`--${name} needs a value`);
      }
      if (inline === undefined) i += 1;
      flags[camel(name)] = value;
    } else {
      throw new UsageError(`Unknown option: ${arg.split('=')[0]}`);
    }
  }
  return { flags, positionals };
}

/** @returns {{name: string, inline?: string}|null} */
function toLongFlag(arg) {
  if (arg.startsWith('--') && arg.length > 2) {
    const eq = arg.indexOf('=');
    return eq === -1 ? { name: arg.slice(2) } : { name: arg.slice(2, eq), inline: arg.slice(eq + 1) };
  }
  if (/^-[a-zA-Z]$/.test(arg)) {
    const name = SHORT_FLAGS[arg.slice(1)];
    if (!name) throw new UsageError(`Unknown option: ${arg}`);
    return { name };
  }
  return null;
}

function camel(name) {
  return name.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
}

/**
 * Splits a comma separated list, dropping blanks.
 * @param {string|undefined} value
 * @returns {string[]|undefined}
 */
export function splitList(value) {
  if (value === undefined) return undefined;
  return String(value)
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
}
