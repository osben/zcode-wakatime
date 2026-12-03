const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawn } = require("node:child_process");

const zcodeWakatime = require("../bin/zcode-wakatime.js");

const BIN = path.join(__dirname, "..", "bin", "zcode-wakatime.js");

function tempDir(name) {
  return fs.mkdtempSync(path.join(os.tmpdir(), `zcode-wakatime-${name}-`));
}

function writeExecutable(filePath, content) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content, "utf8");
  fs.chmodSync(filePath, 0o755);
}

function isWindows() {
  return os.platform() === "win32";
}

// Create a cross-platform fake `wakatime-cli` that exits 0.
// On Windows a `.cmd` shim is used (no real .exe needed).
function writeFakeCli(dir, exitCode = 0) {
  const name = isWindows() ? "wakatime-cli.cmd" : "wakatime-cli";
  const filePath = path.join(dir, name);
  if (isWindows()) {
    fs.writeFileSync(filePath, `@echo off\r\nexit /b ${exitCode}\r\n`, "utf8");
  } else {
    writeExecutable(filePath, `#!/bin/sh\nexit ${exitCode}\n`);
  }
  return filePath;
}

// Parse the JSON object that install/uninstall print to stdout.
function readInstallJson(stdout) {
  const start = stdout.indexOf("{");
  return JSON.parse(stdout.slice(start));
}

function runCli({ args = [], input = "", env = {} }) {
  const dir = tempDir("cli");
  const logPath = path.join(dir, "audit.jsonl");
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [BIN, ...args], {
      env: {
        ...process.env,
        WAKATIME_API_KEY: "test-secret-that-must-not-be-logged",
        ZCODE_WAKATIME_LOG: logPath,
        ...env,
      },
      stdio: ["pipe", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });
    child.on("error", reject);
    child.on("close", (code) => {
      const logText = fs.existsSync(logPath) ? fs.readFileSync(logPath, "utf8") : "";
      const records = logText
        .trim()
        .split("\n")
        .filter(Boolean)
        .map((line) => JSON.parse(line));
      resolve({ code, stdout, stderr, logText, records });
    });
    child.stdin.end(input);
  });
}

test("empty stdin logs no event and does not crash", async () => {
  const result = await runCli({ input: "" });

  assert.equal(result.code, 0);
  assert.equal(result.records.length, 1);
  assert.equal(result.records[0].event, null);
  assert.equal(result.records[0].note, "No hook event was found; no wakatime-cli command was executed.");
});

test("malformed JSON logs a parse error and does not crash", async () => {
  const result = await runCli({ input: "{" });

  assert.equal(result.code, 0);
  assert.equal(result.records[0].parseError, "malformed-json");
  assert.equal(
    result.records[0].note,
    "Malformed JSON payload; no wakatime-cli command was executed.",
  );
});

test("non-Stop events do not execute WakaTime", async () => {
  const result = await runCli({ input: JSON.stringify({ hookEventName: "PostToolUse" }) });

  assert.equal(result.code, 0);
  assert.equal(result.records[0].event, "PostToolUse");
  assert.equal(result.records[0].executed, undefined);
  assert.equal(
    result.records[0].note,
    'Unsupported hook event "PostToolUse"; no wakatime-cli command was executed.',
  );
});

test("Stop dry-run records candidate commands without executing", async () => {
  const result = await runCli({
    args: ["--mode", "dry-run"],
    input: JSON.stringify({ hookEventName: "Stop", cwd: "/tmp/project-a" }),
    env: { WAKATIME_CLI: "/usr/bin/true" },
  });

  const record = result.records[0];
  assert.equal(result.code, 0);
  assert.equal(record.note, "Dry run; no wakatime-cli command was executed.");
  assert.equal(record.executed, undefined);
  assert.equal(record.candidates.length, 2);
  assert.equal(record.candidates[0].command, "/usr/bin/true");
});

test("Stop send executes fake CLI success", async () => {
  const dir = tempDir("success");
  const fakeCli = path.join(dir, "wakatime-cli");
  writeExecutable(fakeCli, "#!/bin/sh\nexit 0\n");

  const result = await runCli({
    args: ["--mode", "send"],
    input: JSON.stringify({ hookEventName: "Stop", cwd: dir }),
    env: { WAKATIME_CLI: fakeCli },
  });

  const record = result.records[0];
  assert.equal(result.code, 0);
  assert.equal(record.executed.kind, "direct-ai-coding-heartbeat");
  assert.equal(record.executed.result.ok, true);
  assert.equal(record.executed.result.exitCode, 0);
  assert.equal(record.note, "Executed direct-ai-coding-heartbeat.");
});

