#!/usr/bin/env bun
import {
  accessSync,
  closeSync,
  constants,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  statSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { parseArgs, ArgParseError, HELP_TEXT, type ParsedArgs } from "./args";
import { resolveConfigRoot, type ConfigRoot } from "../../app/server/src/core/config-root";
import { createApp } from "../../app/server/src/index";
import {
  clearLock,
  isProcessAlive,
  lockFilePath,
  logFilePath,
  readExistingLock,
  writeLock,
  type InstanceLock,
} from "./single-instance";
import packageJson from "../../package.json";
import { loadWebAssets, WebBundleError } from "./web-assets";

const VERSION = packageJson.version;
const DEFAULT_PORT = 43117;
const RUNTIME_DIR = join(tmpdir(), "ccstack");

export interface CliOptions {
  /** Build seam: the compiled entry point supplies Bun-embedded Vite assets. */
  webAssets?: ReadonlyMap<string, Blob>;
}

interface RuntimeContext {
  configRoot: ConfigRoot;
  lockPath: string;
  logPath: string;
}

type InstanceState =
  | { kind: "missing" }
  | { kind: "stale"; lock: InstanceLock }
  | { kind: "unresponsive"; lock: InstanceLock; url: string }
  | { kind: "healthy"; lock: InstanceLock; url: string };

export async function main(argv: string[], options: CliOptions = {}) {
  let args: ParsedArgs;
  try {
    args = parseArgs(argv);
  } catch (error) {
    if (error instanceof ArgParseError) {
      console.error(error.message);
      console.error(HELP_TEXT);
      process.exitCode = 1;
      return;
    }
    throw error;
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
  const context: RuntimeContext = {
    configRoot,
    lockPath: lockFilePath(configRoot.path, RUNTIME_DIR),
    logPath: logFilePath(configRoot.path, RUNTIME_DIR),
  };

  try {
    switch (args.command) {
      case "start":
        await startBackground(args, context);
        return;
      case "serve":
        await serveForeground(args, context, options);
        return;
      case "status":
        await printStatus(context, args.json);
        return;
      case "stop":
        await stopService(context, args.json);
        return;
      case "doctor":
        await runDoctor(context, options, args.json);
        return;
    }
  } catch (error) {
    console.error(cliErrorMessage(error));
    process.exitCode = 1;
  }
}

async function startBackground(args: ParsedArgs, context: RuntimeContext): Promise<void> {
  const existing = await inspectInstance(context);
  if (existing.kind === "healthy") {
    console.log(`ccstack is already running at ${existing.url}`);
    if (!args.noOpen) await openBrowser(existing.url);
    return;
  }
  if (existing.kind === "unresponsive") {
    throw new Error(
      `A process is using ccstack's runtime lock but did not pass its health check (pid ${existing.lock.pid}).\n` +
      `Inspect ${context.logPath} or stop that process before retrying.`,
    );
  }
  if (existing.kind === "stale") clearLock(context.lockPath);

  mkdirSync(dirname(context.logPath), { recursive: true });
  const logDescriptor = openSync(context.logPath, "a", 0o600);
  const childArgs = [
    "__serve",
    ...(args.claudeDir ? ["--claude-dir", args.claudeDir] : []),
    "--port",
    String(args.port ?? DEFAULT_PORT),
  ];

  try {
    const child = Bun.spawn(cliInvocation(childArgs), {
      cwd: process.cwd(),
      env: process.env,
      stdin: "ignore",
      stdout: logDescriptor,
      stderr: logDescriptor,
      detached: true,
    });
    child.unref();
  } finally {
    closeSync(logDescriptor);
  }

  const ready = await waitForHealthyInstance(context);
  console.log(`ccstack is ready at ${ready.url}`);
  console.log(`Config: ${context.configRoot.path}`);
  if (!args.noOpen) await openBrowser(ready.url);
}

async function serveForeground(
  args: ParsedArgs,
  context: RuntimeContext,
  options: CliOptions,
): Promise<void> {
  const existing = await inspectInstance(context);
  if (existing.kind === "healthy") {
    console.log(`ccstack is already running at ${existing.url}`);
    if (!args.noOpen && !args.internalServe) await openBrowser(existing.url);
    return;
  }
  if (existing.kind === "unresponsive") {
    throw new Error(
      `Refusing to replace an unresponsive ccstack process with pid ${existing.lock.pid}.`,
    );
  }
  if (existing.kind === "stale") clearLock(context.lockPath);

  const webAssets = resolveWebAssets(options);
  const port = args.port ?? DEFAULT_PORT;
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
      hostname: "127.0.0.1",
      idleTimeout: 255,
    });
  } catch (error) {
    throw new Error(
      `Could not start ccstack on http://127.0.0.1:${port}: ${cliErrorMessage(error)}`,
      { cause: error },
    );
  }

  const boundPort = server.port ?? port;
  const url = `http://127.0.0.1:${boundPort}`;
  writeLock(context.lockPath, { port: boundPort, pid: process.pid });

  let shuttingDown = false;
  const cleanup = () => clearLock(context.lockPath);
  const shutdown = () => {
    if (shuttingDown) return;
    shuttingDown = true;
    server.stop(true);
    cleanup();
    process.exit(0);
  };
  process.once("exit", cleanup);
  process.once("SIGINT", shutdown);
  process.once("SIGTERM", shutdown);

  console.log(`ccstack ${VERSION}`);
  console.log(`  UI      ${url}`);
  console.log(`  Config  ${context.configRoot.path} (${context.configRoot.source})`);
  console.log(`  Mode    ${args.internalServe ? "background" : "foreground"}`);
  if (!args.internalServe) {
    console.log("  Stop    Ctrl+C");
    if (!args.noOpen) await openBrowser(url);
  }
}

