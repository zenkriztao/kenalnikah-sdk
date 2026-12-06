import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { createProxy, parseSseEvent, requestIds, ErrorCode, VERSION, DEFAULT_URL } from '../src/proxy.js';
import { parseOptions } from '../src/main.js';

const PROTOCOL = '2025-06-18';
const received = [];
let server;
let remoteUrl;

const TOOLS = [{ name: 'list_tracks', description: 'List tracks', inputSchema: { type: 'object' } }];

/** Fake remote MCP server covering JSON, SSE, 202, HTTP errors and JSON-RPC errors. */
function handle(req, res, body) {
  const msg = JSON.parse(body);
  received.push({ headers: req.headers, msg });
  const reply = (result) => JSON.stringify({ jsonrpc: '2.0', id: msg.id, result });
  const sendJson = (text, status = 200) => {
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(text);
  };
  switch (msg.method) {
    case 'initialize':
      res.setHeader('mcp-session-id', 'sess-1');
      return sendJson(reply({ protocolVersion: PROTOCOL, capabilities: { tools: {} }, serverInfo: { name: 'id.kenalnikah/kenalnikah', version: '1.0.0' } }));
    case 'notifications/initialized':
      res.writeHead(202);
      return res.end();
    case 'tools/list':
      return sendJson(reply({ tools: TOOLS }));
    case 'tools/call': {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
      const progress = { jsonrpc: '2.0', method: 'notifications/progress', params: { progressToken: 't', progress: 1 } };
      res.write(`: ping\r\n\r\nevent: message\r\ndata: ${JSON.stringify(progress)}\r\n\r\n`);
      // The response is split over two writes and the stream is left open on purpose.
      const text = `data: ${reply({ content: [{ type: 'text', text: 'ok' }] })}\n\n`;
      res.write(text.slice(0, 20));
      return setTimeout(() => res.write(text.slice(20)), 10);
    }
    case 'broken':
      res.writeHead(502, { 'content-type': 'text/html' });
      return res.end('<html><body>Bad gateway</body></html>');
    default:
      return sendJson(JSON.stringify({ jsonrpc: '2.0', id: msg.id, error: { code: -32601, message: 'Method not found' } }));
  }
}

before(async () => {
  server = createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => handle(req, res, body));
  });
  server.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  remoteUrl = `http://127.0.0.1:${server.address().port}/mcp`;
});

after(() => {
  server.closeAllConnections?.();
  server.close();
});

function collect(url = remoteUrl) {
  const out = [];
  const logs = [];
  const proxy = createProxy({ url, write: (m) => out.push(m), log: (t) => logs.push(t), timeoutMs: 5000 });
  return { proxy, out, logs };
}

const line = (msg) => JSON.stringify(msg);
const initialize = { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: PROTOCOL, capabilities: {}, clientInfo: { name: 'test', version: '0' } } };

async function closedPortUrl() {
  const temp = createServer();
  temp.listen(0, '127.0.0.1');
  await new Promise((resolve) => temp.once('listening', resolve));
  const port = temp.address().port;
  await new Promise((resolve) => temp.close(resolve));
  return `http://127.0.0.1:${port}/mcp`;
}

test('VERSION matches package.json and default URL is the product server', async () => {
  const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(VERSION, pkg.version);
  assert.equal(pkg.mcpName, 'id.kenalnikah/kenalnikah');
  assert.equal(DEFAULT_URL, 'https://kenalnikah.id/mcp');
});

