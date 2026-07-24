import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  clearLock,
  lockFilePath,
  logFilePath,
  readExistingLock,
  writeLock,
} from "./single-instance";

let root: string | undefined;

afterEach(() => {
  if (root) rmSync(root, { recursive: true, force: true });
  root = undefined;
});

describe("single-instance runtime files", () => {
  test("uses bounded, stable, config-specific paths", () => {
    root = mkdtempSync(join(tmpdir(), "ccstack-runtime-"));
    const first = lockFilePath("/fixture/one", root);
    const repeated = lockFilePath("/fixture/one", root);
    const second = lockFilePath("/fixture/two", root);

    expect(first).toBe(repeated);
    expect(first).not.toBe(second);
    expect(first.length).toBeLessThan(root.length + 40);
    expect(logFilePath("/fixture/one", root)).toEndWith(".log");
  });

  test("round-trips and clears a lock", () => {
    root = mkdtempSync(join(tmpdir(), "ccstack-runtime-"));
    const path = lockFilePath("/fixture/one", root);

    writeLock(path, { pid: 1234, port: 43117 });
    expect(readExistingLock(path)).toEqual({ pid: 1234, port: 43117 });

    clearLock(path);
    expect(readExistingLock(path)).toBeUndefined();
  });
});
