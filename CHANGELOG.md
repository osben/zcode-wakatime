# Changelog

## Unreleased

- The plugin `Stop` hook now runs in the background (`"async": true`). A wakatime-cli heartbeat took about 5 s (up to the 12 s send timeout), and the foreground hook held every ZCode turn open for that long.

## 0.1.0 - 2026-06-29

- Added safe ZCode hook install and uninstall commands.
- Added WakaTime CLI discovery via `WAKATIME_CLI`, `PATH`, and platform-specific `~/.wakatime` binaries.
- Added JSONL audit notes for malformed JSON, unsupported events, dry-run mode, send success, and send failure.
- Added Node.js test coverage for hook parsing, candidate shape, CLI discovery, privacy logging, and install/uninstall merge behavior.
- Documented current tracking limits: turn-level `Stop` heartbeats only; no confirmed ZCode transcript parser or file-level tracking.
