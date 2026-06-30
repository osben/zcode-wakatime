# zcode-wakatime

A WakaTime hook for ZCode that records one `ai coding` app heartbeat when a
ZCode turn finishes.

`zcode-wakatime` is a ZCode plugin. When enabled, it auto-registers a `Stop`
hook that reads the ZCode turn payload and (in `send` mode) calls `wakatime-cli`
directly. It ships as a small cross-platform Node.js CLI plus slash commands for
manual install/uninstall.

> **Status:** experimental alpha. Local install + hook are exercised and tested
> end-to-end; the external ZCode **marketplace** source format is not yet
> confirmed against a live build, so marketplace-native install is not claimed.

---

## Quick start (as a ZCode plugin)

```sh
# 1. prerequisites: Node.js 18+ and wakatime-cli on PATH
wakatime-cli --version

# 2. point ZCode at this checkout and enable the plugin
#    add to ~/.zcode/cli/config.json:
#      "plugins": {
#        "dirs": ["<absolute/path/to/zcode-wakatime>"],
#        "enabledPlugins": { "zcode-wakatime@local": true }
#      }
```

Restart ZCode. The `Stop` hook registers itself from `hooks/hooks.json` — no
manual hook wiring is needed. Finish a turn, then inspect the audit log:

```sh
tail -n 1 ~/.zcode/cli/log/zcode-wakatime.jsonl
```

To remove the plugin later, disable it in `enabledPlugins` (or remove the entry
from `dirs`) and restart ZCode.

> Want to verify exactly what reaches WakaTime before relying on it? See
> [`docs/verification.md`](docs/verification.md).

### Alternative: CLI install (no plugin loader)

If you prefer not to use the plugin loader, install the hook manually into
`~/.zcode/cli/config.json`:

```sh
npm install -g .           # or: node bin/zcode-wakatime.js ...
zcode-wakatime --install --mode send
zcode-wakatime --uninstall # to remove later
```

