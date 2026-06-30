#!/usr/bin/env node

const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn } = require("child_process");

const VERSION = "0.1.0";
const DIRECT_HEARTBEAT_KIND = "direct-ai-coding-heartbeat";
const DEFAULT_SEND_TIMEOUT_MS = 12000;
const DEFAULT_HOOK_TIMEOUT_MS = 15000;
const DEBUG_CAPTURE_LIMIT_BYTES = 8192;

function isDebugEnv(env = process.env) {
  const value = String(env.ZCODE_WAKATIME_DEBUG ?? "").trim().toLowerCase();
  return value === "1" || value === "true" || value === "yes" || value === "on";
}

function readArg(name, args = process.argv.slice(2)) {
  const idx = args.indexOf(name);
  return idx >= 0 ? args[idx + 1] : null;
}

function hasArg(name, args = process.argv.slice(2)) {
  return args.includes(name);
}

function commandFromArgs(args = process.argv.slice(2)) {
  if (hasArg("--install", args) || args[0] === "install") {
    return "install";
  }
  if (hasArg("--uninstall", args) || args[0] === "uninstall") {
    return "uninstall";
  }
  if (hasArg("--help", args) || args[0] === "help") {
    return "help";
  }
  return "hook";
}

function defaultLogPath(homeDir = os.homedir()) {
  return path.join(homeDir, ".zcode", "cli", "log", "zcode-wakatime.jsonl");
}

function defaultConfigPath(homeDir = os.homedir()) {
  return path.join(homeDir, ".zcode", "cli", "config.json");
}