async function printStatus(context: RuntimeContext, json: boolean): Promise<void> {
  const state = await inspectInstance(context);
  const running = state.kind === "healthy";
  const report = {
    running,
    healthy: running,
    url: state.kind === "healthy" || state.kind === "unresponsive" ? state.url : null,
    pid: state.kind === "missing" ? null : state.lock.pid,
    configRoot: context.configRoot.path,
  };

  if (json) {
    console.log(JSON.stringify(report));
    return;
  }
  if (state.kind === "healthy") {
    console.log(`ccstack is running at ${state.url} (pid ${state.lock.pid}).`);
  } else if (state.kind === "unresponsive") {
    console.log(`ccstack has an unresponsive runtime at ${state.url} (pid ${state.lock.pid}).`);
    process.exitCode = 1;
  } else {
    console.log("ccstack is not running for this configuration root.");
  }
}

async function stopService(context: RuntimeContext, json: boolean): Promise<void> {
  const state = await inspectInstance(context);
  if (state.kind === "missing" || state.kind === "stale") {
    if (state.kind === "stale") clearLock(context.lockPath);
    if (json) console.log(JSON.stringify({ stopped: false }));
    else console.log("ccstack is not running for this configuration root.");
    return;
  }
  if (state.kind === "unresponsive") {
    throw new Error(
      `Refusing to signal pid ${state.lock.pid} because it did not pass ccstack's health check.`,
    );
  }

  process.kill(state.lock.pid, "SIGTERM");
  const deadline = Date.now() + 5_000;
  while (Date.now() < deadline && isProcessAlive(state.lock.pid)) {
    await Bun.sleep(80);
  }
  if (isProcessAlive(state.lock.pid)) {
    throw new Error(`ccstack pid ${state.lock.pid} did not stop cleanly.`);
  }
  clearLock(context.lockPath);
  if (json) console.log(JSON.stringify({ stopped: true }));
  else console.log("ccstack stopped.");
}

