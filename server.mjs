#!/usr/bin/env node
/**
 * Colab MCP Bridge: local server (no dependencies).
 *
 *   AI agent  --POST /mcp-->  this server  <--long-poll /poll--  Chrome extension  -->  Colab tab
 *                                          <--POST /result-----
 *
 * 1. An agent calls an MCP tool (e.g. colab_run). We turn it into a "job".
 * 2. The Chrome extension long-polls /poll, picks the job up and runs it in the Colab tab.
 * 3. The extension POSTs the answer to /result, which resolves the agent's call.
 */
import http from 'node:http';

// ───────────────────────── Config & shared state ─────────────────────────

const PORT = +process.env.PORT || 8765;
const ALLOWED_HOSTS = new Set([`127.0.0.1:${PORT}`, `localhost:${PORT}`]); // blocks DNS-rebinding
const EXTENSION_ALIVE_MS = 60_000; // extension counts as "connected" if it polled this recently
const POLL_HOLD_MS = 25_000;       // how long /poll waits for a job before answering "nothing yet"
const DEFAULT_CALL_MS = 180_000;   // how long an agent call waits for Colab
const MAX_BODY = 1 << 20;          // 1 MiB request cap
const MAX_OUTPUT_CHARS = 200_000;  // bigger payloads through the extension channel hung in testing

const jobQueue = [];          // jobs waiting for the extension to poll
const idlePollers = [];       // extension polls currently waiting for a job
const pendingCalls = new Map(); // job id -> { resolve, reject, timer }
let nextJobId = 1;
let lastPollAt = 0;
let targetNotebook = ''; // notebook path chosen via colab_use ('' = most recently used Colab tab)

const extensionConnected = () => Date.now() - lastPollAt < EXTENSION_ALIVE_MS;

/** Reduce a Colab URL to its path, dropping ?authuser= and #scrollTo=. */
function notebookKey(url = '') {
  try { return new URL(url).pathname; } catch { return url.trim(); }
}

// ───────────────────────── Job channel to the extension ─────────────────────────

/**
 * Send a command to the Colab tab and wait for the result.
 * @param {string} cmd  command name understood by extension/page.js
 * @param {object} args command arguments
 * @param {number} ms   give up after this many milliseconds
 */
function callColab(cmd, args = {}, ms = DEFAULT_CALL_MS) {
  if (!extensionConnected()) {
    throw new Error('Chrome extension not connected. Load the extension folder in chrome://extensions, then open the Colab tab.');
  }
  return new Promise((resolve, reject) => {
    const id = nextJobId++;
    const job = { id, cmd, args, tab: targetNotebook };
    const timer = setTimeout(() => {
      pendingCalls.delete(id);
      reject(new Error('timed out waiting for Colab'));
    }, ms);
    pendingCalls.set(id, { resolve, reject, timer });

    const poller = idlePollers.shift(); // hand to a waiting poll, else queue it
    poller ? poller(job) : jobQueue.push(job);
  });
}

/** Called when the extension reports a finished job. */
function finishJob({ id, v: value, e: error }) {
  const call = pendingCalls.get(id);
  if (!call) return;
  clearTimeout(call.timer);
  pendingCalls.delete(id);
  error ? call.reject(new Error(error)) : call.resolve(value);
}

/** Wait for the next job (or null after POLL_HOLD_MS, or if the extension disconnects). */
function waitForJob(req) {
  const queued = jobQueue.shift();
  if (queued) return Promise.resolve(queued);

  return new Promise((resolve) => {
    const leave = () => {
      const i = idlePollers.indexOf(poller);
      if (i >= 0) idlePollers.splice(i, 1);
    };
    const poller = (job) => { clearTimeout(timer); resolve(job); };
    const timer = setTimeout(() => { leave(); resolve(null); }, POLL_HOLD_MS);
    idlePollers.push(poller);
    req.on('close', () => { leave(); resolve(null); }); // a dead poll must not swallow a job
  });
}

// ───────────────────────── Output formatting ─────────────────────────

/** One cell as compact text for the agent: header line, code, optional output. */
function formatCell(cell, withOutput = true) {
  const header = `[${cell.i}] ${cell.type}${cell.state ? ' ' + cell.state : ''}${cell.n ? ' #' + cell.n : ''} id=${cell.id}`;
  const output = withOutput && cell.out ? `\n--- output\n${cell.out}` : '';
  return `${header}\n${cell.code}${output}`;
}

