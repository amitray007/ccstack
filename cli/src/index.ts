#!/usr/bin/env bun
import { parseArgs, ArgParseError, HELP_TEXT } from "./args";
import { resolveConfigRoot } from "../../app/server/src/core/config-root";
import { createApp } from "../../app/server/src/index";
import { lockFilePath, readExistingLock, isProcessAlive, writeLock, clearLock } from "./single-instance";
import { join } from "node:path";
import { tmpdir } from "node:os";

const VERSION = "0.1.0";

async function main(argv: string[]) {
  let args;
  try {
    args = parseArgs(argv);
  } catch (err) {
    if (err instanceof ArgParseError) {
      console.error(err.message);
      console.error(HELP_TEXT);
      process.exitCode = 1;
      return;
    }
    throw err;
  }

  if (args.help) {
    console.log(HELP_TEXT);
    return;
  }
  if (args.version) {
    console.log(VERSION);
    return;
  }

  const configRoot = resolveConfigRoot({ cliFlag: args.claudeDir });
  const port = args.port ?? 43117; // stable default port for single-instance detection

  // cache dir for the lock file is deliberately NOT under the config root (that would put
  // ccstack's own runtime state inside the surface it's inspecting) — use os tmpdir instead.
  const lockPath = lockFilePath(configRoot.path, join(tmpdir(), "ccstack"));
  const existing = readExistingLock(lockPath);
  if (existing && isProcessAlive(existing.pid)) {
    console.log(`ccstack is already running on port ${existing.port} for this config root.`);
    if (!args.noOpen) await openBrowser(`http://localhost:${existing.port}`);
    return;
  }
  if (existing) clearLock(lockPath); // stale lock from a dead process

  const app = createApp({ port, claudeDirOverride: args.claudeDir });
  writeLock(lockPath, { port, pid: process.pid });

  const server = Bun.serve({
    fetch: app.fetch,
    port,
    hostname: "127.0.0.1", // localhost-only, never bind 0.0.0.0
    // A native folder chooser can reasonably stay open longer than Bun's 10s default.
    idleTimeout: 255,
  });

  process.on("exit", () => clearLock(lockPath));
  process.on("SIGINT", () => {
    clearLock(lockPath);
    process.exit(0);
  });
  process.on("SIGTERM", () => {
    clearLock(lockPath);
    process.exit(0);
  });

  console.log(`ccstack serving ${configRoot.path} (${configRoot.source}) on http://${server.hostname}:${server.port}`);
  if (!args.noOpen) await openBrowser(`http://localhost:${port}`);
}

async function openBrowser(url: string) {
  const platform = process.platform;
  const cmd = platform === "darwin" ? "open" : platform === "win32" ? "start" : "xdg-open";
  try {
    Bun.spawn([cmd, url], { stdout: "ignore", stderr: "ignore" });
  } catch {
    console.log(`Open ${url} in your browser.`);
  }
}

if (import.meta.main) {
  await main(process.argv.slice(2));
}
