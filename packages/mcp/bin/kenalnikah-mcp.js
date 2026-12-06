#!/usr/bin/env node
// stdout carries JSON-RPC only; every diagnostic goes to stderr.
import { run } from '../src/main.js';

process.stdout.on('error', (err) => {
  if (err.code === 'EPIPE') process.exit(0);
  process.stderr.write(`[kenalnikah-mcp] stdout error: ${err.message}\n`);
  process.exit(1);
});

run({
  argv: process.argv.slice(2),
  env: process.env,
  stdin: process.stdin,
  stdout: process.stdout,
  stderr: process.stderr,
}).then(
  (code) => {
    process.exitCode = code;
  },
  (err) => {
    process.stderr.write(`[kenalnikah-mcp] fatal: ${err instanceof Error ? err.stack : err}\n`);
    process.exitCode = 1;
  },
);