const toJson = (value) => JSON.stringify(value);

// ───────────────────────── MCP tools ─────────────────────────
// Each tool: [description, inputProperties, handler(args), requiredArgNames?]

const cellRef = { type: 'string', description: 'Cell index (0-based) or cell id' };

const TOOLS = {
  colab_tabs: [
    'List the Colab tabs open in Chrome (url, title) and which notebook the bridge targets.',
    {},
    async () => toJson({ target: targetNotebook || 'most recently used tab', tabs: await callColab('tabs') }),
  ],

  colab_use: [
    'Target the notebook at this Colab URL (ask the user for the URL of their open tab). Every later tool acts on that tab only. Empty url = most recently used Colab tab.',
    { url: { type: 'string' } },
    async ({ url }) => {
      targetNotebook = notebookKey(url);
      return toJson(await callColab('status'));
    },
    ['url'],
  ],

  colab_status: [
    'Targeted notebook url/title, kernel state, running/queued cell indexes, System RAM, GPU RAM, disk and accelerator (read from the Colab Resources panel).',
    {},
    async () => toJson(await callColab('status')),
  ],

  colab_cells: [
    'List all cells (index, type, state, code). Set out=true to include outputs.',
    { out: { type: 'boolean' }, maxCode: { type: 'number' } },
    async (args) => (await callColab('cells', args)).map((c) => formatCell(c, args.out)).join('\n\n'),
  ],

  colab_read: [
    'Read one cell: code + output. Output defaults to its last 4000 chars; maxOut (<=200000) changes that, head=N returns the FIRST N chars instead, grep=<regex> returns only matching lines (use it on huge logs).',
    { cell: cellRef, maxOut: { type: 'number' }, head: { type: 'number' }, grep: { type: 'string' } },
    async (args) => formatCell(await callColab('read', {
      ...args,
      maxOut: Math.min(args.maxOut || 4000, MAX_OUTPUT_CHARS),
      head: args.head && Math.min(args.head, MAX_OUTPUT_CHARS),
    })),
    ['cell'],
  ],

  colab_run: [
    'Run a cell. Waits up to timeout seconds (default 120, max 240: Chrome kills the extension worker after ~5 min) and returns code+output; if still running, state=running with partial output.',
    { cell: cellRef, wait: { type: 'boolean' }, timeout: { type: 'number' } },
    async (args) => {
      const timeoutSec = Math.min(args.timeout || 120, 240);
      const cell = await callColab('run', { wait: true, ...args, timeout: timeoutSec }, (timeoutSec + 30) * 1000);
      return formatCell(cell);
    },
    ['cell'],
  ],

  colab_run_all: ['Run all cells.', {}, async () => toJson(await callColab('run_all'))],

  colab_stop: ['Interrupt the running cell(s).', {}, async () => toJson(await callColab('stop'))],

  colab_restart: [
    'Restart the whole session (kernel state and variables are lost). run_all=true also runs every cell.',
    { run_all: { type: 'boolean' } },
    async (args) => toJson(await callColab('restart', args)),
  ],

  colab_add: [
    'Add a new cell with code or markdown after cell `after` (default: end). run=true runs a code cell.',
    { type: { enum: ['code', 'markdown'] }, text: { type: 'string' }, after: cellRef, run: { type: 'boolean' } },
    async (args) => formatCell(await callColab('add', args)),
    ['text'],
  ],

  colab_delete: [
    'Delete a cell by index.',
    { cell: cellRef },
    async (args) => toJson(await callColab('delete', args)),
    ['cell'],
  ],

  colab_edit: [
    'Replace the source of an existing cell.',
    { cell: cellRef, text: { type: 'string' } },
    async (args) => formatCell(await callColab('edit', args), false),
    ['cell', 'text'],
  ],

  colab_files: [
    'List files in a runtime directory (default /content) via a temporary cell that is removed afterwards.',
    { path: { type: 'string' } },
    async (args) => {
      const { path, entries } = await callColab('files', args, 120_000);
      return `${path}\n${entries}`;
    },
  ],
};

