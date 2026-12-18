#!/usr/bin/env node
// Local MCP server (streamable HTTP, no deps). Claude/Codex talk to /mcp; the Chrome extension long-polls /poll.
import http from 'node:http';

const PORT = +process.env.PORT || 8765;
const HOSTS = new Set([`127.0.0.1:${PORT}`, `localhost:${PORT}`]); // blocks DNS-rebinding
const queue = [], waiters = [], pending = new Map();
let nextId = 1, lastPoll = 0, target = ''; // target: notebook URL path the user picked via colab_use ('' = most recent Colab tab)
const nbKey = (u = '') => { try { return new URL(u).pathname; } catch { return u.trim(); } }; // drops ?authuser= and #scrollTo=

function call(cmd, args = {}, ms = 180000) {
  if (Date.now() - lastPoll > 60000) throw new Error('Chrome extension not connected. Load the extension folder in chrome://extensions, then open the Colab tab.');
  return new Promise((resolve, reject) => {
    const id = nextId++, job = { id, cmd, args, tab: target };
    const t = setTimeout(() => { pending.delete(id); reject(new Error('timed out waiting for Colab')); }, ms);
    pending.set(id, { resolve, reject, t });
    const w = waiters.shift();
    w ? w(job) : queue.push(job);
  });
}

// ---- formatting: keep agent output small ----
const cellTxt = (c, out = true) =>
  `[${c.i}] ${c.type}${c.state ? ' ' + c.state : ''}${c.n ? ' #' + c.n : ''} id=${c.id}\n${c.code}` + (out && c.out ? `\n--- output\n${c.out}` : '');

const CAP = 200000; // bigger payloads through the extension channel hung in testing
const num = { type: 'string', description: 'Cell index (0-based) or cell id' };
const TOOLS = {
  colab_tabs: ['List the Colab tabs open in Chrome (url, title) and which notebook the bridge targets.', {}, () => call('tabs').then((r) => JSON.stringify({ target: target || 'most recently used tab', tabs: r }))],
  colab_use: ['Target the notebook at this Colab URL (ask the user for the URL of their open tab). Every later tool acts on that tab only. Empty url = most recently used Colab tab.',
    { url: { type: 'string' } }, (a) => { target = nbKey(a.url); return call('status').then(JSON.stringify); }, ['url']],
  colab_status: ['Targeted notebook url/title, kernel state, running/queued cell indexes, System RAM, GPU RAM, disk and accelerator (read from the Colab Resources panel).', {}, () => call('status').then(JSON.stringify)],
  colab_cells: ['List all cells (index, type, state, code). Set out=true to include outputs.', { out: { type: 'boolean' }, maxCode: { type: 'number' } },
    (a) => call('cells', a).then((r) => r.map((c) => cellTxt(c, a.out)).join('\n\n'))],
  colab_read: ['Read one cell: code + output. Output defaults to its last 4000 chars; maxOut (<=200000) changes that, head=N returns the FIRST N chars instead, grep=<regex> returns only matching lines (use it on huge logs).',
    { cell: num, maxOut: { type: 'number' }, head: { type: 'number' }, grep: { type: 'string' } },
    (a) => call('read', { ...a, maxOut: Math.min(a.maxOut || 4000, CAP), head: a.head && Math.min(a.head, CAP) }).then(cellTxt), ['cell']],
  colab_run: ['Run a cell. Waits up to timeout seconds (default 120, max 240: Chrome kills the extension worker after ~5 min) and returns code+output; if still running, state=running with partial output.',
    { cell: num, wait: { type: 'boolean' }, timeout: { type: 'number' } }, (a) => { const t = Math.min(a.timeout || 120, 240); return call('run', { wait: true, ...a, timeout: t }, (t + 30) * 1000).then(cellTxt); }, ['cell']],
  colab_run_all: ['Run all cells.', {}, () => call('run_all').then(JSON.stringify)],
  colab_stop: ['Interrupt the running cell(s).', {}, () => call('stop').then(JSON.stringify)],
  colab_restart: ['Restart the whole session (kernel state and variables are lost). run_all=true also runs every cell.', { run_all: { type: 'boolean' } }, (a) => call('restart', a).then(JSON.stringify)],
  colab_add: ['Add a new cell with code or markdown after cell `after` (default: end). run=true runs a code cell.',
    { type: { enum: ['code', 'markdown'] }, text: { type: 'string' }, after: num, run: { type: 'boolean' } }, (a) => call('add', a).then(cellTxt), ['text']],
  colab_delete: ['Delete a cell by index.', { cell: num }, (a) => call('delete', a).then(JSON.stringify), ['cell']],
  colab_edit: ['Replace the source of an existing cell.', { cell: num, text: { type: 'string' } }, (a) => call('edit', a).then((c) => cellTxt(c, false)), ['cell', 'text']],
  colab_files: ['List files in a runtime directory (default /content) via a temporary cell that is removed afterwards.', { path: { type: 'string' } },
    (a) => call('files', a, 120000).then((r) => `${r.path}\n${r.entries}`)],
};
const toolList = Object.entries(TOOLS).map(([name, [description, properties, , required = []]]) => ({
  name, description, inputSchema: { type: 'object', properties, required },
}));

