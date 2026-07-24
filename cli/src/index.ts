#!/usr/bin/env bun
import { parseArgs, ArgParseError, HELP_TEXT } from "./args";
import { resolveConfigRoot } from "../../app/server/src/core/config-root";
import { createApp } from "../../app/server/src/index";
import { lockFilePath, readExistingLock, isProcessAlive, writeLock, clearLock } from "./single-instance";
import { join } from "node:path";
import { tmpdir } from "node:os";
import packageJson from "../../package.json";
import { loadWebAssets, WebBundleError } from "./web-assets";

const VERSION = packageJson.version;

export interface CliOptions {
  /** Build seam: the compiled entry point supplies Bun-embedded Vite assets. */
  webAssets?: ReadonlyMap<string, Blob>;
}

export async function main(argv: string[], options: CliOptions = {}) {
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

  let webAssets: ReadonlyMap<string, Blob>;
  try {
    webAssets = options.webAssets
      ?? loadWebAssets(join(import.meta.dir, "../../app/server/dist-web"));
  } catch (error) {
    console.error(cliErrorMessage(error));
    process.exitCode = 1;
    return;
  }

  const app = createApp({
    port,
    claudeDirOverride: args.claudeDir,
    webAssets,
  });

  let server: ReturnType<typeof Bun.serve>;
  try {
    server = Bun.serve({
      fetch: app.fetch,
      port,
      hostname: "127.0.0.1", // localhost-only, never bind 0.0.0.0
      // A native folder chooser can reasonably stay open longer than Bun's 10s default.
      idleTimeout: 255,
    });
  } catch (error) {
    console.error(
      `Could not start ccstack on http://127.0.0.1:${port}: ${cliErrorMessage(error)}`,
    );
    process.exitCode = 1;
    return;
  }

  // The lock is written only after the socket exists, so a failed bind never leaves a
  // plausible-looking instance behind.
  const boundPort = server.port ?? port;
  writeLock(lockPath, { port: boundPort, pid: process.pid });

  const cleanup = () => clearLock(lockPath);
  const shutdown = () => {
    server.stop(true);
    cleanup();
    process.exit(0);
  };
  process.once("exit", cleanup);
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);

  const url = `http://127.0.0.1:${boundPort}`;
  console.log(`ccstack ${VERSION}`);
  console.log(`  UI      ${url}`);
  console.log(`  Config  ${configRoot.path} (${configRoot.source})`);
  console.log("  Stop    Ctrl+C");
  if (!args.noOpen) await openBrowser(url);
}

async function openBrowser(url: string) {
  const command = process.platform === "darwin"
    ? ["open", url]
    : process.platform === "win32"
      ? ["cmd", "/c", "start", "", url]
      : ["xdg-open", url];
  try {
    const child = Bun.spawn(command, { stdout: "ignore", stderr: "ignore" });
    if (await child.exited === 0) return;
  } catch {
    // Fall through to the copyable URL below.
  }
  console.log(`Open ${url} in your browser.`);
}

function cliErrorMessage(error: unknown): string {
  if (error instanceof WebBundleError || error instanceof Error) return error.message;
  return String(error);
}

if (import.meta.main) {
  await main(process.argv.slice(2));
}
