---
name: install-wakatime
description: Install the zcode-wakatime Stop hook into ~/.zcode/cli/config.json
---

# install-wakatime

Install the `zcode-wakatime` hook so that one WakaTime `ai coding` heartbeat is recorded when a ZCode turn finishes.

This command wires the bundled hook script into the ZCode process-hook config at `~/.zcode/cli/config.json`. It runs the same safe installer as `zcode-wakatime --install`.

## What it does

1. Reads `~/.zcode/cli/config.json` (creating it if absent).
2. Removes any existing `zcode-wakatime` hook entry (so repeated installs do not duplicate it).
3. Adds a `Stop` process hook that runs `bin/zcode-wakatime.js --mode send`.
4. Before overwriting an existing file, creates a timestamped backup beside it (`config.json.bak-<timestamp>`).
5. Preserves all unrelated top-level config, `plugins`, MCP servers, other hooks, and unknown keys.

## Prerequisites

- Node.js 18 or newer.
- `wakatime-cli` installed and a WakaTime API key configured in `~/.wakatime.cfg` (only needed for `send` mode).

## How to run

Preview the change without writing anything:

```sh
zcode-wakatime --install --mode send --dry-run
```

Apply it:

```sh
zcode-wakatime --install --mode send
```

Optional flags:

- `--config <path>`: use a non-default config file (useful for testing).
- `--mode dry-run`: install the hook in dry-run mode (no heartbeat is sent; audit log only).
- `--dry-run`: preview the install without writing the config file.
- `--script <path>` / `--node <path>` / `--timeout-ms <n>`: override the script path, node binary, or hook timeout.

The manual config shape is available in `examples/zcode-config-hooks.json`.

## Verify

After installing in `send` mode, finish a ZCode turn and inspect the latest audit record:

```sh
tail -n 1 ~/.zcode/cli/log/zcode-wakatime.jsonl
```

To uninstall, see `/uninstall-wakatime`.
