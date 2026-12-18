# Colab MCP Bridge: an AI co-editor for Google Colab

**Let AI coding agents work directly inside your existing Google Colab notebook, using its GPU, while you retain control of your local development workflow.**

Works with Claude Code, Codex and any MCP client. No API key, no cloud project, no dependencies.

The agent works in the notebook you already have open. It reads the cells, then edits, adds, runs and debugs them while you watch, and you can keep editing alongside it. Your editor and project files stay on your own machine, and Colab only supplies the GPU.

[![Demo: Claude Code editing and running a Colab notebook on a T4 GPU](docs/demo-poster.jpg)](docs/demo.mp4)

*Demo (39 s): Claude Code installs a Hugging Face model in a Colab notebook, runs it on the T4 GPU and adds the docs cells, while I watch. [Play the video](docs/demo.mp4).*

[![License](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](LICENSE)
![Node](https://img.shields.io/badge/node-%E2%89%A518-green.svg)
![Dependencies](https://img.shields.io/badge/dependencies-0-brightgreen.svg)
![MCP](https://img.shields.io/badge/MCP-streamable%20HTTP-purple.svg)
![Claude Code](https://img.shields.io/badge/Claude%20Code-skill%20included-orange.svg)

[Quick start](#quick-start) · [My workflow](#my-workflow-mac-for-everything-colab-only-for-the-gpu) · [Real-world use cases](#real-world-use-cases) · [More prompts](#more-things-to-ask-it) · [Comparison](#why-not-the-alternatives) · [Tools](#mcp-tools) · [Claude skill](#claude-skill-co-editor-mode) · [FAQ](#faq)

## Why I built this

My laptop has no GPU. Colab has a free one, but working with an AI assistant meant copying code into Colab, running it, copying the error back and repeating that. One bug could eat more than 2 hours, and a couple of times I gave up on the project halfway.

With this bridge I give the agent an instruction and it does the loop itself: it reads the notebook, runs the cell on the GPU, reads the traceback, fixes the code and runs it again. For me that cut the time spent by about 80%. I spend it on the research now, not on copy-paste.

I built [this research notebook](https://colab.research.google.com/drive/1ftpJ2wzJOa3d0QrqCs9rqgxJEKkfoCsK) with Claude Code co-editing through the bridge.

## How it works

```mermaid
flowchart LR
  subgraph Mac["Your computer"]
    A["Claude Code / Codex<br/>+ colab-notebook skill"]
    S["server.mjs<br/>MCP server on 127.0.0.1:8765<br/>job queue"]
    subgraph Chrome["Chrome"]
      E["Extension<br/>background.js: finds the pinned tab<br/>page.js: drives the notebook"]
      T["Colab tab<br/>(your open notebook)"]
    end
  end
  G[("Colab runtime<br/>GPU / TPU / CPU")]
  A -- "MCP tools over HTTP<br/>colab_use, colab_cells, colab_run ..." --> S
  E -- "long-poll /poll for jobs,<br/>POST /result" --> S
  E -- "edit and run cells" --> T
  T -- "executes on" --> G
```

The agent calls MCP tools on a local server. The Chrome extension polls that server for jobs, runs each one inside the Colab tab you pinned, and sends the result back. Nothing leaves your machine except what Colab itself does.

The extension drives the notebook page you are already signed in to, so there is no API, key or cloud project to set up. Nothing is exposed to the internet.

## My workflow: Mac for everything, Colab only for the GPU

I fine-tuned [PromptMate](https://huggingface.co/irtiqa-research/PromptMate), a small Qwen3-0.6B prompt-generation model, and I don't have enough GPU for training. So:

- My Mac handles the dataset, the `.py` files, evaluation, GGUF export and everything after training. I'd rather use my own editor and files than edit code in the Colab browser UI.
- Colab only does the training step, because that's the part that needs the GPU.
- The agent runs on the Mac, sends the training cell to Colab, watches the log and fixes errors. When training finishes I carry on locally.

If you like your laptop but it has no GPU, this is what the bridge is for.

## Why not the alternatives?

| Option | What gets in the way |
|---|---|
| **Gemini inside Colab** | It lives in Colab's editor, so you work in the browser. Your Mac editor, files, git and your own agent (Claude Code, Codex) stay out of the loop. The bridge lets the agent you already use drive the notebook. |
| **Claude in Chrome / browser-automation agents** | In my use they burned a lot of tokens, since they read screenshots or whole pages to find buttons. The bridge calls the notebook directly and returns only the text you ask for, such as one cell or the lines matching `grep`. |
| **Official Colab MCP** | Different job, see below. |

### Compared with the official Colab MCP

Google runs an MCP server at `colaboratory.googleapis.com/mcp`. I checked its live tool list: 10 tools (`create_runtime`, `create_session`, `delete_session`, `execute_code`, `get_subscription`, `list_sessions`, `delete_runtime`, `get_runtime`, `list_runtimes`, `list_runtime_specs`). It manages **runtimes and kernel sessions** and runs Python on them.

| | Official Colab MCP | Colab MCP Bridge |
|---|---|---|
| **Role** | Runs code on a runtime, in the background | **Co-editor** of the notebook you have open |
| Works on | Runtimes and Jupyter kernel sessions | Notebook cells: read, edit, add, delete, run, outputs |
| You see the agent's work | Only as code results, no notebook changes | Live, as cells in your notebook |
| Setup | Google Cloud project, enable the API, set up auth, refresh tokens | Load the extension and run `node server.mjs` |
| Needs a browser tab | No, runs in the background | Yes, Chrome with the notebook open |
| Creates / deletes runtimes, picks GPU type | Yes | No, uses the runtime your notebook has |
| Your data and credentials | Calls go to Google's endpoint under a cloud identity | Local only, uses the Google session already in your browser |

Use the official one for unattended or headless jobs and for creating runtimes. Use the bridge when you want an agent working with you inside a notebook and don't want any cloud setup. They do different jobs, so you can use both.

## Real-world use cases

### Fine-tuning Hugging Face models using Claude Code and Colab GPU

I don't have a GPU, so training happens on Colab and everything else stays on my Mac: the dataset, the scripts, the evaluation. The agent loads the base model, runs the training cell and keeps an eye on the loss with `colab_read` and `grep`. When it hits an out-of-memory error or a version clash, it fixes it and runs the cell again. That's how I trained [PromptMate](https://huggingface.co/irtiqa-research/PromptMate), a Qwen3-0.6B fine-tune.

### Stop copy-pasting code between your IDE and Google Colab

The old loop was copy the code into Colab, run it, copy the error back, ask for a fix, repeat. Some bugs ate two hours that way. Now I describe what I want and the agent edits the cell, runs it and reads the output itself.

### How AI agents can help clean up messy machine learning notebooks

Notebooks pile up half-finished experiments, dead cells and imports scattered everywhere. The agent reads the whole notebook before it touches anything. Then it drops the dead cells, moves imports and config to the top, adds markdown headings and arranges what works so it runs top to bottom on a fresh runtime. Each change shows up in your notebook as it happens, so you can undo the ones you don't like.

### Using Claude Code as a research assistant for Python notebooks

Ask for an ablation, a new baseline or a table from a paper. The agent adds the cells, runs them on the GPU and writes what it found into a markdown cell. You decide what stays, and the notebook ends up as a record of what was tried and what happened.

### AI-powered notebook debugging

When a run fails, the agent goes through the same steps you would:

- Identify the failing cells.
- Inspect earlier variables and outputs.
- Understand the traceback.
- Propose and apply a correction.
- Re-run the affected cell.

## More things to ask it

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
- Load your own model on the Colab GPU, serve it from a cell and test it right away. The agent runs the code, reads the output and fixes what breaks.
- Run LLM inference, Stable Diffusion, Whisper or video models on Colab's GPU from your terminal agent.
- Data cleaning and feature engineering on datasets too large for your machine.
- Kaggle-style experiments: the agent iterates and you keep the notebook.

## Quick start

Full guide with Windows steps, troubleshooting, updating and auto-start: [docs/INSTALL.md](docs/INSTALL.md).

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

[`skills/colab-notebook/SKILL.md`](skills/colab-notebook/SKILL.md) makes Claude behave like a careful research partner:

- It checks that the bridge server is running (and starts it if not) before it does anything else.
- It asks for the URL of your open Colab tab first and pins itself to it with `colab_use`, so it can't edit the wrong notebook.
- It reads every cell before changing anything, so it knows your imports, variables and earlier results.
- It runs shell commands with `!` or `%%bash` and never `subprocess`, so the output shows up in the notebook.
- For long runs it starts the training cell and polls the log with `grep` instead of waiting for a timeout.
- It asks before restarting, deleting or running everything, and writes results into markdown cells so the notebook stays a readable log.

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

- Plots and images in outputs don't reach the agent, only text. Have your cells print the key numbers too.
- `colab_run` waits at most 240 s, because Chrome stops extension workers after about 5 minutes. For longer jobs the agent polls with `colab_read`, and the skill does this for you.
- `input()` and interactive widgets block a cell, and the agent can't answer them.
- The pin from `colab_use` is shared by the whole server, and the extension runs one job at a time. One agent can switch between tabs in turn. Two agent sessions on two notebooks at once would overwrite each other's pin, so avoid that for now (see the [roadmap](#roadmap)).
- It drives the Colab web page, not a Google API. If a Colab update breaks something, the fix is usually in `extension/page.js` alone.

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
Claude asks you for the URL of the Colab tab you want to work in, then pins it with `colab_use`. After that it only touches that notebook. If you use the tools without the skill and never pin one, they fall back to the most recently used Colab tab, so always give the agent the link. Two agent sessions on two notebooks at once is not supported yet, see the [roadmap](#roadmap).

**Can I run or host my own model on the Colab GPU with this?**
Yes. The agent adds and runs cells, so it can load your Hugging Face model, train it, run inference or start a server inside the notebook, then read the output and fix errors. The bridge itself only passes cells and results. It doesn't expose your model to the internet.

**Can I change the port?**
Set `PORT` for the server and update `BASE` and `host_permissions` in the extension.

## Roadmap

- [ ] Parallel sessions on different notebooks: an optional `notebook` URL argument on every tool, used for that one call instead of the global `colab_use` pin, so two agents can each work on their own tab at the same time. The skill would always pass it.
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
| `docs/` | Install guide and the demo video |
| `test/` | Server tests |

## License

[Apache-2.0](LICENSE)

<sub>Keywords: Google Colab MCP server, Claude Code Colab GPU, Codex Colab, run Colab from an AI agent, Model Context Protocol Colab, free GPU for AI coding agents, AI research co-pilot for Jupyter notebooks.</sub>
