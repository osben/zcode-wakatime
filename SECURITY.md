# Security

## Supported Status

`zcode-wakatime` is experimental. Treat `0.1.x` as public-alpha quality until the ZCode install surface and WakaTime sync behavior are verified against released upstream documentation.

## Reporting

Open a private security advisory or contact the package maintainer through the repository once the public repository URL is configured.

## Handling Secrets

The hook does not read or log WakaTime API keys. WakaTime credentials should live in `~/.wakatime.cfg`, which is read by `wakatime-cli`.

Audit logs intentionally store metadata only: event name, selected command path, candidate arguments, execution status, byte counts, and presence booleans for selected IDs. They do not store raw prompts, raw responses, stdout, stderr, or environment dumps.