See [Install / uninstall (CLI)](#install--uninstall-cli) below.

---

## What it does

1. ZCode emits a `Stop` hook at the end of a turn.
2. `zcode-wakatime` reads that payload from stdin.
3. In `send` mode it runs `wakatime-cli` with a direct `ai coding` app
   heartbeat.
4. In `dry-run` mode (the default for the CLI) it writes an audit record only.
5. Every run appends a metadata-only JSONL audit record to the log.

## Requirements

- Node.js 18 or newer.
- ZCode with process-hook support.
- `wakatime-cli` installed and a WakaTime API key configured in `~/.wakatime.cfg`.

## Platforms

The hook script and smoke runner are cross-platform (Linux, macOS, Windows); CI
exercises all three. On Windows, `wakatime-cli` is resolved as
`wakatime-cli.exe` then `wakatime-cli`, and the hook spawns it with
`shell: false` so `.exe` detection does not rely on a shell.

## ZCode commands

This plugin ships two slash commands (for the manual/CLI install path):

- `/install-wakatime` — install the Stop hook into `~/.zcode/cli/config.json`.
- `/uninstall-wakatime` — remove the Stop hook.

When installed as a plugin (Quick start above), the hook is auto-registered and
these commands are only needed for the CLI fallback.

## Install / uninstall (CLI)

The CLI installer reads and writes `~/.zcode/cli/config.json` (override with
`--config <path>` or `ZCODE_CONFIG`). It:

- removes any existing `zcode-wakatime` hook first (so repeated installs never
  duplicate it),
- preserves all unrelated top-level config, `plugins`, MCP servers, other hooks,
  and unknown keys,
- writes a timestamped backup (`config.json.bak-<timestamp>`) before overwriting
  an existing file.

```sh
zcode-wakatime --install --mode send          # apply
zcode-wakatime --install --mode send --dry-run # preview only
zcode-wakatime --uninstall                    # remove the hook
zcode-wakatime --uninstall --dry-run          # preview removal
```

Install flags:

- `--config <path>`: use a non-default config file.
- `--mode dry-run|send`: mode the installed hook runs in.
- `--dry-run`: preview without writing.
- `--script <path>` / `--node <path>` / `--timeout-ms <n>`: override the script
  path, node binary, or hook timeout.

The manual config shape is in [`examples/zcode-config-hooks.json`](examples/zcode-config-hooks.json).

## Configuration

Environment variables:

| Variable | Purpose |
| --- | --- |
| `ZCODE_WAKATIME_MODE` | `dry-run` or `send`. |
| `ZCODE_WAKATIME_LOG` | JSONL audit log path. |
| `ZCODE_WAKATIME_SEND_TIMEOUT_MS` | timeout for `wakatime-cli` in send mode. |
| `ZCODE_WAKATIME_DEBUG` | `1` enables raw payload + `wakatime-cli` output in the audit log (off by default). See `docs/verification.md`. |
| `WAKATIME_CLI` | explicit path to `wakatime-cli`. |
| `ZCODE_CONFIG` | default config path for install/uninstall. |

Default audit log: `~/.zcode/cli/log/zcode-wakatime.jsonl`

### wakatime-cli discovery

The hook resolves the executable in this order:

1. `WAKATIME_CLI` env var (exact path).
2. `PATH` lookup (`wakatime-cli` / `wakatime-cli.exe`).
3. Platform-specific binary under `~/.wakatime/`.
4. Legacy macOS arm64 default, when applicable.

If discovery fails, set `WAKATIME_CLI` to the exact executable path.

## What it sends

In `send` mode the executable candidate is a direct app heartbeat:

```sh
wakatime-cli \
  --entity ZCode \
  --entity-type app \
  --category "ai coding" \
  --plugin "zcode/<version> zcode-wakatime/<version>" \
  --project-folder "<project>" \
  --alternate-project "<project-name>"
```

The `--sync-ai-activity` command is still recorded as a candidate, but it is not
executed until ZCode transcript compatibility is verified.

## Privacy

`zcode-wakatime` does not read or log the WakaTime API key. Credentials stay in
`~/.wakatime.cfg` for `wakatime-cli`.

Audit logs contain **metadata only**: timestamp, mode, event name, project path,
selected candidate command and args, boolean presence of selected IDs, response
preview byte count, stdout/stderr byte counts, exit code, signal, timeout, and
error metadata, plus a note explaining whether a command was executed.

Audit logs do **not** store raw prompts, raw responses, stdout, stderr, API
keys, or environment dumps — **unless** `ZCODE_WAKATIME_DEBUG=1` is set, in which
case the raw payload and CLI output are captured for verification (see
`docs/verification.md`).

## Verify

```sh
npm run check          # node --check on bin, test, smoke
npm test               # unit + end-to-end tests
npm run smoke:dry-run  # exercise the dry-run path against a fake CLI
npm run smoke:send     # exercise the send path against a fake CLI
npm pack --dry-run --json
```

Smoke runs use a temporary fake `wakatime-cli`, so the execution path is
validated without sending a real heartbeat.

## Troubleshooting

Inspect the latest audit record:

```sh
tail -n 1 ~/.zcode/cli/log/zcode-wakatime.jsonl
```

No audit record after a turn?

- Confirm the plugin is enabled in `~/.zcode/cli/config.json` and `hooks.enabled`
  is `true`.
- Try dry-run first: `zcode-wakatime --install --mode dry-run`.
- If `wakatime-cli` is missing, install/configure it or set `WAKATIME_CLI`.

Manual safe send-path check (no real heartbeat):

```sh
printf '{"hookEventName":"Stop","cwd":"%s"}' "$PWD" \
  | WAKATIME_CLI=/usr/bin/true ZCODE_WAKATIME_LOG=/tmp/zcode-wakatime.jsonl \
    node bin/zcode-wakatime.js --mode send
```

## License

BSD-3-Clause. See [LICENSE](LICENSE).
