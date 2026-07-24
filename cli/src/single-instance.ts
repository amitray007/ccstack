import { existsSync, readFileSync, writeFileSync, unlinkSync, mkdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { join, dirname } from "node:path";

/**
 * Single-instance check on a stable port (D8): a second invocation focuses the running
 * instance rather than starting a rival server. The lock file lives next to the config
 * root's ccstack cache dir, keyed by config-root path so two different --claude-dir runs
 * do not collide with each other.
 */
export interface InstanceLock {
  port: number;
  pid: number;
}

export function lockFilePath(configRootPath: string, cacheDir: string): string {
  return join(cacheDir, `ccstack-${runtimeKey(configRootPath)}.lock`);
}

export function logFilePath(configRootPath: string, cacheDir: string): string {
  return join(cacheDir, `ccstack-${runtimeKey(configRootPath)}.log`);
}

export function readExistingLock(path: string): InstanceLock | undefined {
  if (!existsSync(path)) return undefined;
  try {
    const raw = JSON.parse(readFileSync(path, "utf8")) as Partial<InstanceLock>;
    if (typeof raw.port === "number" && typeof raw.pid === "number") {
      return { port: raw.port, pid: raw.pid };
    }
    return undefined;
  } catch {
    return undefined;
  }
}

/** True if a process with this pid is alive (best-effort; used to detect stale locks). */
export function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

export function writeLock(path: string, lock: InstanceLock): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(lock), "utf8");
}

export function clearLock(path: string): void {
  try {
    unlinkSync(path);
  } catch {
    // already gone — fine
  }
}

function runtimeKey(configRootPath: string): string {
  return createHash("sha256").update(configRootPath).digest("hex").slice(0, 16);
}
