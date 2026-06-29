# zcode-wakatime

Experimental WakaTime hook for ZCode.

`zcode-wakatime` records one WakaTime `ai coding` app heartbeat when a ZCode turn finishes. It currently uses ZCode `Stop` hook payloads and a direct `wakatime-cli` heartbeat.

> **ZCode plugin compatibility:** This repository is a ZCode plugin-root (it ships `.zcode-plugin/plugin.json`, `commands/`, and `skills/`). It can be loaded locally via the `plugins.dirs` array in `~/.zcode/cli/config.json`. The external ZCode **marketplace** source format is not yet confirmed against a live ZCode build, so marketplace-native install is not claimed here.

## Status

Current status: experimental public-alpha shape.

Implemented:

- Reads ZCode hook payload JSON from stdin.
- Handles `Stop` events.
- Supports `dry-run` and `send` modes.
- Discovers `wakatime-cli` from `WAKATIME_CLI`, `PATH`, platform-specific `~/.wakatime` binaries, then the legacy macOS arm64 default when applicable.
- Adds safe `--install` and `--uninstall` commands for `~/.zcode/cli/config.json`.
- Writes JSONL audit records with metadata only.
- Includes Node.js tests (unit + end-to-end), cross-platform smoke scripts, multi-OS CI config, license, changelog, and package file whitelist.

Not implemented or not claimed:

- No confirmed ZCode marketplace install path.
- No file-level tracking.
- No line-change tracking.
- No execution of `wakatime-cli --sync-ai-activity`; it is only recorded as a candidate until ZCode transcript compatibility is proven.
- No bundled download/update of `wakatime-cli`.

## Requirements

- Node.js 18 or newer.
- ZCode with process hook support.
- `wakatime-cli` installed and configured.
- A WakaTime API key in `~/.wakatime.cfg`.

## Platforms

The hook script and smoke runner are cross-platform and run on Linux, macOS, and Windows. CI exercises all three. On Windows:

- `wakatime-cli` is resolved as `wakatime-cli.exe` then `wakatime-cli`.
- The hook spawns the CLI with `shell: false`, so `.exe` detection does not rely on a shell.
- The smoke runner uses a `.cmd` shim as a fake CLI (no real `.exe` required).

Example WakaTime config:

```ini
[settings]
api_key = your-api-key
```

## Install

From this checkout:

```sh
npm install -g .
zcode-wakatime --install --mode send
```

The installer reads and writes:

```sh
~/.zcode/cli/config.json
```

It preserves existing top-level config, plugins, MCP servers, unrelated hooks, and unknown keys. It removes any existing `zcode-wakatime` hook before adding the current one, so repeated installs do not duplicate it. When it writes an existing config file, it first creates a timestamped backup beside that file.

Preview the install without writing:

```sh
zcode-wakatime --install --mode send --dry-run
```

Use a custom config path for testing:

```sh
zcode-wakatime --install --config ./config.json --dry-run
```

Manual config shape is available in `examples/zcode-config-hooks.json`.

## Uninstall

```sh
zcode-wakatime --uninstall
```

The uninstaller removes only process hooks whose command or args identify `zcode-wakatime`. It does not remove unrelated hooks.

Preview without writing:

```sh
zcode-wakatime --uninstall --dry-run
```

## Configuration

Environment variables:

- `ZCODE_WAKATIME_MODE`: `dry-run` or `send`.
- `ZCODE_WAKATIME_LOG`: JSONL audit log path.
- `ZCODE_WAKATIME_SEND_TIMEOUT_MS`: timeout for `wakatime-cli` in send mode.
- `WAKATIME_CLI`: explicit path to `wakatime-cli`.

CLI flags:

- `--mode dry-run`
- `--mode send`
- `--install`
- `--uninstall`
- `--config <path>`
- `--dry-run`

Default audit log:

```sh
~/.zcode/cli/log/zcode-wakatime.jsonl
```

## What It Sends

In `send` mode, the executable candidate is a direct app heartbeat:

```sh
wakatime-cli \
  --entity ZCode \
  --entity-type app \
  --category "ai coding" \
  --plugin "zcode/<version> zcode-wakatime/0.1.0" \
  --project-folder "<project>" \
  --alternate-project "<project-name>"
```

The `--sync-ai-activity` command is still logged as a candidate because current `wakatime-cli` exposes that option, but this project does not execute it until ZCode transcript compatibility is verified.

## Privacy

`zcode-wakatime` does not read or log WakaTime API keys. Credentials should stay in `~/.wakatime.cfg` for `wakatime-cli`.

Audit logs contain metadata only:

- timestamp
- mode
- event name
- project path
- selected candidate command and args
- boolean presence of selected IDs
- response preview byte count
- stdout/stderr byte counts
- exit code, signal, timeout, and error metadata
- note explaining whether a command was executed

Audit logs do not store raw prompts, raw responses, stdout, stderr, API keys, or environment dumps.

## Verify

Run all local checks:

```sh
npm run check
npm test
npm run smoke:dry-run
npm run smoke:send
npm pack --dry-run --json
```

Smoke runs are cross-platform (Linux, macOS, Windows) and use a temporary fake `wakatime-cli` so the execution path is validated without sending a real WakaTime heartbeat. Audit output is written to a temp path printed by the runner.

## Troubleshooting

Inspect the latest audit record:

```sh
tail -n 1 ~/.zcode/cli/log/zcode-wakatime.jsonl
```

Use dry-run mode first if the hook does not appear to run:

```sh
zcode-wakatime --install --mode dry-run
```

Use an explicit fake CLI path to test process execution:

```sh
printf '{"hookEventName":"Stop","cwd":"%s"}' "$PWD" \
  | WAKATIME_CLI=/usr/bin/true ZCODE_WAKATIME_LOG=/tmp/zcode-wakatime.jsonl \
    node bin/zcode-wakatime.js --mode send
```

If `wakatime-cli` is missing, install and configure it separately or set `WAKATIME_CLI` to the exact executable path.

## Publishing Notes

Before publishing to npm, the `repository`, `bugs`, and `homepage` fields must be added to `package.json`. They are intentionally left unset in this checkout because no git remote has been configured yet. Once a GitHub remote is created, populate them, e.g.:

```json
{
  "repository": { "type": "git", "url": "https://github.com/USER/zcode-wakatime.git" },
  "bugs": { "url": "https://github.com/USER/zcode-wakatime/issues" },
  "homepage": "https://github.com/USER/zcode-wakatime#readme"
}
```

ZCode **marketplace** install is not claimed here: the external marketplace source format has not been confirmed against a live ZCode build.
