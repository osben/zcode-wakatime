# zcode-wakatime Publication Readiness Recommendations

## Verdict

Current state: **ready for private alpha**, not ready for public publication.

Reasons:

- The project is explicitly marked as experimental and not ready for marketplace/package publication in `README.md`.
- `package.json` has `"private": true` and `"license": "UNLICENSED"`.
- The directory is not currently a Git repository.
- Local smoke checks pass, but there is no real test suite, CI, installer, uninstaller, release workflow, or confirmed public ZCode marketplace manifest contract.

## Highest Priority Recommendations

### 1. Make the repository publishable

Evidence:

- `git status --short --branch` fails with `fatal: not a git repository`.
- `package.json` is private and unlicensed.
- No `LICENSE`, `CHANGELOG`, `.github/workflows`, or package lock file was present during the audit.

Recommended work:

- Initialize or move this into a real Git repository.
- Choose a public license, probably matching WakaTime ecosystem norms such as `BSD-3-Clause` if acceptable.
- Add `repository`, `bugs`, `homepage`, `keywords`, and real author metadata to `package.json`.
- Add `LICENSE` and `CHANGELOG.md`.
- Add CI that runs syntax checks, tests, and smoke checks.

Suggested verification:

```sh
git status --short --branch
npm test
npm pack --dry-run
```

### 2. Add safe install and uninstall flows

Evidence:

- Current README tells users to manually merge hook config into `~/.zcode/cli/config.json`.
- `examples/zcode-config-hooks.json` is only an example and does not preserve existing user config by itself.

Recommended work:

- Add an installer command that:
  - Reads existing ZCode config.
  - Preserves existing hooks, plugins, MCP servers, and unknown keys.
  - Adds only this plugin hook.
  - Supports `--dry-run`.
- Add an uninstaller command that removes only the `zcode-wakatime` hook.
- Add fixture tests for install, reinstall/idempotency, uninstall, invalid config, and existing unrelated hooks.

Suggested verification:

```sh
node --test
node bin/zcode-wakatime.js install --dry-run --config ./test/fixtures/existing-config.json
node bin/zcode-wakatime.js uninstall --dry-run --config ./test/fixtures/installed-config.json
```

### 3. Improve WakaTime AI activity fidelity

Evidence:

- Current code builds both `sync-ai-activity` and `direct-ai-coding-heartbeat` candidates.
- Send mode currently executes only `direct-ai-coding-heartbeat`.
- Comparable WakaTime AI integrations use prompt/tool-related hooks and `--sync-ai-activity`.

Recommended work:

- Decide whether public alpha should support:
  - Direct `ai coding` app heartbeat only.
  - `--sync-ai-activity` only.
  - Both modes behind explicit config.
- If possible, run on more ZCode events than `Stop`, especially prompt/tool events, once payload shape is verified.
- Preserve direct mode as a fallback only if `--sync-ai-activity` is not sufficient for ZCode.

Suggested verification:

```sh
WAKATIME_CLI=/usr/bin/true npm run smoke:send-path
node --test test/argv-building.test.js
```

### 4. Make wakatime-cli discovery cross-platform

Evidence:

- Current default CLI path is macOS arm64-specific: `~/.wakatime/wakatime-cli-darwin-arm64`.
- Users on Linux, Windows, Intel macOS, or nonstandard installs must set `WAKATIME_CLI`.

Recommended work:

- Resolve CLI in this order:
  - `WAKATIME_CLI`, if set.
  - `~/.wakatime/wakatime-cli` or `wakatime-cli.exe`.
  - Platform-specific `~/.wakatime/wakatime-cli-<os>-<arch>`.
  - `PATH`.
- Consider installing/updating `wakatime-cli` into `~/.wakatime/`, matching official WakaTime plugin patterns.
- Keep a clear error when no CLI is available.

Suggested verification:

```sh
node --test test/cli-discovery.test.js
```

### 5. Add a real test suite

Evidence:

- Current `npm run check` only runs `node --check`.
- Current smoke scripts cover one happy-path payload each.

Recommended work:

- Extract pure functions for parsing, mode validation, candidate building, CLI discovery, and log record building.
- Add tests for:
  - Valid `Stop` payload.
  - Unknown hook event.
  - Empty stdin.
  - Invalid JSON stdin.
  - Unknown mode.
  - Missing CLI.
  - Timeout result.
  - No secret leakage in logs.
  - Config install/uninstall merge behavior.

Suggested verification:

```sh
node --test
npm run check
npm run smoke:dry-run
npm run smoke:send-path
```

### 6. Harden privacy and logging

Evidence:

- Current log record stores `cwd`, candidate command arguments, event name, ID-present booleans, tool call count, response preview byte count, and execution result metadata.
- It does not store API keys or full prompt/response text by default.

Recommended work:

- Document exactly what is logged and where.
- Add config for log retention or disabling local audit logs.
- Consider redacting or optionally hiding absolute project paths.
- Add tests proving API keys, raw prompts, raw responses, and broad env dumps are not logged.

Suggested verification:

```sh
node --test test/privacy-logging.test.js
```

### 7. Clarify ZCode plugin contract before marketplace claims

Evidence:

- Local reverse-engineered docs confirm `.zcode-plugin/plugin.json`, plugin roots, and hook config shape.
- Exact public ZCode marketplace schema was not found during the audit.

Recommended work:

- Do not claim marketplace compatibility until the official manifest contract is verified.
- Keep `.zcode-plugin/plugin.json` minimal and only use fields confirmed by ZCode.
- If official docs remain unavailable, document that support is based on observed ZCode behavior and list tested ZCode versions.

Suggested verification:

```sh
zcode plugin install ./path/to/zcode-wakatime
zcode plugin list
```

Use the exact ZCode command names only after confirming them locally.

## File-Level TODO Checklist

### `package.json`

- Remove `"private": true` only when the repo is actually ready for public packaging.
- Replace `"UNLICENSED"` with the chosen license.
- Add `repository`, `bugs`, `homepage`, `keywords`, and `author`.
- Add `test`, `lint` or `check`, and CI-compatible scripts.

### `.zcode-plugin/plugin.json`

- Replace local placeholder author metadata.
- Replace `UNLICENSED` after license selection.
- Add only manifest fields verified against ZCode docs or tested local behavior.

### `bin/zcode-wakatime.js`

- Validate `--mode` and fail clearly for unsupported modes.
- Improve CLI discovery.
- Add optional `--sync-ai-activity` execution mode.
- Keep `spawn(..., { shell: false })`.
- Avoid logging secrets, raw prompts, raw responses, or broad environment data.
- Extract pure logic into testable functions if the file grows.

### `examples/`

- Add examples for:
  - User-level config.
  - Project-level config.
  - Dry-run install.
  - Send mode with fake CLI.
  - Uninstall.

### `README.md`

- Remove local absolute install paths before public release.
- Add supported ZCode versions.
- Add exact install/uninstall instructions.
- Add privacy/logging section.
- Add troubleshooting for missing CLI, missing API key, proxy, debug logs, and Windows/Linux differences.
- Add clear release status: private alpha, public alpha, or stable.

### New files to add

- `LICENSE`
- `CHANGELOG.md`
- `test/*.test.js`
- `.github/workflows/ci.yml`
- Optional: `SECURITY.md`

## Release Plan

### Private alpha

- Keep manual install acceptable.
- Add fixture tests for current behavior.
- Document exact caveats.
- Use only fake CLI for automated send-path verification.

### Public alpha

- Add license, Git metadata, CI, tests, installer, uninstaller, cross-platform CLI discovery, and privacy docs.
- Verify ZCode plugin contract or clearly document tested local behavior.
- Publish only after install/uninstall can be safely repeated.

### Stable release

- Implement robust AI activity syncing strategy.
- Add compatibility matrix for ZCode versions and OSes.
- Add release notes and versioning policy.
- Confirm WakaTime dashboard/user-agent behavior with a controlled real send.

## Safe Verification Commands

These commands do not send a real WakaTime heartbeat:

```sh
npm run check
npm run smoke:dry-run
npm run smoke:send-path
```

Manual safe send-path check:

```sh
printf '{"hookEventName":"Stop","cwd":"%s","sessionId":"s","traceId":"t","turnId":"turn","toolCallCount":1,"responsePreview":"ok"}' "$PWD" \
  | WAKATIME_CLI=/usr/bin/true ZCODE_WAKATIME_LOG=/tmp/zcode-wakatime-audit.jsonl \
    node bin/zcode-wakatime.js --mode send
```

## Open Questions

- What is the exact current ZCode marketplace manifest schema?
- Does current `wakatime-cli --sync-ai-activity` already parse ZCode transcripts, or must this plugin send explicit AI heartbeat metadata?
- Should this be distributed as an npm package, ZCode plugin bundle, installer script, or a combination?
