# Colab MCP Bridge

**Give Claude Code, Codex and other MCP-capable AI agents your Google Colab GPU, with no tunnel, no API key and no dependencies.**

Your agent reads, writes, runs and debugs cells in the Colab notebook you already have open in Chrome, while you watch.

[![License](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](LICENSE)
![Node](https://img.shields.io/badge/node-%E2%89%A518-green.svg)
![Dependencies](https://img.shields.io/badge/dependencies-0-brightgreen.svg)
![MCP](https://img.shields.io/badge/MCP-streamable%20HTTP-purple.svg)
![Claude Code](https://img.shields.io/badge/Claude%20Code-skill%20included-orange.svg)

[Quick start](#quick-start) · [My workflow](#my-workflow-mac-for-everything-colab-only-for-the-gpu) · [Use cases](#what-you-can-do-with-it) · [Comparison](#why-not-the-alternatives) · [Tools](#mcp-tools) · [Claude skill](#claude-skill-co-editor-mode) · [FAQ](#faq)

</div>

## Why I built this

My laptop has no GPU. Colab has a free one, but working with an AI assistant meant copying code into Colab, running it, copying the error back and repeating that. A single bug could take **more than 2 hours** of back-and-forth, and more than once I gave up on a project halfway.

With this bridge I give the agent an instruction and it does the loop itself: it reads the notebook, runs the cell on the GPU, reads the traceback, fixes the code and runs it again. In my own work that cut the time spent by **about 80%**. I now spend my time on the research, not on copy-paste.

**Built with it:** [this research notebook](https://colab.research.google.com/drive/1ftpJ2wzJOa3d0QrqCs9rqgxJEKkfoCsK), written with Claude Code acting as a co-editor through the bridge.

## How it works

```
Claude Code / Codex  ──MCP (HTTP, 127.0.0.1)──▶  server.mjs  ◀──long-poll──  Chrome extension  ──▶  your Colab tab (GPU)
```

The extension drives the notebook page you are already signed in to, so there is no API, key or cloud project to set up. Nothing is exposed to the internet.

| | Colab MCP Bridge | Tunnel-based tools (Flask + ngrok/cloudflared) |
|---|---|---|
| Setup | Load extension, run one command | Run a notebook cell, copy a token/URL each session |
| Public endpoint | None, localhost only | Public tunnel URL |
| Dependencies | 0 | Python + HTTP/crypto libraries |
| Works on *your* open notebook, cells and variables | Yes | Separate runtime/shell |
| Read, edit, add and run notebook cells | Yes | Usually shell/file only |
| You see every change live | Yes, in your browser | No |

## My workflow: Mac for everything, Colab only for the GPU

I fine-tuned [PromptMate](https://huggingface.co/irtiqa-research/PromptMate), a small Qwen3-0.6B prompt-generation model, and I don't have enough GPU for training. So:

- **On my Mac:** dataset building and cleaning, editing the `.py` files, evaluation, GGUF export and everything after training. My own editor, my own files, my own tools. Editing code in the Colab browser UI is slow and I don't want to live in it.
- **On Colab:** only the GPU-heavy training step.
- **The bridge:** my agent, running on the Mac, sends the training cell to the Colab GPU, watches the log, reads errors and fixes them, then I carry on locally.

If you have a laptop you like and no GPU, this is the setup the bridge is made for.

## Why not the alternatives?

| Option | What gets in the way |
|---|---|
| **Gemini inside Colab** | It lives in Colab's editor, so you work in the browser. Your Mac editor, files, git and your own agent (Claude Code, Codex) stay out of the loop. The bridge lets the agent you already use drive the notebook. |
| **Claude in Chrome / browser-automation agents** | They read screenshots or whole pages to find buttons, which burns a lot of tokens on every step. The bridge calls the notebook directly and returns only the text you ask for (a cell, or the lines matching `grep`). |
| **Tunnel-based Colab tools** (Flask + ngrok/cloudflared, API keys) | Long setup and extra dependencies, and you create keys or a public URL and hand access to a service. The bridge has no dependencies, no API key and nothing public. |
| **Official Colab MCP** | Different job, see below. |

### Compared with the official Colab MCP

Google runs an MCP server at `colaboratory.googleapis.com/mcp`. I checked its live tool list: 10 tools (`create_runtime`, `create_session`, `delete_session`, `execute_code`, `get_subscription`, `list_sessions`, `delete_runtime`, `get_runtime`, `list_runtimes`, `list_runtime_specs`). It manages **runtimes and kernel sessions** and runs Python on them.

| | Official Colab MCP | Colab MCP Bridge |
|---|---|---|
| **Role** | Runs code on a runtime, in the background | **Co-editor** of the notebook you have open |
| Works on | Runtimes and Jupyter kernel sessions | Notebook cells: read, edit, add, delete, run, outputs |
| You see the agent's work | Only as code results, no notebook changes | Live, as cells in your notebook |
| Setup | Google Cloud project, enable the API, set up auth, refresh tokens | Load the extension, run `node server.mjs`. About two minutes. |
| Needs a browser tab | No, runs in the background | Yes, Chrome with the notebook open |
| Creates / deletes runtimes, picks GPU type | Yes | No, uses the runtime your notebook has |
| Your data and credentials | Calls go to Google's endpoint under a cloud identity | Local only, uses the Google session already in your browser |

**Use the official one** for unattended or headless jobs and for creating runtimes. **Use the bridge** when you want an agent to work *with you* inside a notebook and you don't want any cloud setup. They solve different problems and you can use both.

## What you can do with it

**Research and ML**
- *"Fine-tune this model on the T4, watch the loss, and stop if it diverges."*
- *"Reproduce the results table from this paper in a new section, then compare them with our numbers."*
- *"Profile this training loop on the GPU and fix the bottleneck."*
- *"Run the ablation with three learning rates and summarize the results in a markdown cell."*

**Debugging**
- *"Cell 7 throws CUDA out of memory. Find out why and fix it."*
- *"Install the dependencies so the notebook runs from a clean runtime."*
- *"Read the 50,000-line log and show me only the warnings."* (`colab_read` with `grep`)

**Co-editing and teaching**
- *"Read my notebook and add explanation cells before each step."*
- *"Turn this messy exploration notebook into a clean, re-runnable pipeline."*
- *"Review my notebook like a supervisor: what is wrong with my evaluation?"*

**Data and GPU work from a laptop**
- Run LLM inference, Stable Diffusion, Whisper or video models on Colab's GPU from your terminal agent.
- Data cleaning and feature engineering on datasets too large for your machine.
- Kaggle-style experiments: the agent iterates and you keep the notebook.

## Quick start

1. **Start the server** (Node 18+, nothing to install):
   ```bash
   git clone https://github.com/irtiqa-research/colab-mcp-bridge.git
   cd colab-mcp-bridge
   node server.mjs
   ```
2. **Load the extension:** open `chrome://extensions`, turn on Developer mode, click **Load unpacked** and select the `extension/` folder. The toolbar badge shows **ON** when it reaches the server.
3. **Open your Colab notebook** in Chrome and connect to a GPU runtime.
4. **Connect your agent:**
   ```bash
   # Claude Code
   claude mcp add --transport http colab http://127.0.0.1:8765/mcp
   ```
   ```toml
   # Codex: ~/.codex/config.toml
   [mcp_servers.colab]
   url = "http://127.0.0.1:8765/mcp"
   ```
5. **(Recommended) Install the Claude skill:**
   ```bash
   cp -r skills/colab-notebook ~/.claude/skills/
   ```
6. Ask your agent: *"Use my Colab notebook: check the GPU, then run the training cell and tell me the loss."*

## Claude skill: co-editor mode

[`skills/colab-notebook/SKILL.md`](skills/colab-notebook/SKILL.md) teaches Claude to behave like a careful research partner:

- **Asks which notebook first.** Claude asks for the URL of your open Colab tab and pins itself to it with `colab_use`, so it never edits the wrong notebook.
- **Reads every cell before changing anything.** It knows your imports, variables and earlier results first.
- **Uses `!` and `%%bash` for shell commands**, never `subprocess`, so the output shows up in the notebook.
- **Handles long runs.** It starts a training cell and polls the log with `grep` instead of timing out.
- **Asks before destructive actions** (restart, delete, run all), and writes results into markdown cells so the notebook stays a readable research log.

## MCP tools

| Tool | What it does |
|---|---|
| `colab_tabs` | List the Colab tabs open in Chrome and which one is targeted |
| `colab_use` | Pin the bridge to the notebook at a given URL |
| `colab_status` | Notebook URL/title, kernel state, running/queued cells, System RAM, GPU RAM, disk, accelerator |
| `colab_cells` | List all cells (index, id, type, state, code), optionally with outputs |
| `colab_read` | Read one cell's code and output; `maxOut`, `head` and `grep` handle huge logs |
| `colab_run` | Run a cell and wait (up to 240 s) for its output |
| `colab_run_all` | Run every cell |
| `colab_stop` | Interrupt running cells |
| `colab_restart` | Restart the session (optionally run all) |
| `colab_add` | Add a code or markdown cell, optionally run it |
| `colab_edit` / `colab_delete` | Edit or delete a cell |
| `colab_files` | List files in a runtime directory (default `/content`) |

## Security

- Binds to `127.0.0.1` only and checks the `Host` header (blocks DNS rebinding).
- Rejects browser-origin requests on `/mcp`. The extension channel needs a custom header that web pages cannot send.
- No telemetry, no remote server, no stored credentials.
- The agent can run any code in your Colab runtime, so only connect agents you trust.

## Known limitations

- **Text only:** plots and images in outputs are not returned to the agent. Print the key numbers too.
- **240 s per `colab_run`:** Chrome stops extension workers after about 5 minutes. For longer jobs, poll with `colab_read`. The skill does this for you.
- **`input()` and interactive widgets** block a cell; the agent cannot answer them.
- **One notebook at a time:** the pin from `colab_use` is shared by the whole server, and the extension runs one job at a time. One agent can switch between tabs one after another. Two agent sessions working on two notebooks at the same time would overwrite each other's pin, so don't do that yet (see the [roadmap](#roadmap)).
- **Unofficial:** it drives the Colab web page, not a Google API. If a Colab update breaks something, the fix is usually in `extension/page.js` only.

## FAQ

**Is there an official Colab API for AI agents?**
Yes, an official Colab MCP server exists for managing runtimes and running code in the background (see the comparison above). This bridge is different: it drives the notebook you have open, as a co-editor, with no cloud setup.

**Colab already has Gemini. Why use this?**
Gemini works inside Colab's browser editor. The bridge lets the agent you already use on your own machine (Claude Code, Codex) work on the notebook, so you keep your local editor, files and workflow, and use Colab only for the GPU.

**Does it work with Cursor, Windsurf, VS Code, Gemini CLI or Claude Desktop?**
Any client that supports MCP over streamable HTTP should work. Claude Code and Codex are tested.

**Does it work with free Colab, Pro and Pro+?**
Yes. It uses whatever runtime your notebook is connected to: CPU, T4, L4, A100 or TPU.

**I have several Colab tabs open. Which one does it use?**
The one you pin with `colab_use`. Without a pin it uses the most recently used Colab tab. Two agent sessions on two notebooks at once is not supported yet, see the [roadmap](#roadmap).

**Why a Chrome extension instead of a tunnel?**
The extension reuses your signed-in session and the notebook you have open. There is no public URL, no token exchange and no separate runtime to manage.

**Can I change the port?**
Set `PORT` for the server and update `BASE` and `host_permissions` in the extension.

## Roadmap

- [ ] **Parallel sessions on different notebooks.** An optional `notebook` URL argument on every tool, used for that one call instead of the global `colab_use` pin, so two agents can each work on their own tab at the same time. The skill would always pass it.
- [ ] Return plots and images from cell outputs to the agent.
- [ ] Wait for completion in `colab_run_all`.
- [ ] Chrome Web Store listing, so installing doesn't need "Load unpacked".

Ideas and pull requests are welcome, see [CONTRIBUTING.md](CONTRIBUTING.md).

## Development

```bash
npm test        # node --test, no dependencies
npm run pack    # zip the extension for the Chrome Web Store
```

| Path | Purpose |
|---|---|
| `server.mjs` | MCP server (JSON-RPC over HTTP) and the extension's long-poll channel |
| `extension/` | Manifest V3 extension: `background.js` (poll loop, tab targeting), `page.js` (Colab notebook driver) |
| `skills/colab-notebook/` | Claude skill for co-editor mode |
| `test/` | Server tests |

Contributions are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[Apache-2.0](LICENSE)

<sub>Keywords: Google Colab MCP server, Claude Code Colab GPU, Codex Colab, run Colab from an AI agent, Model Context Protocol Colab, free GPU for AI coding agents, AI research co-pilot for Jupyter notebooks.</sub>
