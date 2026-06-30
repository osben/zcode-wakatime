# Verifying zcode-wakatime before publication

Use this runbook to confirm that zcode-wakatime sends the correct data to
WakaTime. The whole procedure is designed to run against your local WakaTime
account without affecting anyone else.

## Why a runbook

`zcode-wakatime` runs silently on every ZCode turn. By default the audit log
records metadata only, so it is hard to tell whether the right project name,
category, and entity actually reach WakaTime. The debug mode below exposes the
raw hook payload and the full `wakatime-cli` output so you can compare them
against the WakaTime dashboard.

## Prerequisites

- The hook is installed (see README "Quick start").
- `wakatime-cli` is on `PATH` (or via `WAKATIME_CLI`) and `~/.wakatime.cfg`
  contains a valid `api_key`.
- You can open your WakaTime dashboard in a browser.

## Step 1 — Enable debug mode

Set `ZCODE_WAKATIME_DEBUG=1` in the environment ZCode runs in, then restart ZCode
so the Stop hook inherits it.

Quick local check without restarting ZCode:

```sh
printf '{"hookEventName":"Stop","cwd":"%s"}' "$PWD" \
  | ZCODE_WAKATIME_DEBUG=1 ZCODE_WAKATIME_LOG=/tmp/zcode-wakatime-debug.jsonl \
    node bin/zcode-wakatime.js --mode send
```

With debug on, each audit record additionally contains:

- `rawPayload` — the complete parsed ZCode Stop payload.
- `cliStdout` / `cliStderr` — the captured `wakatime-cli` output (up to 8 KB).
- `--verbose` is appended to the `wakatime-cli` call, so its own log at
  `~/.wakatime.log` becomes more detailed.

Without the flag these fields are absent — only metadata is logged.

## Step 2 — Perform known actions in ZCode

Open a real project in ZCode and finish one or more turns (e.g. ask the agent to
edit a file). Each finished turn triggers one `Stop` event.

## Step 3 — Inspect the raw payload

```sh
tail -n 1 ~/.zcode/cli/log/zcode-wakatime.jsonl
```

Look at `rawPayload` and confirm which fields ZCode actually sends. Expect at
least: `hookEventName` (`Stop`), `cwd`, `sessionId`, `traceId`, `turnId`,
`toolCallCount`, `responsePreview`. Note any extra fields — they may be useful
for future file-level tracking.

## Step 4 — Inspect what was sent to wakatime-cli

In the same record, check:

- `candidates[].args` — the exact command that was executed (the
  `direct-ai-coding-heartbeat` candidate). Confirm `--entity ZCode`,
  `--entity-type app`, `--category "ai coding"`, `--project-folder <cwd>`,
  `--alternate-project <basename(cwd)>`.
- `executed.result.ok` — should be `true` with `exitCode: 0`.
- `cliStdout` / `cliStderr` — any diagnostics from `wakatime-cli`.

## Step 5 — Check the wakatime-cli log

```sh
tail -n 40 ~/.wakatime.log
```

Because `--verbose` is on in debug mode, this log shows the API request
`wakatime-cli` made, including project name and category, and whether the server
accepted it (look for a successful POST and a `200`).

## Step 6 — Compare against the WakaTime dashboard

Open your WakaTime dashboard and check today's activity. For each finished turn
there should be an entry that matches:

| Expected value | Source |
| --- | --- |
| Project name | `basename(cwd)` from `rawPayload.cwd` |
| Language / entity | `ZCode` (app entity) |
| Category | `ai coding` |
| Timestamp | close to the `ts` field in the audit record |

If the project name, category, or timestamp does not match, the discrepancy is
between the audit log and the dashboard — use Step 4 and Step 5 to find where the
data diverges.

## Checklist

- [ ] Debug mode produces `rawPayload`, `cliStdout`, `cliStderr`.
- [ ] `executed.result.ok` is `true`.
- [ ] `~/.wakatime.log` shows a successful API call.
- [ ] Dashboard project name equals `basename(cwd)`.
- [ ] Dashboard category is `ai coding`.
- [ ] With debug off, the audit log contains metadata only (no raw payload).

## Turning debug off

Once verified, unset `ZCODE_WAKATIME_DEBUG` and restart ZCode so the hook
returns to metadata-only logging.
