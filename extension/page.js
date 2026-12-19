/**
 * Runs inside the Colab tab (MAIN world); injected by background.js.
 * Defines window.__cb(cmd, args), which executes one command and returns plain JSON.
 *
 * It uses Colab's internal `colab.global.notebook` object (unminified names only)
 * plus clicks on the Runtime menu, so it survives most UI updates.
 */
(() => {
  // ───────────────────────── Small helpers ─────────────────────────

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  /** Colab's notebook object, or an error while the page is still loading. */
  function notebook() {
    const nb = window.colab?.global?.notebook;
    if (!nb) throw new Error('Colab notebook is still loading');
    return nb;
  }

  /** Every element under `root`, including inside shadow DOMs. */
  function allElements(root, found = []) {
    for (const el of root.querySelectorAll('*')) {
      if (el.shadowRoot) allElements(el.shadowRoot, found);
      found.push(el);
    }
    return found;
  }

  /** Elements with no children whose text matches `regex`. */
  const findByText = (regex) => allElements(document).filter((el) => !el.childElementCount && regex.test(el.textContent.trim()));

  /** Real-looking click; plain .click() is ignored by some Colab widgets. */
  const click = (el) => ['mousedown', 'mouseup', 'click'].forEach((t) => el.dispatchEvent(new MouseEvent(t, { bubbles: true, composed: true })));

  /** Nearest ancestor (crossing shadow roots) with this tag name. */
  function closestTag(el, tag) {
    for (let n = el; n; n = n.parentNode || n.host) if (n.tagName === tag) return n;
    return null;
  }

  const tail = (s, n) => (s.length > n ? `…[${s.length - n} chars cut]\n${s.slice(-n)}` : s);
  const head = (s, n) => (s.length > n ? `${s.slice(0, n)}\n…[${s.length - n} chars cut]` : s);

  // ───────────────────────── Cells ─────────────────────────

  /** Turn a cell reference (number, "3" or a cell id) into an index. */
  function cellIndex(ref) {
    const cells = notebook().cells;
    const i = typeof ref === 'number' ? ref : /^\d+$/.test(ref) ? +ref : cells.findIndex((c) => c.cellId === ref);
    if (!cells[i]) throw new Error('no such cell: ' + ref);
    return i;
  }

  const getCell = (ref) => notebook().cells[cellIndex(ref)];
  const cellType = (c) => (c.element_.classList.contains('code') ? 'code' : 'markdown');
  const isQueued = (c) => (typeof c.isPending === 'function' ? c.isPending() : !!c.isPending);
  const isBusy = (c) => c.isRunning() || isQueued(c);
  const cellOutputText = (c) => (c.outputArea?.element_?.innerText || '').trim();
  const clickRun = (c) => click(c.runButton.shadowRoot.querySelector('button'));

  /** Keep only lines matching `pattern` (max 200 lines, 300 chars each): cheap way to dig through huge logs. */
  function grepLines(text, pattern) {
    const re = new RegExp(pattern, 'i');
    return text.split('\n').filter((l) => re.test(l)).slice(0, 200).map((l) => l.slice(0, 300)).join('\n');
  }

  /**
   * Plain-data snapshot of a cell.
   * @param opts.maxCode  max code chars   @param opts.out  false = skip output
   * @param opts.maxOut   last N output chars (default 4000)   @param opts.head  first N output chars
   * @param opts.grep     only matching output lines
   */
  function describeCell(c, i, opts = {}) {
    const info = { i, id: c.cellId, type: cellType(c), code: head(c.getText(), opts.maxCode || 6000) };
    if (info.type !== 'code') return info;

    info.n = c.getExecutionCount() || null;
    info.state = c.isRunning() ? 'running' : isQueued(c) ? 'queued' : c.lastExecutionFailed ? 'error' : 'idle';
    if (opts.out !== false) {
      let text = cellOutputText(c);
      if (opts.grep) text = grepLines(text, opts.grep);
      info.out = opts.head ? head(text, opts.head) : tail(text, opts.maxOut || 4000);
    }
    return info;
  }

  /** Wait until the cell stops running or `timeoutSec` passes. Returns true if it finished. */
  async function waitUntilDone(c, timeoutSec) {
    const deadline = Date.now() + timeoutSec * 1000;
    await sleep(400); // give Colab time to mark the cell as queued
    while (isBusy(c) && Date.now() < deadline) await sleep(500);
    return !isBusy(c);
  }

  /** Create a cell through the toolbar button, fill it, optionally run it. */
  async function addCell(kind, text, afterRef, run) {
    const nb = notebook();
    const idsBefore = new Set(nb.cells.map((c) => c.cellId));

    const anchor = afterRef == null ? nb.cells[nb.cells.length - 1] : getCell(afterRef);
    if (anchor) nb.focusCell(anchor.cellId); // new cell is inserted after the focused one
    await sleep(300);

    const label = kind === 'markdown' ? /^\+?\s*Text$/ : /^\+?\s*Code$/;
    const button = findByText(label).find((el) => !el.closest('.cell'));
    if (!button) throw new Error('toolbar add button not found');
    click(button.closest('button, md-text-button, [role=button]') || button);
    await sleep(600);

    const cell = nb.cells.find((c) => !idsBefore.has(c.cellId));
    if (!cell) throw new Error('cell not created');
    cell.setText(text || '');
    if (run && kind === 'code') clickRun(cell);
    return cell;
  }

  // ───────────────────────── Runtime menu & dialogs ─────────────────────────

  /** Click the Runtime menu item whose label matches `regex`. */
  async function clickRuntimeMenu(regex) {
    document.querySelector('#runtime-menu-button').click();
    await sleep(300);
    const items = document.querySelectorAll('#runtime-menu [role=menuitem], #runtime-menu .goog-menuitem');
    const item = [...items].find((el) => regex.test(el.innerText.trim()));
    if (!item) throw new Error('menu item not found: ' + regex);
    click(item);
    await sleep(500);
  }

  /** Colab asks "Are you sure?" on restart; click through it. Returns whether a button was found. */
  async function confirmDialog() {
    for (let tries = 0; tries < 8; tries++) {
      const button = findByText(/^(Yes|Restart|Restart session|OK)$/i)
        .map((el) => el.closest('button, md-text-button, md-filled-button, [role=button]') || el)[0];
      if (button) { click(button); return true; }
      await sleep(250);
    }
    return false;
  }

  // ───────────────────────── Resources (RAM / GPU / disk) ─────────────────────────

  const RESOURCE_KEYS = { 'System RAM': 'ram', 'GPU RAM': 'gpu_ram', Disk: 'disk' };

  /**
   * Reads the Colab resources panel. If it was closed, opens it first and closes it again.
   * Returns { ram, gpu_ram, disk, backend } or null when no runtime is connected.
   */
  async function readResources() {
    const findPanel = () => allElements(document).find((el) => el.tagName === 'COLAB-USAGE-DISPLAY');
    let panel = findPanel();
    let toggle = null;
    const weOpenedIt = !panel;

    if (weOpenedIt) {
      const label = allElements(document).find((el) => el.classList?.contains('screenreader-only') && /RAM:/.test(el.textContent));
      toggle = label && closestTag(label, 'MD-TEXT-BUTTON');
      if (!toggle) return null; // not connected: no RAM/Disk button yet
      toggle.click();
      for (let i = 0; i < 25 && !(panel = findPanel()); i++) await sleep(150);
      if (!panel) return null;
    }

    const sparklineTexts = () => [...panel.shadowRoot.querySelectorAll('colab-usage-sparkline')]
      .map((s) => (s.shadowRoot?.textContent || '').replace(/\s+/g, ' ').trim());
    const loaded = () => sparklineTexts().length && sparklineTexts().every((t) => /\d/.test(t));
    for (let i = 0; i < 20 && !loaded(); i++) await sleep(150);

    const resources = {};
    for (const text of sparklineTexts()) {
      const m = text.match(/^(System RAM|GPU RAM|Disk)\s+([\d.]+) \/ ([\d.]+) (\w+)/);
      if (m) resources[RESOURCE_KEYS[m[1]]] = `${m[2]}/${m[3]} ${m[4]}`;
    }
    resources.backend = panel.shadowRoot.querySelector('.label')?.textContent.trim();

    if (weOpenedIt) toggle.click(); // restore: the panel was closed before
    return resources;
  }

  /** e.g. "T4 (Python 3)" -> "T4". Ignores icon-font ligature text ("dns") before the name. */
  function readAccelerator() {
    const raw = allElements(document)
      .filter((el) => /^\s*\S+ \(Python 3\)\s*$/.test(el.textContent))
      .sort((a, b) => a.textContent.length - b.textContent.length)[0]?.textContent.trim();
    return raw && (raw.match(/([A-Z][A-Za-z0-9-]*) \(Python 3\)$/) || [])[1];
  }

  // ───────────────────────── Commands (one per MCP tool) ─────────────────────────

  const commands = {
    cells: ({ out = false, maxCode } = {}) => notebook().cells.map((c, i) => describeCell(c, i, { out, maxCode })),

    read: ({ cell, maxOut, maxCode, grep, head } = {}) => describeCell(getCell(cell), cellIndex(cell), { maxOut, maxCode, grep, head }),

    async status() {
      const { cells, kernel } = notebook();
      const indexesWhere = (test) => cells.map((c, i) => (test(c) ? i : -1)).filter((i) => i >= 0);
      return {
        kernel: kernel.getState(),
        running: indexesWhere((c) => c.isRunning()),
        queued: indexesWhere((c) => isQueued(c) && !c.isRunning()),
        ...(await readResources().catch(() => null)),
        accelerator: readAccelerator(),
        cellCount: cells.length,
      };
    },

    async run({ cell, wait = false, timeout = 120 }) {
      const c = getCell(cell);
      if (cellType(c) !== 'code') throw new Error('not a code cell');
      clickRun(c);
      if (wait) await waitUntilDone(c, timeout);
      return describeCell(c, cellIndex(cell));
    },

    run_all() { notebook().runAll(); return { ok: true }; },

    async stop() { await clickRuntimeMenu(/^Interrupt execution/); return { ok: true }; },

    async restart({ run_all = false } = {}) {
      await clickRuntimeMenu(run_all ? /^Restart session and run all/ : /^Restart session$/);
      return { ok: true, confirmed: await confirmDialog() };
    },

    async add({ type = 'code', text, after, run = false }) {
      const cell = await addCell(type, text, after, run);
      return describeCell(cell, notebook().cells.indexOf(cell));
    },

    edit({ cell, text }) {
      const c = getCell(cell);
      c.setText(text);
      return describeCell(c, cellIndex(cell), { out: false });
    },

    delete({ cell }) { notebook().removeCells([getCell(cell)]); return { ok: true }; },

    /** Lists a directory by running a temporary Python cell, which is removed afterwards. */
    async files({ path = '/content' }) {
      const python = [
        'import os',
        `p=${JSON.stringify(path)}`,
        'for e in sorted(os.scandir(p),key=lambda e:e.name):',
        ' s=e.stat()',
        " print(('d' if e.is_dir() else 'f'),s.st_size,e.name)",
      ].join('\n');
      const temp = await addCell('code', python, null, true);
      await waitUntilDone(temp, 60);
      const entries = cellOutputText(temp);
      notebook().removeCells([temp]); // the temp cell must not stay in the notebook
      return { path, entries };
    },
  };

  window.__cb = async (cmd, args) => {
    if (!commands[cmd]) throw new Error('unknown cmd ' + cmd);
    return commands[cmd](args || {});
  };
})();
