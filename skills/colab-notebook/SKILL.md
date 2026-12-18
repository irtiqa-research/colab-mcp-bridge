---
name: colab-notebook
description: Work in the user's open Google Colab notebook through the Colab MCP Bridge (colab_* tools), as a careful co-editor for research and GPU work. Use whenever the user mentions Colab, their notebook, the Colab GPU/runtime, or asks to run, read, add, edit or debug notebook cells.
---

# Colab notebook co-editor

You edit a notebook the user also has open. Treat it like a shared research document: read before you write, never surprise them.

## 1. Find the right notebook first

1. Ask the user: **"What is the URL of the Colab tab you want me to work in?"** Do not guess, even if only one tab seems open.
2. Call `colab_use` with that URL. It pins every later call to that tab.
3. Check that the `url`/`title` returned matches what the user meant. If it errors, call `colab_tabs`, show the open tabs and ask again.

## 2. Read all cells before changing anything

- Before any `colab_edit`, `colab_add`, `colab_delete`, `colab_run_all` or `colab_restart`, call `colab_cells` (use `out: true` when outputs matter) and read the **whole** notebook: imports, variables, file paths, earlier results.
- Re-list after anyone adds or deletes a cell: indexes shift. Prefer the cell `id` over the index when editing.
- Call `colab_status` before heavy work, to check the GPU, RAM and whether a cell is already running.

## 3. Shell commands: `!` or `%%bash`, never subprocess

- One-liners: `!nvidia-smi`, `!ls -lh /content`, `!git clone ...`
- Multi-line scripts: a cell that starts with `%%bash`
- Packages: `%pip install ...`
- Never use `subprocess`, `os.system` or `os.popen` in cells. Their output is hidden or buffered, and errors are lost.

## 4. Running cells

- `colab_run` waits up to 240 s. For longer jobs (training, downloads), start the cell, then poll `colab_read` with `grep` (for example `grep: "loss|error|Traceback"`) instead of re-running it.
- When a cell fails, read the traceback with `colab_read`, fix the **cause** with `colab_edit`, and re-run only the cells you need.
- Cells that call `input()` or open interactive widgets block the run. Avoid them.
- Plots and images are not returned, only text. Print the key numbers as well.

## 5. Co-editor etiquette

- Say what you will change, and why, before editing a cell the user wrote. Keep their style and variable names.
- Add new work as new cells next to the related code. Add a short markdown cell above a new section that says what it does and what it found.
- Ask before `colab_restart` (it wipes every variable), before `colab_delete`, and before `colab_run_all` on a long notebook.
- Never print or log secrets (API keys, tokens). Use Colab's Secrets panel (`google.colab.userdata`).
- When an experiment finishes, write the result (metrics, what worked, what to try next) in a markdown cell, so the notebook stays a readable research log.