test("Stop send records fake CLI failure", async () => {
  const dir = tempDir("failure");
  const fakeCli = path.join(dir, "wakatime-cli");
  writeExecutable(fakeCli, "#!/bin/sh\nexit 7\n");

  const result = await runCli({
    args: ["--mode", "send"],
    input: JSON.stringify({ hookEventName: "Stop", cwd: dir }),
    env: { WAKATIME_CLI: fakeCli },
  });

  const record = result.records[0];
  assert.equal(result.code, 0);
  assert.equal(record.executed.result.ok, false);
  assert.equal(record.executed.result.exitCode, 7);
  assert.equal(
    record.note,
    "Executed direct-ai-coding-heartbeat; wakatime-cli returned a failure result.",
  );
});

test("missing CLI path records a clean send failure", async () => {
  const missingCli = path.join(tempDir("missing"), "missing-wakatime-cli");
  const result = await runCli({
    args: ["--mode", "send"],
    input: JSON.stringify({ hookEventName: "Stop", cwd: "/tmp/project-a" }),
    env: { WAKATIME_CLI: missingCli },
  });

  const record = result.records[0];
  assert.equal(result.code, 0);
  assert.equal(record.executed.result.ok, false);
  assert.match(record.executed.result.error, /ENOENT|spawn/);
});

test("WakaTime CLI resolution honors env, PATH, and platform binaries", () => {
  const envResult = zcodeWakatime.resolveWakatimeCli({
    env: { WAKATIME_CLI: "/custom/wakatime-cli", PATH: "" },
    platform: "linux",
  });
  assert.equal(envResult.command, "/custom/wakatime-cli");
  assert.equal(envResult.source, "env:WAKATIME_CLI");

  const pathDir = tempDir("path");
  const pathCli = path.join(pathDir, "wakatime-cli");
  writeExecutable(pathCli, "#!/bin/sh\nexit 0\n");
  const pathResult = zcodeWakatime.resolveWakatimeCli({
    env: { PATH: pathDir },
    platform: "linux",
  });
  assert.equal(pathResult.command, pathCli);
  assert.equal(pathResult.source, "PATH");

  const homeDir = tempDir("home");
  const platformCli = path.join(homeDir, ".wakatime", "wakatime-cli-darwin-arm64");
  writeExecutable(platformCli, "#!/bin/sh\nexit 0\n");
  const platformResult = zcodeWakatime.resolveWakatimeCli({
    env: { PATH: "" },
    homeDir,
    platform: "darwin",
    arch: "arm64",
  });
  assert.equal(platformResult.command, platformCli);
  assert.equal(platformResult.source, "home-platform");
});

test("candidate args use direct app heartbeat shape", () => {
  const candidates = zcodeWakatime.buildCandidates(
    { cwd: "/tmp/sample-project" },
    {
      env: { ZCODE_APP_VERSION: "3.1.8" },
      wakatimeCli: { command: "/bin/wakatime-cli", source: "test", found: true },
    },
  );
  const direct = candidates.find((candidate) => candidate.kind === "direct-ai-coding-heartbeat");

  assert.deepEqual(direct.args, [
    "--entity",
    "ZCode",
    "--entity-type",
    "app",
    "--category",
    "ai coding",
    "--plugin",
    "zcode/3.1.8 zcode-wakatime/0.1.0",
    "--project-folder",
    "/tmp/sample-project",
    "--alternate-project",
    "sample-project",
  ]);
});

test("logs do not include env secrets or raw response previews", async () => {
  const secret = "test-secret-that-must-not-be-logged";
  const result = await runCli({
    args: ["--mode", "dry-run"],
    input: JSON.stringify({
      hookEventName: "Stop",
      cwd: "/tmp/project-a",
      responsePreview: secret,
    }),
    env: { WAKATIME_CLI: "/usr/bin/true" },
  });

  assert.equal(result.code, 0);
  assert.equal(result.logText.includes(secret), false);
  assert.equal(result.records[0].responsePreviewBytes, Buffer.byteLength(secret));
  // Without debug, no raw payload or CLI output is captured.
  assert.equal(result.records[0].rawPayload, undefined);
  assert.equal(result.records[0].cliStdout, undefined);
  assert.equal(result.records[0].cliStderr, undefined);
});