const TOOL_LIST = Object.entries(TOOLS).map(([name, [description, properties, , required = []]]) => ({
  name, description, inputSchema: { type: 'object', properties, required },
}));

// ───────────────────────── MCP JSON-RPC ─────────────────────────

const rpcError = (id, code, message) => ({ jsonrpc: '2.0', id, error: { code, message } });

/** Answer one JSON-RPC message. Returns null for notifications (no id). */
async function handleRpc({ id, method, params }) {
  if (id === undefined) return null;
  const ok = (result) => ({ jsonrpc: '2.0', id, result });

  switch (method) {
    case 'initialize':
      return ok({
        protocolVersion: params?.protocolVersion || '2025-03-26',
        capabilities: { tools: {} },
        serverInfo: { name: 'colab-bridge', version: '1.0.0' },
      });
    case 'ping':
      return ok({});
    case 'tools/list':
      return ok({ tools: TOOL_LIST });
    case 'tools/call': {
      const tool = TOOLS[params?.name];
      if (!tool) return rpcError(id, -32602, 'unknown tool');
      try {
        const text = String(await tool[2](params.arguments || {}));
        return ok({ content: [{ type: 'text', text }] });
      } catch (err) {
        return ok({ isError: true, content: [{ type: 'text', text: err.message }] }); // tool errors go to the agent, not the transport
      }
    }
    default:
      return rpcError(id, -32601, 'method not found');
  }
}

// ───────────────────────── HTTP layer ─────────────────────────

/** Read a request body as text, aborting above MAX_BODY. */
function readBody(req) {
  return new Promise((resolve, reject) => {
    let text = '';
    req.on('data', (chunk) => {
      text += chunk;
      if (text.length > MAX_BODY) { reject(new Error('too large')); req.destroy(); }
    });
    req.on('end', () => resolve(text));
    req.on('error', reject);
  });
}

const sendJson = (res, data) => res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(data));

/** POST /mcp: one JSON-RPC message or a batch. */
async function handleMcp(req, res) {
  let message;
  try { message = JSON.parse(await readBody(req)); } catch { return res.writeHead(400).end(); }

  const answer = Array.isArray(message)
    ? (await Promise.all(message.map(handleRpc))).filter(Boolean)
    : await handleRpc(message);

  const empty = !answer || (Array.isArray(answer) && !answer.length);
  return empty ? res.writeHead(202).end() : sendJson(res, answer);
}

/** GET /poll: the extension asks for its next job. */
async function handlePoll(req, res) {
  lastPollAt = Date.now();
  const job = await waitForJob(req);
  lastPollAt = Date.now();
  return job ? sendJson(res, job) : res.writeHead(204).end();
}

/** POST /result: the extension delivers a job's result. */
async function handleResult(req, res) {
  finishJob(JSON.parse(await readBody(req)));
  return res.writeHead(200).end();
}

async function handle(req, res) {
  const isBrowserRequest = Boolean(req.headers.origin);
  // Custom header: web pages can't send it without a CORS preflight we never grant.
  const fromExtension = req.headers['x-colab-bridge'] === '1';

  if (!ALLOWED_HOSTS.has(req.headers.host)) return res.writeHead(403).end();

  if (req.url === '/mcp' && req.method === 'POST' && !isBrowserRequest) return handleMcp(req, res);
  if (req.url === '/health') return res.writeHead(200).end(JSON.stringify({ extension: extensionConnected() }));
  if (req.url === '/poll' && fromExtension) return handlePoll(req, res);
  if (req.url === '/result' && req.method === 'POST' && fromExtension) return handleResult(req, res);

  res.writeHead(404).end();
}

// ───────────────────────── Start ─────────────────────────

http.createServer((req, res) =>
  handle(req, res).catch(() => { if (!res.headersSent) res.writeHead(400); res.end(); }))
  .on('error', (e) => {
    if (e.code !== 'EADDRINUSE') throw e;
    console.error(`colab-bridge already running on port ${PORT}`); // lets agents/hooks start it blindly
    process.exit(0);
  })
  .listen(PORT, '127.0.0.1', () => console.error(`colab-bridge MCP on http://127.0.0.1:${PORT}/mcp`));

for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => process.exit(0));
process.on('unhandledRejection', (e) => console.error('unhandled', e?.message));