async function rpc(m) {
  const { id, method, params } = m;
  const ok = (result) => ({ jsonrpc: '2.0', id, result });
  if (id === undefined) return null; // notification
  if (method === 'initialize') return ok({ protocolVersion: params?.protocolVersion || '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'colab-bridge', version: '1.0.0' } });
  if (method === 'ping') return ok({});
  if (method === 'tools/list') return ok({ tools: toolList });
  if (method === 'tools/call') {
    const t = TOOLS[params?.name];
    if (!t) return { jsonrpc: '2.0', id, error: { code: -32602, message: 'unknown tool' } };
    try { return ok({ content: [{ type: 'text', text: String(await t[2](params.arguments || {})) }] }); }
    catch (e) { return ok({ isError: true, content: [{ type: 'text', text: e.message }] }); }
  }
  return { jsonrpc: '2.0', id, error: { code: -32601, message: 'method not found' } };
}

const MAX = 1 << 20; // 1 MiB request cap
const body = (req) => new Promise((resolve, reject) => {
  let s = '';
  req.on('data', (d) => { s += d; if (s.length > MAX) { reject(new Error('too large')); req.destroy(); } });
  req.on('end', () => resolve(s));
  req.on('error', reject);
});

http.createServer((req, res) => handle(req, res).catch(() => { if (!res.headersSent) res.writeHead(400); res.end(); }))
  .on('error', (e) => { if (e.code !== 'EADDRINUSE') throw e; console.error(`colab-bridge already running on port ${PORT}`); process.exit(0); }) // lets agents/hooks start it blindly
  .listen(PORT, '127.0.0.1', () => console.error(`colab-bridge MCP on http://127.0.0.1:${PORT}/mcp`));

async function handle(req, res) {
  const origin = req.headers.origin || '';
  const fromExt = req.headers['x-colab-bridge'] === '1'; // custom header: web pages can't send it without a CORS preflight we never grant
  if (!HOSTS.has(req.headers.host)) return res.writeHead(403).end();
  if (req.url === '/mcp' && req.method === 'POST' && !origin) {
    let msg; try { msg = JSON.parse(await body(req)); } catch { return res.writeHead(400).end(); }
    const out = Array.isArray(msg) ? (await Promise.all(msg.map(rpc))).filter(Boolean) : await rpc(msg);
    if (!out || (Array.isArray(out) && !out.length)) return res.writeHead(202).end();
    return res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(out));
  }
  if (req.url === '/health') return res.writeHead(200).end(JSON.stringify({ extension: Date.now() - lastPoll < 60000 }));
  if (req.url === '/poll' && fromExt) {
    lastPoll = Date.now();
    const job = queue.shift() || (await new Promise((resolve) => {
      const w = (j) => { clearTimeout(t); resolve(j); };
      const t = setTimeout(() => { const i = waiters.indexOf(w); if (i >= 0) waiters.splice(i, 1); resolve(null); }, 25000);
      waiters.push(w);
      req.on('close', () => { const i = waiters.indexOf(w); if (i >= 0) { waiters.splice(i, 1); resolve(null); } }); // dead poll must not swallow a job
    }));
    lastPoll = Date.now();
    return job ? res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(job)) : res.writeHead(204).end();
  }
  if (req.url === '/result' && req.method === 'POST' && fromExt) {
    const { id, v, e } = JSON.parse(await body(req));
    const p = pending.get(id);
    if (p) { clearTimeout(p.t); pending.delete(id); e ? p.reject(new Error(e)) : p.resolve(v); }
    return res.writeHead(200).end();
  }
  res.writeHead(404).end();
}

for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => process.exit(0));
process.on('unhandledRejection', (e) => console.error('unhandled', e?.message));