test("debug is off by default and does not leak the raw payload", () => {
  assert.equal(zcodeWakatime.isDebugEnv({}), false);
  assert.equal(zcodeWakatime.isDebugEnv({ ZCODE_WAKATIME_DEBUG: "" }), false);
  assert.equal(zcodeWakatime.isDebugEnv({ ZCODE_WAKATIME_DEBUG: "0" }), false);
  assert.equal(zcodeWakatime.isDebugEnv({ ZCODE_WAKATIME_DEBUG: "false" }), false);

  const record = zcodeWakatime.buildLogRecord({
    mode: "dry-run",
    parseResult: { value: { hookEventName: "Stop", responsePreview: "secret" }, error: null },
    input: { hookEventName: "Stop", responsePreview: "secret" },
    event: "Stop",
    candidates: [],
    executed: undefined,
    debug: false,
  });
  assert.equal(record.rawPayload, undefined);
  assert.equal(record.cliStdout, undefined);
});

test("debug on captures raw payload and CLI stdout/stderr", async () => {
  const dir = tempDir("debug");
  const fakeCli = path.join(dir, "wakatime-cli");
  writeExecutable(
    fakeCli,
    "#!/bin/sh\necho 'wakatime-stdout-marker'\necho 'wakatime-stderr-marker' 1>&2\nexit 0\n",
  );

  const result = await runCli({
    args: ["--mode", "send"],
    input: JSON.stringify({
      hookEventName: "Stop",
      cwd: dir,
      sessionId: "debug-session",
      responsePreview: "debug-preview-text",
    }),
    env: { WAKATIME_CLI: fakeCli, ZCODE_WAKATIME_DEBUG: "1" },
  });

  assert.equal(result.code, 0);
  assert.equal(zcodeWakatime.isDebugEnv({ ZCODE_WAKATIME_DEBUG: "1" }), true);

  const record = result.records[0];
  // raw payload is captured in full.
  assert.deepEqual(record.rawPayload, {
    hookEventName: "Stop",
    cwd: dir,
    sessionId: "debug-session",
    responsePreview: "debug-preview-text",
  });
  // CLI stdout/stderr are surfaced and lifted out of executed.result.
  assert.equal(record.cliStdout.includes("wakatime-stdout-marker"), true);
  assert.equal(record.cliStderr.includes("wakatime-stderr-marker"), true);
  assert.equal(record.executed.result.stdout, undefined);
  assert.equal(record.executed.result.stderr, undefined);
  // --verbose is added to candidates when debugging.
  assert.equal(record.candidates.some((c) => c.args.includes("--verbose")), true);
});

test("note generation covers no-candidate send mode", () => {
  assert.equal(
    zcodeWakatime.buildNote({
      mode: "send",
      event: "Stop",
      candidates: [],
      executed: undefined,
      parseError: null,
    }),
    "No WakaTime candidates were built; no wakatime-cli command was executed.",
  );
});

test("install and uninstall preserve unrelated config and stay idempotent", () => {
  const unrelatedHook = { type: "process", command: "/bin/echo", args: ["keep"] };
  const existing = {
    plugins: { enabled: true },
    mcpServers: { sample: { command: "node" } },
    hooks: {
      enabled: true,
      events: {
        Stop: [{ hooks: [unrelatedHook] }],
      },
    },
  };
  const hook = zcodeWakatime.buildHook({
    scriptPath: "/opt/zcode-wakatime/bin/zcode-wakatime.js",
    nodePath: process.execPath,
  });

  const once = zcodeWakatime.installHookConfig(existing, hook).config;
  const twice = zcodeWakatime.installHookConfig(once, hook).config;
  const allHooks = twice.hooks.events.Stop.flatMap((entry) => entry.hooks || []);
  const ours = allHooks.filter(zcodeWakatime.isZcodeWakatimeHook);

  assert.deepEqual(twice.plugins, existing.plugins);
  assert.deepEqual(twice.mcpServers, existing.mcpServers);
  assert.equal(allHooks.some((installedHook) => installedHook.command === "/bin/echo"), true);
  assert.equal(ours.length, 1);

  const uninstalled = zcodeWakatime.removeZcodeWakatimeHooks(twice);
  const remainingHooks = uninstalled.config.hooks.events.Stop.flatMap((entry) => entry.hooks || []);
  assert.equal(uninstalled.removed, 1);
  assert.deepEqual(remainingHooks, [unrelatedHook]);
});