test('initialize and tools/list are forwarded and answered', async () => {
  received.length = 0;
  const { proxy, out } = collect();
  await proxy.handleLine(line(initialize));
  await proxy.handleLine(line({ jsonrpc: '2.0', id: 2, method: 'tools/list' }));
  assert.equal(out.length, 2);
  assert.equal(out[0].id, 1);
  assert.equal(out[0].result.serverInfo.name, 'id.kenalnikah/kenalnikah');
  assert.deepEqual(out[1], { jsonrpc: '2.0', id: 2, result: { tools: TOOLS } });

  const [first, second] = received;
  assert.equal(first.headers['content-type'], 'application/json');
  assert.equal(first.headers.accept, 'application/json, text/event-stream');
  assert.match(first.headers['user-agent'], /^kenalnikah-mcp\//);
  assert.equal(first.headers['mcp-protocol-version'], undefined);
  assert.equal(second.headers['mcp-protocol-version'], PROTOCOL);
  assert.equal(second.headers['mcp-session-id'], 'sess-1');
});

test('notifications are forwarded without writing any response', async () => {
  received.length = 0;
  const { proxy, out } = collect();
  await proxy.handleLine(line({ jsonrpc: '2.0', method: 'notifications/initialized' }));
  assert.equal(out.length, 0);
  assert.equal(received.length, 1);
  assert.equal(received[0].msg.method, 'notifications/initialized');
});

test('SSE bodies are parsed, including notifications, and an open stream does not block', async () => {
  const { proxy, out } = collect();
  await proxy.handleLine(line({ jsonrpc: '2.0', id: 'call-1', method: 'tools/call', params: { name: 'list_tracks', arguments: {} } }));
  assert.equal(out.length, 2);
  assert.equal(out[0].method, 'notifications/progress');
  assert.deepEqual(out[1], { jsonrpc: '2.0', id: 'call-1', result: { content: [{ type: 'text', text: 'ok' }] } });
});

test('remote JSON-RPC errors are passed through unchanged', async () => {
  const { proxy, out } = collect();
  await proxy.handleLine(line({ jsonrpc: '2.0', id: 7, method: 'does/not-exist' }));
  assert.deepEqual(out, [{ jsonrpc: '2.0', id: 7, error: { code: -32601, message: 'Method not found' } }]);
});

test('HTTP errors without a JSON-RPC body become JSON-RPC errors', async () => {
  const { proxy, out, logs } = collect();
  await proxy.handleLine(line({ jsonrpc: '2.0', id: 8, method: 'broken' }));
  assert.equal(out.length, 1);
  assert.equal(out[0].id, 8);
  assert.equal(out[0].error.code, ErrorCode.REMOTE_ERROR);
  assert.match(out[0].error.message, /HTTP 502: <html><body>Bad gateway/);
  assert.equal(out[0].error.data.status, 502);
  assert.equal(logs.length, 1);
});

test('an unreachable remote yields a JSON-RPC error for requests and nothing for notifications', async () => {
  const url = await closedPortUrl();
  const { proxy, out, logs } = collect(url);
  await proxy.handleLine(line({ jsonrpc: '2.0', id: 3, method: 'tools/list' }));
  await proxy.handleLine(line({ jsonrpc: '2.0', method: 'notifications/initialized' }));
  assert.equal(out.length, 1);
  assert.equal(out[0].jsonrpc, '2.0');
  assert.equal(out[0].id, 3);
  assert.equal(out[0].error.code, ErrorCode.REMOTE_ERROR);
  assert.ok(out[0].error.message.includes(url));
  assert.equal(out[0].error.data.url, url);
  assert.equal(logs.length, 2);
});

test('invalid JSON lines get a parse error and blank lines are ignored', async () => {
  const { proxy, out } = collect();
  await proxy.handleLine('   ');
  await proxy.handleLine('{not json');
  await proxy.handleLine('42');
  assert.equal(out.length, 2);
  assert.deepEqual(out[0].error.code, ErrorCode.PARSE_ERROR);
  assert.equal(out[0].id, null);
  assert.deepEqual(out[1].error.code, ErrorCode.INVALID_REQUEST);
});

test('parseSseEvent joins multi-line data and skips comments', () => {
  const msg = { jsonrpc: '2.0', id: 1, result: {} };
  assert.deepEqual(parseSseEvent(': keepalive'), []);
  assert.deepEqual(parseSseEvent(`event: message\r\nid: 5\r\ndata: ${JSON.stringify(msg)}`), [msg]);
  assert.deepEqual(parseSseEvent('data: {"jsonrpc":"2.0",\ndata: "id":2,"result":{}}'), [{ jsonrpc: '2.0', id: 2, result: {} }]);
  const skipped = [];
  assert.deepEqual(parseSseEvent('data: nope', (r) => skipped.push(r)), []);
  assert.equal(skipped.length, 1);
});

test('requestIds ignores notifications and responses', () => {
  assert.deepEqual(requestIds({ jsonrpc: '2.0', id: 1, method: 'a' }), [1]);
  assert.deepEqual(requestIds({ jsonrpc: '2.0', method: 'notifications/x' }), []);
  assert.deepEqual(requestIds({ jsonrpc: '2.0', id: 4, result: {} }), []);
  assert.deepEqual(requestIds([{ jsonrpc: '2.0', id: 'a', method: 'x' }, { jsonrpc: '2.0', method: 'y' }]), ['a']);
});

test('parseOptions reads --url, KENALNIKAH_MCP_URL and rejects bad input', () => {
  assert.equal(parseOptions([], {}).url, 'https://kenalnikah.id/mcp');
  assert.equal(parseOptions([], { KENALNIKAH_MCP_URL: 'http://localhost:3000/mcp' }).url, 'http://localhost:3000/mcp');
  assert.equal(parseOptions(['--url', 'https://a.test/mcp'], { KENALNIKAH_MCP_URL: 'http://b.test' }).url, 'https://a.test/mcp');
  assert.equal(parseOptions(['--url=https://c.test/mcp']).url, 'https://c.test/mcp');
  assert.equal(parseOptions([], { KENALNIKAH_MCP_TIMEOUT_MS: '1500' }).timeoutMs, 1500);
  assert.throws(() => parseOptions(['--url']), /needs a value/);
  assert.throws(() => parseOptions(['--url', 'not a url']), /Invalid URL/);
  assert.throws(() => parseOptions(['--url', 'ftp://x.test']), /http or https/);
  assert.throws(() => parseOptions(['--port', '1']), /Unknown argument/);
});

/** Spawns the real bin, writes the given lines to stdin and collects the output. */
function runBin(args, input) {
  const bin = fileURLToPath(new URL('../bin/kenalnikah-mcp.js', import.meta.url));
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [bin, ...args], { stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, KENALNIKAH_MCP_URL: '' } });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => (stdout += chunk));
    child.stderr.on('data', (chunk) => (stderr += chunk));
    child.on('error', reject);
    child.on('close', (code) => resolve({ code, stdout, stderr }));
    child.stdin.end(input);
  });
}

