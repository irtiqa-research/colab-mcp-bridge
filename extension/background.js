// Long-polls the local MCP server for jobs and runs them inside the Colab tab (MAIN world, see page.js).
// Toolbar badge: ON = server reachable, OFF = server not running.
const BASE = 'http://127.0.0.1:8765';
const H = { headers: { 'x-colab-bridge': '1' } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let looping = false;

const badge = (on) => {
  chrome.action.setBadgeText({ text: on ? 'ON' : 'OFF' });
  chrome.action.setBadgeBackgroundColor({ color: on ? '#188038' : '#d93025' });
};

const colabTabs = () => chrome.tabs.query({ url: 'https://colab.research.google.com/*' });

async function colabTab(want) {
  const tabs = await colabTabs();
  if (want) return tabs.find((t) => new URL(t.url).pathname === want); // pinned: never fall back to another notebook
  const nbs = tabs.filter((t) => /\/(drive|github|notebooks|gist)\//.test(t.url));
  return (nbs.length ? nbs : tabs).sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0))[0];
}

async function exec({ cmd, args, tab: want }) {
  if (cmd === 'tabs') return { v: (await colabTabs()).map((t) => ({ url: t.url, title: t.title, active: t.active })) };
  const tab = await colabTab(want);
  if (!tab) return { e: want ? `Notebook ${want} is not open in Chrome. Open it, or call colab_use with the right URL.` : 'No Colab notebook tab is open in Chrome.' };
  const target = { tabId: tab.id };
  try {
    await chrome.scripting.executeScript({ target, world: 'MAIN', files: ['page.js'] });
    const [r] = await chrome.scripting.executeScript({
      target, world: 'MAIN', args: [cmd, args || {}],
      func: (c, a) => window.__cb(c, a).then((v) => ({ v }), (e) => ({ e: String((e && e.message) || e) })),
    });
    if (cmd === 'status' && r?.result?.v) Object.assign(r.result.v, { url: tab.url, title: tab.title });
    return r?.result || { e: 'no result from page' };
  } catch (err) {
    return { e: String(err.message || err) };
  }
}

async function loop() {
  if (looping) return;
  looping = true;
  for (;;) {
    try {
      const r = await fetch(BASE + '/poll', H);
      badge(true);
      if (r.status === 204) continue; // nothing yet, poll again
      if (r.status !== 200) { await sleep(2000); continue; }
      const job = await r.json();
      const res = await exec(job);
      await fetch(BASE + '/result', { method: 'POST', ...H, body: JSON.stringify({ id: job.id, ...res }) });
    } catch {
      badge(false);
      await sleep(2000); // server not running
    }
  }
}

chrome.alarms.create('keepalive', { periodInMinutes: 0.5 }); // revives the worker if Chrome killed it
chrome.alarms.onAlarm.addListener(loop);
chrome.runtime.onStartup.addListener(loop);
chrome.runtime.onInstalled.addListener(loop);
loop();
