# Installation

Three parts need to be running: the local server, the Chrome extension, and your agent's connection to the server. Setup takes a few minutes.

## Requirements

- Node.js 18 or newer. Check with `node -v`.
- Google Chrome (or a Chromium browser such as Edge or Brave) 116 or newer.
- A Google Colab notebook, free or paid.
- An MCP client: Claude Code or Codex. Any client that supports MCP over streamable HTTP should work.

There is nothing to `npm install`. The server has no dependencies.

## 1. Get the code and start the server

```bash
git clone https://github.com/irtiqa-research/colab-mcp-bridge.git
cd colab-mcp-bridge
node server.mjs
```

You should see `colab-bridge MCP on http://127.0.0.1:8765/mcp`. Leave this terminal open, or see [Keeping the server running](#keeping-the-server-running).

Starting it twice is harmless. A second copy prints `already running` and exits.

## 2. Load the Chrome extension

1. Open `chrome://extensions`.
2. Turn on **Developer mode** (top right).
3. Click **Load unpacked** and select the `extension/` folder inside the repo.
4. Pin the extension to the toolbar. The badge shows **ON** (green) when it can reach the server and **OFF** (red) when it can't.

## 3. Open your notebook

Open your Colab notebook in Chrome and connect to a runtime (Runtime, then Change runtime type, to pick a GPU). Stay signed in to the Google account that owns the notebook.

## 4. Connect your agent

Claude Code:

```bash
claude mcp add --transport http colab http://127.0.0.1:8765/mcp
claude mcp list        # colab should show as connected
```

Codex, in `~/.codex/config.toml`:

```toml
[mcp_servers.colab]
url = "http://127.0.0.1:8765/mcp"
```

Other clients: add an HTTP MCP server with the URL `http://127.0.0.1:8765/mcp`.

## 5. Install the Claude skill (recommended)

The skill makes Claude check the server, ask which notebook to use, read every cell before editing, and use `!` or `%%bash` instead of `subprocess`.

macOS and Linux:

```bash
mkdir -p ~/.claude/skills
cp -r skills/colab-notebook ~/.claude/skills/
```

Windows (PowerShell):

```powershell
New-Item -ItemType Directory -Force "$HOME\.claude\skills" | Out-Null
Copy-Item -Recurse skills\colab-notebook "$HOME\.claude\skills\"
```

To use it in one project only, copy it to `.claude/skills/` inside that project instead.

## 6. Check that it works

```bash
curl http://127.0.0.1:8765/health
```

| Answer | Meaning |
|---|---|
| `{"extension":true}` | Server and extension are connected. You're ready. |
| `{"extension":false}` | Server is up, but Chrome isn't connected. Open a Colab tab and check the badge. |
| no answer | The server isn't running. Start it (step 1). |

Then ask your agent: *"Use my Colab notebook and run `colab_status`."* It should report the kernel state, RAM and GPU. Claude will ask for the URL of your Colab tab first. Paste it, and it will use only that notebook.

## Keeping the server running

The server must be running whenever you use the bridge. Options:

- Let Claude start it. The skill checks `/health` and runs `node server.mjs` when there is no answer. It asks for the repo folder if it doesn't know it.
- Start it yourself: `node server.mjs` in a spare terminal tab.
- Start it with each Claude Code session. Add this to `~/.claude/settings.json`, using your own repo path:

```json
{
  "hooks": {
    "SessionStart": [
      {
        "hooks": [
          {
            "type": "command",
            "command": "curl -s -m 1 http://127.0.0.1:8765/health >/dev/null || (cd /path/to/colab-mcp-bridge && nohup node server.mjs >/dev/null 2>&1 &)"
          }
        ]
      }
    ]
  }
}
```

If Claude Code started before the server did, run `/mcp` inside Claude Code to reconnect.

## Using a different port

1. Start the server with `PORT=9000 node server.mjs`.
2. In `extension/background.js`, change `BASE` to `http://127.0.0.1:9000`.
3. In `extension/manifest.json`, change the `127.0.0.1:8765` entry in `host_permissions`.
4. Reload the extension, and add the MCP server again with the new URL.

## Updating

```bash
cd colab-mcp-bridge
git pull
```

Then restart `node server.mjs`, click the reload icon on the extension's card in `chrome://extensions`, and re-copy the skill if `skills/` changed.

## Uninstalling

```bash
claude mcp remove colab
rm -rf ~/.claude/skills/colab-notebook
```

Remove the extension in `chrome://extensions`, stop the server (Ctrl+C), and delete the repo folder.

## Troubleshooting

**The badge says OFF.** The extension can't reach the server. Start `node server.mjs`, and check that the port matches if you changed it.

**"Chrome extension not connected".** The server is running but the extension hasn't polled it in the last minute. Reload the extension, make sure Chrome is open, and open a Colab tab. If the extension was installed while Chrome was running, reload it once.

**"No Colab notebook tab is open in Chrome."** Open the notebook in a normal tab. Colab pages in a different Chrome profile than the extension won't be found.

**"Notebook ... is not open in Chrome".** You pinned a notebook with `colab_use` that isn't open now. Open it, or pin another URL.

**The `colab_*` tools don't show up in Claude Code.** Run `claude mcp list`. If `colab` is missing, repeat step 4. If it shows as failed, start the server and run `/mcp` to reconnect.

**"Colab notebook is still loading".** Wait for the notebook to finish loading, then try again.

**Port already in use.** Something else is on 8765. Either it is the bridge itself (fine, use it) or another program. Use a different port as described above.

**A cell is still running after `colab_run` returns.** `colab_run` waits at most 240 seconds. For longer jobs, the agent polls with `colab_read`.

**It stopped working after a Colab update.** Colab has no public page API, so a UI change can break the selectors. Open an issue. The fix is usually in `extension/page.js` only.

Still stuck? Open an issue with the output of `curl http://127.0.0.1:8765/health`, your Chrome and Node versions, and what the agent reported.