test('the bin speaks newline-delimited JSON-RPC over stdio', async () => {
  const input = [
    line(initialize),
    line({ jsonrpc: '2.0', method: 'notifications/initialized' }),
    line({ jsonrpc: '2.0', id: 2, method: 'tools/list' }),
  ].join('\n');
  const { code, stdout, stderr } = await runBin(['--url', remoteUrl], `${input}\n`);
  assert.equal(code, 0, stderr);
  const lines = stdout.trim().split('\n');
  assert.equal(lines.length, 2, stdout);
  const ids = lines.map((l) => JSON.parse(l).id).sort();
  assert.deepEqual(ids, [1, 2]);
  assert.match(stderr, /forwarding stdio to http:\/\/127\.0\.0\.1/);
});

test('the bin answers with a JSON-RPC error when the remote is unreachable', async () => {
  const url = await closedPortUrl();
  const { code, stdout } = await runBin(['--url', url], `${line({ jsonrpc: '2.0', id: 9, method: 'tools/list' })}\n`);
  assert.equal(code, 0);
  const reply = JSON.parse(stdout.trim());
  assert.equal(reply.id, 9);
  assert.equal(reply.error.code, ErrorCode.REMOTE_ERROR);
});

test('the bin prints help and version and rejects bad flags', async () => {
  const help = await runBin(['--help'], '');
  assert.equal(help.code, 0);
  assert.match(help.stdout, /Usage: kenalnikah-mcp/);
  const version = await runBin(['--version'], '');
  assert.equal(version.stdout.trim(), VERSION);
  const bad = await runBin(['--nope'], '');
  assert.equal(bad.code, 2);
  assert.equal(bad.stdout, '');
});
