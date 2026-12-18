import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import http from 'node:http';

const PORT = 18765, U = `http://127.0.0.1:${PORT}`, H = { 'x-colab-bridge': '1' };
const srv = spawn('node', ['server.mjs'], { env: { ...process.env, PORT: String(PORT) }, stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 700));
const rpc = (method, params, id = 1) => fetch(U + '/mcp', { method: 'POST', body: JSON.stringify({ jsonrpc: '2.0', id, method, params }) }).then((r) => r.json());

test('lists tools', async () => {
  const r = await rpc('tools/list');
  assert.ok(['colab_status', 'colab_run', 'colab_stop', 'colab_restart', 'colab_add', 'colab_files'].every((n) => r.result.tools.some((t) => t.name === n)));
});
test('errors clearly when extension is absent', async () => {
  const r = await rpc('tools/call', { name: 'colab_status', arguments: {} });
  assert.equal(r.result.isError, true);
});
test('round-trips a job through the extension poll', async () => {
  const ext = (async () => {
    const job = await (await fetch(U + '/poll', { headers: H })).json();
    await fetch(U + '/result', { method: 'POST', headers: H, body: JSON.stringify({ id: job.id, v: { i: 2, id: 'x', type: 'code', state: 'idle', n: 3, code: 'print(1)', out: '1' } }) });
    return job;
  })();
  await new Promise((r) => setTimeout(r, 200));
  const r = await rpc('tools/call', { name: 'colab_read', arguments: { cell: '2' } });
  assert.equal((await ext).cmd, 'read');
  assert.match(r.result.content[0].text, /print\(1\)\n--- output\n1/);
});
test('rejects foreign Host, browser Origin, bad extension header', async () => {
  const status = await new Promise((res) => http.request({ host: '127.0.0.1', port: PORT, path: '/mcp', method: 'POST', headers: { host: 'evil.com' } }, (r) => res(r.statusCode)).end('{}'));
  assert.equal(status, 403); // DNS-rebinding guard
  assert.equal((await fetch(U + '/mcp', { method: 'POST', headers: { origin: 'https://x.com' }, body: '{}' })).status, 404);
  assert.equal((await fetch(U + '/poll')).status, 404);
});
test('bad JSON does not crash server', async () => {
  await fetch(U + '/result', { method: 'POST', headers: H, body: 'nope' });
  assert.equal((await fetch(U + '/health')).status, 200);
});
test('colab_use pins jobs to the notebook path, without authuser/scrollTo', async () => {
  const ext = (async () => {
    const job = await (await fetch(U + '/poll', { headers: H })).json();
    await fetch(U + '/result', { method: 'POST', headers: H, body: JSON.stringify({ id: job.id, v: { kernel: 'idle' } }) });
    return job;
  })();
  await new Promise((r) => setTimeout(r, 200));
  const r = await rpc('tools/call', { name: 'colab_use', arguments: { url: 'https://colab.research.google.com/drive/abc123?authuser=4#scrollTo=X' } });
  const job = await ext;
  assert.equal(job.cmd, 'status');
  assert.equal(job.tab, '/drive/abc123');
  assert.match(r.result.content[0].text, /idle/);
});
test('a second server on the same port exits cleanly instead of crashing', async () => {
  const dup = spawn('node', ['server.mjs'], { env: { ...process.env, PORT: String(PORT) }, stdio: 'ignore' });
  assert.equal(await new Promise((r) => dup.on('exit', r)), 0);
});
test.after(() => srv.kill());
