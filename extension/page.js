// Injected into the Colab tab's MAIN world by background.js. Defines window.__cb(cmd, args).
// Uses colab.global.notebook (internal, unminified names only) + Runtime-menu clicks, so it survives most UI updates.
(() => {
  const nb = () => { const n = window.colab?.global?.notebook; if (!n) throw new Error('Colab notebook is still loading'); return n; };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const deep = (root, acc = []) => {
    for (const e of root.querySelectorAll('*')) { if (e.shadowRoot) deep(e.shadowRoot, acc); acc.push(e); }
    return acc;
  };
  const leafText = (re) => deep(document).filter((e) => !e.childElementCount && re.test(e.textContent.trim()));
  const click = (el) => ['mousedown', 'mouseup', 'click'].forEach((t) => el.dispatchEvent(new MouseEvent(t, { bubbles: true, composed: true })));

  const up = (el, tag) => { for (let n = el; n; n = n.parentNode || n.host) if (n.tagName === tag) return n; return null; };
  const idx = (k) => { const c = nb().cells; const i = typeof k === 'number' ? k : /^\d+$/.test(k) ? +k : c.findIndex((x) => x.cellId === k); if (!c[i]) throw new Error('no such cell: ' + k); return i; };
  const runBtn = (c) => click(c.runButton.shadowRoot.querySelector('button'));
  const pend = (c) => (typeof c.isPending === 'function' ? c.isPending() : !!c.isPending);
  const isRun = (c) => c.isRunning() || pend(c);
  const type = (c) => (c.element_.classList.contains('code') ? 'code' : 'markdown');
  const tail = (s, n) => (s.length > n ? `…[${s.length - n} chars cut]\n` + s.slice(-n) : s);
  const head = (s, n) => (s.length > n ? s.slice(0, n) + `\n…[${s.length - n} chars cut]` : s);

  const view = (c, i, o = {}) => {
    const r = { i, id: c.cellId, type: type(c), code: head(c.getText(), o.maxCode || 6000) };
    if (type(c) === 'code') {
      r.n = c.getExecutionCount() || null;
      r.state = c.isRunning() ? 'running' : pend(c) ? 'queued' : c.lastExecutionFailed ? 'error' : 'idle';
      if (o.out !== false) {
        let t = (c.outputArea?.element_?.innerText || '').trim();
        if (o.grep) { // only matching lines (max 200, 300 chars each): cheap way to dig through huge logs
          const re = new RegExp(o.grep, 'i');
          t = t.split('\n').filter((l) => re.test(l)).slice(0, 200).map((l) => l.slice(0, 300)).join('\n');
        }
        r.out = o.head ? head(t, o.head) : tail(t, o.maxOut || 4000);
      }
    }
    return r;
  };

  async function menu(re) {
    document.querySelector('#runtime-menu-button').click();
    await sleep(300);
    const it = [...document.querySelectorAll('#runtime-menu [role=menuitem], #runtime-menu .goog-menuitem')].find((e) => re.test(e.innerText.trim()));
    if (!it) throw new Error('menu item not found: ' + re);
    click(it);
    await sleep(500);
  }

  async function confirmDialog() { // Colab asks "Are you sure?" on restart
    for (let t = 0; t < 8; t++) {
      const b = leafText(/^(Yes|Restart|Restart session|OK)$/i).map((e) => e.closest('button, md-text-button, md-filled-button, [role=button]') || e)[0];
      if (b) { click(b); return true; }
      await sleep(250);
    }
    return false;
  }

  // Opens Runtime resources panel via the RAM/Disk button of the connect button (toggle), reads it, restores it.
  async function resources() {
    const find = () => deep(document).find((e) => e.tagName === 'COLAB-USAGE-DISPLAY');
    let ud = find(), btn = null;
    const opened = !ud;
    if (opened) {
      btn = up(deep(document).find((e) => e.classList?.contains('screenreader-only') && /RAM:/.test(e.textContent)), 'MD-TEXT-BUTTON');
      if (!btn) return null; // not connected: no RAM/Disk button yet
      btn.click();
      for (let i = 0; i < 25 && !(ud = find()); i++) await sleep(150);
      if (!ud) return null;
    }
    const sparks = () => [...ud.shadowRoot.querySelectorAll('colab-usage-sparkline')].map((s) => (s.shadowRoot?.textContent || '').replace(/\s+/g, ' ').trim());
    for (let i = 0; i < 20 && !(sparks().length && sparks().every((t) => /\d/.test(t))); i++) await sleep(150);
    const r = {};
    for (const t of sparks()) {
      const m = t.match(/^(System RAM|GPU RAM|Disk)\s+([\d.]+) \/ ([\d.]+) (\w+)/);
      if (m) r[{ 'System RAM': 'ram', 'GPU RAM': 'gpu_ram', Disk: 'disk' }[m[1]]] = `${m[2]}/${m[3]} ${m[4]}`;
    }
    r.backend = ud.shadowRoot.querySelector('.label')?.textContent.trim();
    if (opened) btn.click(); // restore: panel was closed before
    return r;
  }

  async function waitDone(c, timeout) {
    const end = Date.now() + timeout * 1000;
    await sleep(400);
    while (isRun(c) && Date.now() < end) await sleep(500);
    return !isRun(c);
  }

  async function add(kind, text, after, run) {
    const n = nb(), before = new Set(n.cells.map((c) => c.cellId));
    const at = after == null ? n.cells.length - 1 : idx(after);
    if (n.cells[at]) n.focusCell(n.cells[at].cellId); await sleep(300);
    const label = kind === 'markdown' ? /^\+?\s*Text$/ : /^\+?\s*Code$/;
    const btn = leafText(label).find((e) => !e.closest('.cell'));
    if (!btn) throw new Error('toolbar add button not found');
    click(btn.closest('button, md-text-button, [role=button]') || btn);
    await sleep(600);
    const c = n.cells.find((x) => !before.has(x.cellId));
    if (!c) throw new Error('cell not created');
    c.setText(text || '');
    if (run && kind === 'code') runBtn(c);
    return c;
  }

  const cmds = {
    cells: ({ out = false, maxCode } = {}) => nb().cells.map((c, i) => view(c, i, { out, maxCode })),
    read: ({ cell, maxOut, maxCode, grep, head } = {}) => view(nb().cells[idx(cell)], idx(cell), { maxOut, maxCode, grep, head }),
    async status() {
      const n = nb(), cells = n.cells;
      const raw = deep(document).filter((e) => /^\s*\S+ \(Python 3\)\s*$/.test(e.textContent)).sort((x, y) => x.textContent.length - y.textContent.length)[0]?.textContent.trim();
      const acc = raw && (raw.match(/([A-Z][A-Za-z0-9-]*) \(Python 3\)$/) || [])[1]; // strips the icon-font ligature text ("dns") before the name
      return {
        kernel: n.kernel.getState(),
        running: cells.map((c, i) => (c.isRunning() ? i : -1)).filter((i) => i >= 0),
        queued: cells.map((c, i) => (pend(c) && !c.isRunning() ? i : -1)).filter((i) => i >= 0),
        ...(await resources().catch(() => null)), accelerator: acc, cellCount: cells.length,
      };
    },
    async run({ cell, wait = false, timeout = 120 }) {
      const c = nb().cells[idx(cell)];
      if (type(c) !== 'code') throw new Error('not a code cell');
      runBtn(c);
      if (wait) await waitDone(c, timeout);
      return view(c, idx(cell));
    },
    run_all() { nb().runAll(); return { ok: true }; },
    async stop() { await menu(/^Interrupt execution/); return { ok: true }; },
    async restart({ run_all = false } = {}) { await menu(run_all ? /^Restart session and run all/ : /^Restart session$/); return { ok: true, confirmed: await confirmDialog() }; },
    async add({ type: kind = 'code', text, after, run = false }) {
      const c = await add(kind, text, after, run);
      return view(c, nb().cells.indexOf(c));
    },
    edit({ cell, text }) { const c = nb().cells[idx(cell)]; c.setText(text); return view(c, idx(cell), { out: false }); },
    delete({ cell }) { const c = nb().cells[idx(cell)]; nb().removeCells([c]); return { ok: true }; },
    async files({ path = '/content' }) {
      const py = `import os\np=${JSON.stringify(path)}\nfor e in sorted(os.scandir(p),key=lambda e:e.name):\n s=e.stat()\n print(('d' if e.is_dir() else 'f'),s.st_size,e.name)`;
      const c = await add('code', py, null, true);
      await waitDone(c, 60);
      const out = (c.outputArea?.element_?.innerText || '').trim();
      nb().removeCells([c]); // temp cell must not stay in the notebook
      return { path, entries: out };
    },
  };

  window.__cb = async (cmd, args) => { if (!cmds[cmd]) throw new Error('unknown cmd ' + cmd); return await cmds[cmd](args || {}); };
})();