async function runDoctor(
  context: RuntimeContext,
  options: CliOptions,
  json: boolean,
): Promise<void> {
  let webAssetCount = 0;
  let webBundleError: string | null = null;
  try {
    webAssetCount = resolveWebAssets(options).size;
  } catch (error) {
    webBundleError = cliErrorMessage(error);
  }

  const configExists = existsSync(context.configRoot.path);
  let configDirectory = false;
  if (configExists) {
    try {
      configDirectory = statSync(context.configRoot.path).isDirectory();
    } catch {
      configDirectory = false;
    }
  }
  let configWritable = false;
  if (configDirectory) {
    try {
      accessSync(context.configRoot.path, constants.R_OK | constants.W_OK);
      configWritable = true;
    } catch {
      configWritable = false;
    }
  }
  const service = await inspectInstance(context);
  const report = {
    ok: webBundleError === null && (!configExists || configDirectory),
    configRoot: {
      path: context.configRoot.path,
      source: context.configRoot.source,
      exists: configExists,
      directory: configDirectory,
      writable: configWritable,
    },
    webBundle: {
      ready: webBundleError === null,
      assetCount: webAssetCount,
      error: webBundleError,
    },
    claudeCli: {
      available: Bun.which("claude") !== null,
      path: Bun.which("claude"),
    },
    service: {
      state: service.kind,
      url: service.kind === "healthy" || service.kind === "unresponsive" ? service.url : null,
      pid: service.kind === "missing" ? null : service.lock.pid,
    },
  };

  if (json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(`Config root: ${configExists ? (configDirectory ? "ready" : "not a directory") : "not created yet"}`);
    console.log(`Web bundle: ${webBundleError ?? `${webAssetCount} assets ready`}`);
    console.log(`Claude CLI: ${report.claudeCli.available ? report.claudeCli.path : "not found"}`);
    console.log(`Service: ${service.kind}`);
  }
  if (!report.ok) process.exitCode = 1;
}

async function inspectInstance(context: RuntimeContext): Promise<InstanceState> {
  const lock = readExistingLock(context.lockPath);
  if (!lock) return { kind: "missing" };
  if (!isProcessAlive(lock.pid)) return { kind: "stale", lock };

  const url = `http://127.0.0.1:${lock.port}`;
  try {
    const response = await fetch(`${url}/api/health`, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(1_200),
    });
    if (!response.ok) return { kind: "unresponsive", lock, url };
    const value = await response.json() as Record<string, unknown>;
    if (
      value.service === "ccstack" &&
      value.status === "ok" &&
      value.configRoot === context.configRoot.path
    ) {
      return { kind: "healthy", lock, url };
    }
  } catch {
    // A live pid with no matching health endpoint is not safe to signal or replace.
  }
  return { kind: "unresponsive", lock, url };
}

async function waitForHealthyInstance(context: RuntimeContext): Promise<Extract<InstanceState, { kind: "healthy" }>> {
  const deadline = Date.now() + 12_000;
  while (Date.now() < deadline) {
    const state = await inspectInstance(context);
    if (state.kind === "healthy") return state;
    await Bun.sleep(100);
  }

  let detail = "";
  try {
    detail = readFileSync(context.logPath, "utf8").trim().split("\n").slice(-6).join("\n");
  } catch {
    // The child may have failed before opening the log.
  }
  throw new Error(`ccstack did not become ready.${detail ? `\n${detail}` : ""}`);
}

function cliInvocation(args: string[]): string[] {
  const main = Bun.main;
  // Standalone Bun executables repeat their executable path at argv[1]. Source-mode
  // invocations instead put the TypeScript entry there and need the Bun runtime first.
  const compiled = process.argv[1] === process.execPath || main.includes("$bunfs/");
  return compiled
    ? [process.execPath, ...args]
    : [process.execPath, main, ...args];
}

function resolveWebAssets(options: CliOptions): ReadonlyMap<string, Blob> {
  return options.webAssets
    ?? loadWebAssets(join(import.meta.dir, "../../app/server/dist-web"));
}

async function openBrowser(url: string): Promise<void> {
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