function parseJsonMaybe(text) {
  if (!text.trim()) {
    return { value: null, empty: true, error: null };
  }
  try {
    return { value: JSON.parse(text), empty: false, error: null };
  } catch (error) {
    return {
      value: null,
      empty: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

function readStdin() {
  return new Promise((resolve) => {
    const chunks = [];
    process.stdin.on("data", (chunk) => chunks.push(chunk));
    process.stdin.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    process.stdin.resume();
  });
}

function projectNameFromCwd(cwd) {
  if (!cwd || typeof cwd !== "string") {
    return undefined;
  }
  return path.basename(cwd);
}

function buildPluginString(env = process.env) {
  const appVersion = env.ZCODE_APP_VERSION || "unknown";
  return `zcode/${appVersion} zcode-wakatime/${VERSION}`;
}

function isExecutable(filePath, platform = os.platform()) {
  if (!filePath) {
    return false;
  }
  try {
    if (platform === "win32") {
      return fs.existsSync(filePath) && fs.statSync(filePath).isFile();
    }
    fs.accessSync(filePath, fs.constants.X_OK);
    return fs.statSync(filePath).isFile();
  } catch {
    return false;
  }
}

function findOnPath(env = process.env, platform = os.platform()) {
  const names = platform === "win32" ? ["wakatime-cli.exe", "wakatime-cli"] : ["wakatime-cli"];
  const searchPath = env.PATH || "";
  for (const dir of searchPath.split(path.delimiter).filter(Boolean)) {
    for (const name of names) {
      const candidate = path.join(dir, name);
      if (isExecutable(candidate, platform)) {
        return candidate;
      }
    }
  }
  return null;
}

function platformBinaryName(platform = os.platform(), arch = os.arch()) {
  const platformName =
    {
      darwin: "darwin",
      linux: "linux",
      win32: "windows",
    }[platform] || platform;
  const archName =
    {
      x64: "amd64",
      arm64: "arm64",
      ia32: "386",
    }[arch] || arch;
  const extension = platform === "win32" ? ".exe" : "";
  return `wakatime-cli-${platformName}-${archName}${extension}`;
}

function resolveWakatimeCli(options = {}) {
  const env = options.env || process.env;
  const homeDir = options.homeDir || os.homedir();
  const platform = options.platform || os.platform();
  const arch = options.arch || os.arch();

  if (env.WAKATIME_CLI) {
    return {
      command: env.WAKATIME_CLI,
      source: "env:WAKATIME_CLI",
      found: isExecutable(env.WAKATIME_CLI, platform),
    };
  }

  const pathCandidate = findOnPath(env, platform);
  if (pathCandidate) {
    return {
      command: pathCandidate,
      source: "PATH",
      found: true,
    };
  }

  const platformCandidate = path.join(homeDir, ".wakatime", platformBinaryName(platform, arch));
  if (isExecutable(platformCandidate, platform)) {
    return {
      command: platformCandidate,
      source: "home-platform",
      found: true,
    };
  }

  if (platform === "darwin" && arch === "arm64") {
    return {
      command: path.join(homeDir, ".wakatime", "wakatime-cli-darwin-arm64"),
      source: "legacy-default",
      found: false,
    };
  }

  return {
    command: null,
    source: "not-found",
    found: false,
  };
}

function buildCandidates(input, options = {}) {
  const cwd = input?.cwd || process.cwd();
  const env = options.env || process.env;
  const plugin = buildPluginString(env);
  const wakatimeCli = options.wakatimeCli || resolveWakatimeCli(options);
  const debug = options.debug ?? isDebugEnv(env);

  const commandFields = {
    command: wakatimeCli.command,
    commandSource: wakatimeCli.source,
    commandFound: wakatimeCli.found,
  };

  const extraArgs = debug ? ["--verbose"] : [];

  return [
    {
      kind: "sync-ai-activity",
      ...commandFields,
      args: ["--sync-ai-activity", "--plugin", plugin, "--project-folder", cwd, ...extraArgs],
    },
    {
      kind: DIRECT_HEARTBEAT_KIND,
      ...commandFields,
      args: [
        "--entity",
        "ZCode",
        "--entity-type",
        "app",
        "--category",
        "ai coding",
        "--plugin",
        plugin,
        "--project-folder",
        cwd,
        "--alternate-project",
        projectNameFromCwd(cwd) || "ZCode",
        ...extraArgs,
      ],
    },
  ];
}

function executableCandidateFrom(candidates) {
  return candidates.find(
    (candidate) =>
      candidate.kind === DIRECT_HEARTBEAT_KIND &&
      typeof candidate.command === "string" &&
      candidate.command.length > 0,
  );
}

function runCommand(command, args, options = {}) {
  const timeoutMs = Number(options.timeoutMs || DEFAULT_SEND_TIMEOUT_MS);
  const capture = Boolean(options.capture);
  const started = Date.now();
  return new Promise((resolve) => {
    const child = spawn(command, args, {
      env: options.env || process.env,
      stdio: ["ignore", "pipe", "pipe"],
      shell: false,
    });

    let stdoutBytes = 0;
    let stderrBytes = 0;
    let stdoutText = "";
    let stderrText = "";
    let settled = false;
    let timer = null;
    const finish = (result) => {
      if (settled) {
        return;
      }
      settled = true;
      if (timer) {
        clearTimeout(timer);
      }
      resolve(result);
    };

    timer = setTimeout(() => {
      if (!settled) {
        child.kill("SIGTERM");
      }
    }, timeoutMs);

    child.stdout.on("data", (chunk) => {
      stdoutBytes += chunk.length;
      if (capture && stdoutText.length < DEBUG_CAPTURE_LIMIT_BYTES) {
        stdoutText += chunk.toString("utf8").slice(0, DEBUG_CAPTURE_LIMIT_BYTES - stdoutText.length);
      }
    });
    child.stderr.on("data", (chunk) => {
      stderrBytes += chunk.length;
      if (capture && stderrText.length < DEBUG_CAPTURE_LIMIT_BYTES) {
        stderrText += chunk.toString("utf8").slice(0, DEBUG_CAPTURE_LIMIT_BYTES - stderrText.length);
      }
    });
    child.on("error", (error) => {
      finish({
        ok: false,
        error: error.message,
        durationMs: Date.now() - started,
        stdoutBytes,
        stderrBytes,
        ...(capture ? { stdout: stdoutText, stderr: stderrText } : {}),
      });
    });
    child.on("close", (code, signal) => {
      finish({
        ok: code === 0,
        exitCode: code,
        signal,
        durationMs: Date.now() - started,
        stdoutBytes,
        stderrBytes,
        ...(capture ? { stdout: stdoutText, stderr: stderrText } : {}),
        timedOut: signal === "SIGTERM" && Date.now() - started >= timeoutMs,
      });
    });
  });
}

function eventFromInput(input) {
  return input?.hookEventName || input?.hook_event_name || input?.event || null;
}

function buildNote({ mode, event, candidates, executed, parseError }) {
  if (parseError) {
    return "Malformed JSON payload; no wakatime-cli command was executed.";
  }
  if (!event) {
    return "No hook event was found; no wakatime-cli command was executed.";
  }
  if (event !== "Stop") {
    return `Unsupported hook event "${event}"; no wakatime-cli command was executed.`;
  }
  if (mode === "dry-run") {
    return "Dry run; no wakatime-cli command was executed.";
  }
  if (mode !== "send") {
    return `Unknown mode "${mode}"; no wakatime-cli command was executed.`;
  }
  if (!candidates || candidates.length === 0) {
    return "No WakaTime candidates were built; no wakatime-cli command was executed.";
  }
  if (!executed) {
    return "No executable wakatime-cli candidate was available; no wakatime-cli command was executed.";
  }
  if (executed.result?.ok) {
    return `Executed ${executed.kind}.`;
  }
  return `Executed ${executed.kind}; wakatime-cli returned a failure result.`;
}

function buildLogRecord({ mode, parseResult, input, event, candidates, executed, debug }) {
  const cwd = input?.cwd || process.cwd();
  const parseError = parseResult.error ? "malformed-json" : undefined;
  const record = {
    ts: new Date().toISOString(),
    mode,
    event,
    parseError,
    cwd,
    sessionIdPresent: typeof input?.sessionId === "string" && input.sessionId.length > 0,
    traceIdPresent: typeof input?.traceId === "string" && input.traceId.length > 0,
    turnIdPresent: typeof input?.turnId === "string" && input.turnId.length > 0,
    toolCallCount: input?.toolCallCount,
    responsePreviewBytes:
      typeof input?.responsePreview === "string"
        ? Buffer.byteLength(input.responsePreview)
        : undefined,
    candidates,
    executed,
    note: buildNote({ mode, event, candidates, executed, parseError }),
  };

  if (debug) {
    record.rawPayload = input ?? null;
    if (executed?.result) {
      if (typeof executed.result.stdout === "string") {
        record.cliStdout = executed.result.stdout;
        delete executed.result.stdout;
      }
      if (typeof executed.result.stderr === "string") {
        record.cliStderr = executed.result.stderr;
        delete executed.result.stderr;
      }
    }
  }

  return record;
}

function appendJsonLine(filePath, record) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.appendFileSync(filePath, JSON.stringify(record) + "\n", "utf8");
}

async function runHook(args = process.argv.slice(2), env = process.env) {
  const mode = readArg("--mode", args) || env.ZCODE_WAKATIME_MODE || "dry-run";
  const logPath = env.ZCODE_WAKATIME_LOG || defaultLogPath();
  const timeoutMs = Number(env.ZCODE_WAKATIME_SEND_TIMEOUT_MS || DEFAULT_SEND_TIMEOUT_MS);
  const debug = isDebugEnv(env);
  const stdinText = await readStdin();
  const parseResult = parseJsonMaybe(stdinText);
  const input = parseResult.value;
  const event = eventFromInput(input);
  const candidates =
    event === "Stop" && !parseResult.error ? buildCandidates(input, { env, debug }) : [];
  const executableCandidate = executableCandidateFrom(candidates);
  const executed =
    mode === "send" && executableCandidate
      ? {
          kind: executableCandidate.kind,
          result: await runCommand(executableCandidate.command, executableCandidate.args, {
            env,
            timeoutMs,
            capture: debug,
          }),
        }
      : undefined;

  appendJsonLine(
    logPath,
    buildLogRecord({
      mode,
      parseResult,
      input,
      event,
      candidates,
      executed,
      debug,
    }),
  );
}

function buildHook({ scriptPath, nodePath, mode = "send", timeoutMs = DEFAULT_HOOK_TIMEOUT_MS }) {
  return {
    type: "process",
    command: nodePath,
    args: [scriptPath, "--mode", mode],
    timeoutMs,
  };
}

function isZcodeWakatimeHook(hook) {
  if (!hook || hook.type !== "process") {
    return false;
  }
  const args = Array.isArray(hook.args) ? hook.args : [];
  const haystack = [hook.command, ...args].filter(Boolean).join("\n");
  return haystack.includes("zcode-wakatime");
}

function removeZcodeWakatimeHooks(config) {
  const nextConfig = structuredCloneCompat(config || {});
  const stopEntries = nextConfig.hooks?.events?.Stop;
  if (!Array.isArray(stopEntries)) {
    return { config: nextConfig, removed: 0 };
  }

  let removed = 0;
  const nextStopEntries = [];
  for (const entry of stopEntries) {
    if (!entry || !Array.isArray(entry.hooks)) {
      nextStopEntries.push(entry);
      continue;
    }
    const hooks = entry.hooks.filter((hook) => {
      const shouldRemove = isZcodeWakatimeHook(hook);
      if (shouldRemove) {
        removed += 1;
      }
      return !shouldRemove;
    });
    if (hooks.length > 0) {
      nextStopEntries.push({ ...entry, hooks });
    }
  }

  nextConfig.hooks.events.Stop = nextStopEntries;
  return { config: nextConfig, removed };
}

function installHookConfig(config, hook) {
  const { config: withoutExisting, removed } = removeZcodeWakatimeHooks(config || {});
  const nextConfig = structuredCloneCompat(withoutExisting);
  nextConfig.hooks = nextConfig.hooks || {};
  nextConfig.hooks.enabled = nextConfig.hooks.enabled ?? true;
  nextConfig.hooks.timeoutMs = nextConfig.hooks.timeoutMs ?? DEFAULT_HOOK_TIMEOUT_MS;
  nextConfig.hooks.maxOutputBytes = nextConfig.hooks.maxOutputBytes ?? 32768;
  nextConfig.hooks.events = nextConfig.hooks.events || {};
  nextConfig.hooks.events.Stop = Array.isArray(nextConfig.hooks.events.Stop)
    ? nextConfig.hooks.events.Stop
    : [];
  nextConfig.hooks.events.Stop.push({ hooks: [hook] });
  return { config: nextConfig, removed, installed: true };
}

function structuredCloneCompat(value) {
  return JSON.parse(JSON.stringify(value));
}

function readConfigFile(configPath) {
  if (!fs.existsSync(configPath)) {
    return {};
  }
  const text = fs.readFileSync(configPath, "utf8");
  if (!text.trim()) {
    return {};
  }
  return JSON.parse(text);
}

function writeConfigFile(configPath, config) {
  fs.mkdirSync(path.dirname(configPath), { recursive: true });
  let backupPath = null;
  if (fs.existsSync(configPath)) {
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    backupPath = `${configPath}.bak-${stamp}`;
    fs.copyFileSync(configPath, backupPath);
  }
  fs.writeFileSync(configPath, JSON.stringify(config, null, 2) + "\n", "utf8");
  return backupPath;
}

function defaultScriptPath() {
  return fs.realpathSync(process.argv[1]);
}

function printJson(value) {
  process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
}

function runInstall(args = process.argv.slice(2), env = process.env) {
  const configPath = readArg("--config", args) || env.ZCODE_CONFIG || defaultConfigPath();
  const mode = readArg("--mode", args) || "send";
  const dryRun = hasArg("--dry-run", args);
  const scriptPath = readArg("--script", args) || defaultScriptPath();
  const nodePath = readArg("--node", args) || process.execPath;
  const timeoutMs = Number(readArg("--timeout-ms", args) || DEFAULT_HOOK_TIMEOUT_MS);
  const config = readConfigFile(configPath);
  const hook = buildHook({ scriptPath, nodePath, mode, timeoutMs });
  const result = installHookConfig(config, hook);
  const backupPath = dryRun ? null : writeConfigFile(configPath, result.config);
  printJson({
    ok: true,
    action: "install",
    dryRun,
    changed: true,
    configPath,
    backupPath,
    removedExistingHooks: result.removed,
    hook,
  });
}

function runUninstall(args = process.argv.slice(2), env = process.env) {
  const configPath = readArg("--config", args) || env.ZCODE_CONFIG || defaultConfigPath();
  const dryRun = hasArg("--dry-run", args);
  const config = readConfigFile(configPath);
  const result = removeZcodeWakatimeHooks(config);
  const changed = result.removed > 0;
  const backupPath = dryRun || !changed ? null : writeConfigFile(configPath, result.config);
  printJson({
    ok: true,
    action: "uninstall",
    dryRun,
    changed,
    configPath,
    backupPath,
    removedHooks: result.removed,
  });
}

function usage() {
  return `zcode-wakatime

Hook mode:
  zcode-wakatime [--mode dry-run|send]

Install:
  zcode-wakatime --install [--config ~/.zcode/cli/config.json] [--mode send] [--dry-run]

Uninstall:
  zcode-wakatime --uninstall [--config ~/.zcode/cli/config.json] [--dry-run]
`;
}

async function main() {
  const args = process.argv.slice(2);
  const command = commandFromArgs(args);
  if (command === "help") {
    process.stdout.write(usage());
    return;
  }
  if (command === "install") {
    runInstall(args);
    return;
  }
  if (command === "uninstall") {
    runUninstall(args);
    return;
  }
  await runHook(args);
}

if (require.main === module) {
  main().catch((error) => {
    if (commandFromArgs() !== "hook") {
      process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
      process.exitCode = 1;
      return;
    }
    const logPath = process.env.ZCODE_WAKATIME_LOG || defaultLogPath();
    appendJsonLine(logPath, {
      ts: new Date().toISOString(),
      mode: readArg("--mode") || process.env.ZCODE_WAKATIME_MODE || "dry-run",
      error: error instanceof Error ? error.message : String(error),
      note: "zcode-wakatime failed before completing the requested operation.",
    });
    process.exitCode = 1;
  });
}

module.exports = {
  VERSION,
  DIRECT_HEARTBEAT_KIND,
  buildCandidates,
  buildHook,
  buildLogRecord,
  buildNote,
  buildPluginString,
  commandFromArgs,
  eventFromInput,
  executableCandidateFrom,
  findOnPath,
  installHookConfig,
  isDebugEnv,
  isZcodeWakatimeHook,
  parseJsonMaybe,
  platformBinaryName,
  projectNameFromCwd,
  removeZcodeWakatimeHooks,
  resolveWakatimeCli,
};
