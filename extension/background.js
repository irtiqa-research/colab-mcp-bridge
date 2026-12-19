/**
 * Extension service worker.
 * Long-polls the local MCP server for jobs and runs each one inside the Colab tab
 * (page.js, MAIN world). Toolbar badge: ON = server reachable, OFF = server not running.
 */
const SERVER = 'http://127.0.0.1:8765';
const EXTENSION_HEADER = { headers: { 'x-colab-bridge': '1' } }; // proves the call comes from us, not a web page
const RETRY_MS = 2000;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function setBadge(connected) {
  chrome.action.setBadgeText({ text: connected ? 'ON' : 'OFF' });
  chrome.action.setBadgeBackgroundColor({ color: connected ? '#188038' : '#d93025' });
}

// ───────────────────────── Finding the Colab tab ─────────────────────────

const listColabTabs = () => chrome.tabs.query({ url: 'https://colab.research.google.com/*' });

/**
 * @param {string} pinnedPath notebook path set via colab_use; '' = pick automatically
 * @returns the pinned tab, or the most recently used notebook tab
 */
async function findColabTab(pinnedPath) {
  const tabs = await listColabTabs();
  if (pinnedPath) return tabs.find((t) => new URL(t.url).pathname === pinnedPath); // never fall back to another notebook

  const notebookTabs = tabs.filter((t) => /\/(drive|github|notebooks|gist)\//.test(t.url));
  const candidates = notebookTabs.length ? notebookTabs : tabs;
  return candidates.sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0))[0];
}

// ───────────────────────── Running a job ─────────────────────────

/** Run one job. Returns { v: value } on success or { e: message } on failure. */
async function runJob({ cmd, args, tab: pinnedPath }) {
  if (cmd === 'tabs') {
    const tabs = await listColabTabs();
    return { v: tabs.map((t) => ({ url: t.url, title: t.title, active: t.active })) };
  }

  const tab = await findColabTab(pinnedPath);
  if (!tab) {
    return { e: pinnedPath
      ? `Notebook ${pinnedPath} is not open in Chrome. Open it, or call colab_use with the right URL.`
      : 'No Colab notebook tab is open in Chrome.' };
  }

  const target = { tabId: tab.id };
  try {
    await chrome.scripting.executeScript({ target, world: 'MAIN', files: ['page.js'] }); // defines window.__cb
    const [injection] = await chrome.scripting.executeScript({
      target, world: 'MAIN', args: [cmd, args || {}],
      func: (c, a) => window.__cb(c, a).then((v) => ({ v }), (e) => ({ e: String((e && e.message) || e) })),
    });
    const result = injection?.result;
    if (cmd === 'status' && result?.v) Object.assign(result.v, { url: tab.url, title: tab.title });
    return result || { e: 'no result from page' };
  } catch (err) {
    return { e: String(err.message || err) };
  }
}

// ───────────────────────── Poll loop ─────────────────────────

let looping = false;

/** Poll forever: fetch a job, run it, post the result. Safe to call repeatedly. */
async function pollLoop() {
  if (looping) return;
  looping = true;
  for (;;) {
    try {
      const response = await fetch(`${SERVER}/poll`, EXTENSION_HEADER);
      setBadge(true);
      if (response.status === 204) continue; // no job yet, poll again
      if (response.status !== 200) { await sleep(RETRY_MS); continue; }

      const job = await response.json();
      const result = await runJob(job);
      await fetch(`${SERVER}/result`, { method: 'POST', ...EXTENSION_HEADER, body: JSON.stringify({ id: job.id, ...result }) });
    } catch {
      setBadge(false); // server not running
      await sleep(RETRY_MS);
    }
  }
}

chrome.alarms.create('keepalive', { periodInMinutes: 0.5 }); // revives the worker if Chrome killed it
chrome.alarms.onAlarm.addListener(pollLoop);
chrome.runtime.onStartup.addListener(pollLoop);
chrome.runtime.onInstalled.addListener(pollLoop);
pollLoop();
