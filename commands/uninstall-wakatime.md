---
name: uninstall-wakatime
description: Remove the zcode-wakatime Stop hook from ~/.zcode/cli/config.json
---

# uninstall-wakatime

Remove the `zcode-wakatime` hook from the ZCode process-hook config at `~/.zcode/cli/config.json`. This command runs the same safe uninstaller as `zcode-wakatime --uninstall`.

## What it does

1. Reads `~/.zcode/cli/config.json`.
2. Removes only process hooks whose `command` or `args` identify `zcode-wakatime`.
3. Leaves all unrelated hooks and config untouched.
4. Before overwriting the file, creates a timestamped backup beside it.

## How to run

Preview the change without writing anything:

```sh
zcode-wakatime --uninstall --dry-run
```

Apply it:

```sh
zcode-wakatime --uninstall
```

Optional flags:

- `--config <path>`: use a non-default config file.
- `--dry-run`: preview the removal without writing.

## Notes

- Uninstalling does not delete the audit log at `~/.zcode/cli/log/zcode-wakatime.jsonl`.
- To re-enable tracking later, run `/install-wakatime`.