test("end-to-end: install writes config, installed hook spawns and records an audit entry", async () => {
  const dir = tempDir("e2e");
  const configPath = path.join(dir, "config.json");
  const logPath = path.join(dir, "audit.jsonl");
  const fakeCli = writeFakeCli(dir, 0);

  // 1. Run the real installer against a temp config in send mode.
  const installResult = await runCli({
    args: ["--install", "--config", configPath, "--mode", "send"],
    input: "",
    env: { ZCODE_WAKATIME_LOG: logPath, WAKATIME_CLI: fakeCli },
  });

  assert.equal(installResult.code, 0, `install exited ${installResult.code}: ${installResult.stderr}`);
  const installJson = readInstallJson(installResult.stdout);
  assert.equal(installJson.ok, true);
  assert.equal(installJson.changed, true);

  // 2. The config file must exist and contain exactly one zcode-wakatime hook.
  const config = JSON.parse(fs.readFileSync(configPath, "utf8"));
  const stopHooks = config.hooks.events.Stop.flatMap((entry) => entry.hooks || []);
  const ourHooks = stopHooks.filter(zcodeWakatime.isZcodeWakatimeHook);
  assert.equal(ourHooks.length, 1, "expected exactly one zcode-wakatime hook after install");
  const installedHook = ourHooks[0];
  assert.equal(installedHook.type, "process");
  assert.equal(installedHook.args[1], "--mode");
  assert.equal(installedHook.args[2], "send");

  // 3. Spawn the installed hook exactly as ZCode would: command + args from the config.
  const payload = {
    hookEventName: "Stop",
    cwd: dir,
    sessionId: "e2e-session",
    traceId: "e2e-trace",
    turnId: "e2e-turn",
    toolCallCount: 1,
    responsePreview: "e2e-ok",
  };

  const hookResult = await new Promise((resolve, reject) => {
    const child = spawn(installedHook.command, installedHook.args, {
      env: {
        ...process.env,
        WAKATIME_CLI: fakeCli,
        ZCODE_WAKATIME_LOG: logPath,
      },
      stdio: ["pipe", "pipe", "pipe"],
      shell: false,
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });
    child.on("error", reject);
    child.on("close", (code) => resolve({ code, stdout, stderr }));
    child.stdin.end(JSON.stringify(payload));
  });

  assert.equal(hookResult.code, 0, `hook exited ${hookResult.code}: ${hookResult.stderr}`);

  // 4. The audit log must contain the execution record from the installed hook.
  const records = fs
    .readFileSync(logPath, "utf8")
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line));
  const executionRecord = records.find((record) => record.event === "Stop" && record.executed);
  assert.ok(executionRecord, "expected an execution audit record for the Stop event");
  assert.equal(executionRecord.mode, "send");
  assert.equal(executionRecord.executed.kind, "direct-ai-coding-heartbeat");
  assert.equal(executionRecord.executed.result.ok, true);
  assert.equal(executionRecord.executed.result.exitCode, 0);
});

test("end-to-end: uninstall removes the hook and leaves unrelated config intact", async () => {
  const dir = tempDir("e2e-uninstall");
  const configPath = path.join(dir, "config.json");
  const unrelatedHook = { type: "process", command: "/bin/echo", args: ["keep"] };
  fs.writeFileSync(
    configPath,
    JSON.stringify(
      {
        unrelated: "preserve",
        hooks: { enabled: true, events: { Stop: [{ hooks: [unrelatedHook] }] } },
      },
      null,
      2,
    ),
    "utf8",
  );

  // Install, then uninstall.
  await runCli({ args: ["--install", "--config", configPath, "--mode", "send"], input: "" });
  const uninstallResult = await runCli({ args: ["--uninstall", "--config", configPath], input: "" });

  assert.equal(uninstallResult.code, 0);
  const uninstallJson = readInstallJson(uninstallResult.stdout);
  assert.equal(uninstallJson.ok, true);
  assert.equal(uninstallJson.changed, true);
  assert.equal(uninstallJson.removedHooks, 1);

  const config = JSON.parse(fs.readFileSync(configPath, "utf8"));
  const stopHooks = config.hooks.events.Stop.flatMap((entry) => entry.hooks || []);
  const ourHooks = stopHooks.filter(zcodeWakatime.isZcodeWakatimeHook);
  assert.equal(ourHooks.length, 0, "zcode-wakatime hook should be removed");
  assert.equal(config.unrelated, "preserve", "unrelated top-level config must survive");
  assert.equal(
    stopHooks.some((hook) => hook.command === "/bin/echo"),
    true,
    "unrelated hook must survive",
  );
});

test("plugin Stop hook runs in the background so the turn does not wait for wakatime-cli", () => {
  // wakatime-cli heartbeats took a median of ~5 s (p90 12 s, the send timeout); a foreground
  // Stop hook held every ZCode turn open for that long.
  const manifest = JSON.parse(
    fs.readFileSync(path.join(__dirname, "..", "hooks", "hooks.json"), "utf8"),
  );
  const stopHooks = manifest.hooks.Stop.flatMap((entry) => entry.hooks || []);
  assert.equal(stopHooks.length, 1);
  // ZCode (Node and Rust) honors `async` on command hooks only.
  assert.equal(stopHooks[0].type, "command");
  assert.equal(stopHooks[0].async, true);
});
