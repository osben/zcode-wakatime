---
name: zcode-wakatime
description: Use when the user asks to set up, check, or troubleshoot WakaTime activity tracking for ZCode. Covers the zcode-wakatime hook, wakatime-cli discovery, the JSONL audit log, and the ~/.zcode/cli/config.json hook config.
---

# zcode-wakatime

`zcode-wakatime` records one WakaTime `ai coding` app heartbeat when a ZCode turn finishes. It reads a ZCode `Stop` hook payload from stdin and (in `send` mode) calls `wakatime-cli` directly. Status is experimental.

This skill explains how to install, verify, and troubleshoot the hook.

## Components

- Hook script: `bin/zcode-wakatime.js` (also distributed as the `zcode-wakatime` bin).
- Installer/uninstaller: same script, via `--install` / `--uninstall`.
- Example config shape: `examples/zcode-config-hooks.json`.
- Audit log: JSONL, default `~/.zcode/cli/log/zcode-wakatime.jsonl`.

## Requirements

- Node.js 18 or newer.
- `wakatime-cli` installed and configured.
- A WakaTime API key in `~/.wakatime.cfg`.

## wakatime-cli discovery

The hook resolves the executable in this order:

1. `WAKATIME_CLI` env var (exact path).
2. `PATH` lookup.
3. Platform-specific `~/.wakatime` binaries.
4. Legacy macOS arm64 default, when applicable.

If discovery fails, set `WAKATIME_CLI` to the exact executable path.

## Modes

- `dry-run` (default): does not call `wakatime-cli`; writes an audit record only.
- `send`: executes the direct `ai coding` app heartbeat via `wakatime-cli`.

## Install / uninstall

Install the hook into `~/.zcode/cli/config.json`:

```sh
zcode-wakatime --install --mode send
```

Preview without writing:

```sh
zcode-wakatime --install --mode send --dry-run
```

Uninstall (removes only `zcode-wakatime` hooks):

```sh
zcode-wakatime --uninstall
```

The installer preserves existing top-level config, `plugins`, MCP servers, unrelated hooks, and unknown keys. Before overwriting an existing config file it writes a timestamped backup (`config.json.bak-<timestamp>`). See `/install-wakatime` and `/uninstall-wakatime`.

## Config keys touched

The installer manages this structure under `~/.zcode/cli/config.json`:

```json
{
  "hooks": {
    "enabled": true,
    "timeoutMs": 15000,
    "maxOutputBytes": 32768,
    "events": {
      "Stop": [
        {
          "hooks": [
            {
              "type": "process",
              "command": "<node>",
              "args": ["<script>/bin/zcode-wakatime.js", "--mode", "send"],
              "timeoutMs": 15000
            }
          ]
        }
      ]
    }
  }
}
```

## Environment variables

- `ZCODE_WAKATIME_MODE`: `dry-run` or `send`.
- `ZCODE_WAKATIME_LOG`: JSONL audit log path.
- `ZCODE_WAKATIME_SEND_TIMEOUT_MS`: timeout for `wakatime-cli` in send mode.
- `WAKATIME_CLI`: explicit path to `wakatime-cli`.
- `ZCODE_CONFIG`: default config path for install/uninstall.

## Verifying it works

1. Confirm the hook is present in `~/.zcode/cli/config.json` under `hooks.events.Stop`.
2. Finish a ZCode turn.
3. Inspect the latest audit record:

   ```sh
   tail -n 1 ~/.zcode/cli/log/zcode-wakatime.jsonl
   ```

4. To exercise the execution path without sending a real heartbeat, point at a fake CLI:

   ```sh
   printf '{"hookEventName":"Stop","cwd":"%s"}' "$PWD" \
     | WAKATIME_CLI=/usr/bin/true ZCODE_WAKATIME_LOG=/tmp/zcode-wakatime.jsonl \
       node bin/zcode-wakatime.js --mode send
   ```

## Troubleshooting checklist

- No audit record after a turn: check the hook is installed and `hooks.enabled` is `true`.
- Audit record shows `found: false` for the executable: install/configure `wakatime-cli`, or set `WAKATIME_CLI`.
- Mode shows `dry-run` unexpectedly: reinstall with `--mode send` or set `ZCODE_WAKATIME_MODE=send`.
- Concerned about sending: install with `--mode dry-run` first.

## Privacy

The hook does not read or log the WakaTime API key. Audit records contain metadata only: timestamp, mode, event name, project path, selected candidate command and args, boolean presence of selected IDs, response preview byte count, stdout/stderr byte counts, exit code/signal/timeout/error metadata, and a note. No raw prompts, responses, stdout, stderr, API keys, or environment dumps are stored.

## Plugin-root note

This repository is a ZCode plugin-root (see `.zcode-plugin/plugin.json`) and ships `commands/` and `skills/`. The external ZCode marketplace source format is not yet confirmed, so do not claim marketplace-native install support until verified against a live ZCode build. For local development, load it via the `plugins.dirs` array in `~/.zcode/cli/config.json`.
