#!/usr/bin/env node
// Cross-platform smoke runner for zcode-wakatime.
//
// Replaces the previous POSIX shell smoke scripts (which relied on `printf`
// and `/usr/bin/true`) so `npm run smoke:*` works on Linux, macOS, and Windows.
//
// Usage:
//   node scripts/smoke.js dry-run     # exercise the dry-run path
//   node scripts/smoke.js send        # exercise the send path against a fake CLI

"use strict";

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawn } = require("node:child_process");

const BIN = path.join(__dirname, "..", "bin", "zcode-wakatime.js");

function isWindows() {
  return os.platform() === "win32";
}

/**
 * Create a tiny fake `wakatime-cli` executable that exits 0 and echoes args.
 * On Windows it is a `.cmd` shim (no need for a real .exe), elsewhere a
 * POSIX shell script.
 */
function makeFakeCli(dir) {
  const name = isWindows() ? "wakatime-cli.cmd" : "wakatime-cli";
  const filePath = path.join(dir, name);
  if (isWindows()) {
    fs.writeFileSync(filePath, "@echo off\r\nexit /b 0\r\n", "utf8");
  } else {
    fs.writeFileSync(filePath, "#!/bin/sh\nexit 0\n", "utf8");
    fs.chmodSync(filePath, 0o755);
  }
  return filePath;
}

function run({ mode, logPath, fakeCli }) {
  const payload = {
    hookEventName: "Stop",
    cwd: process.cwd(),
    sessionId: "smoke-session",
    traceId: "smoke-trace",
    turnId: "smoke-turn",
    toolCallCount: 1,
    responsePreview: "smoke-ok",
  };

  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [BIN, "--mode", mode], {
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
    child.on("close", (code) => {
      resolve({ code, stdout, stderr });
    });
    child.stdin.end(JSON.stringify(payload));
  });
}

async function main() {
  const mode = (process.argv[2] || "").toLowerCase();
  if (mode !== "dry-run" && mode !== "send") {
    process.stderr.write("Usage: node scripts/smoke.js <dry-run|send>\n");
    process.exit(2);
  }

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "zcode-wakatime-smoke-"));
  const fakeCli = makeFakeCli(dir);
  const logPath = path.join(dir, `smoke-${mode}.jsonl`);

  const result = await run({ mode, logPath, fakeCli });

  if (result.code !== 0) {
    process.stderr.write(
      `smoke (${mode}) failed: exit ${result.code}\n${result.stderr}`,
    );
    process.exit(1);
  }

  if (!fs.existsSync(logPath)) {
    process.stderr.write(
      `smoke (${mode}) failed: audit log was not written at ${logPath}\n`,
    );
    process.exit(1);
  }

  const records = fs
    .readFileSync(logPath, "utf8")
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line));

  const record = records[records.length - 1];
  process.stdout.write(`smoke (${mode}) ok\n`);
  process.stdout.write(`  log:    ${logPath}\n`);
  process.stdout.write(`  mode:   ${record.mode}\n`);
  process.stdout.write(`  event:  ${record.event}\n`);
  if (mode === "send" && record.executed) {
    process.stdout.write(`  executed: ${record.executed.kind}\n`);
    process.stdout.write(`  cli ok:   ${record.executed.result.ok}\n`);
  }
  process.stdout.write(`  note:   ${record.note}\n`);
}

main().catch((error) => {
  process.stderr.write(`smoke crashed: ${error instanceof Error ? error.stack : String(error)}\n`);
  process.exit(1);
});
