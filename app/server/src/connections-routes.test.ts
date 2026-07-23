import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { CustomConnectionInstallRunner } from "./core/custom-connections";
import { createApp } from "./index";

let root = "";
let userDir = "";

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "ccstack-connections-http-"));
  userDir = join(root, ".claude");
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

function monitorOperation() {
  return {
    kind: "monitor" as const,
    mode: "create" as const,
    scope: "user" as const,
    definition: {
      name: "ci-watch",
      command: "watch-ci",
      description: "Reports CI state",
      when: "always" as const,
    },
  };
}

describe("custom connection authoring over HTTP", () => {
  test("previews without writes, then applies the exact reviewed plugin before invoking Claude", async () => {
    let observedFilesExist = false;
    const runner: CustomConnectionInstallRunner = async (plan) => {
      observedFilesExist = plan.diff.files.every((file) => existsSync(file.path));
      return { exitCode: 0, stdout: "installed", stderr: "", cleanupSucceeded: true };
    };
    const app = createApp({
      port: 0,
      claudeDirOverride: userDir,
      serveWebAssets: false,
      runCustomConnectionInstall: runner,
    });

    const previewResponse = await app.request("/api/connections/custom/preview", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ operation: monitorOperation() }),
    });
    expect(previewResponse.status).toBe(200);
    const preview = await previewResponse.json() as {
      operation: unknown;
      fingerprint: string;
      diff: { files: Array<{ path: string }> };
    };
    expect(preview.diff.files.every((file) => !existsSync(file.path))).toBe(true);

    const applyResponse = await app.request("/api/connections/custom/apply", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        operation: preview.operation,
        fingerprint: preview.fingerprint,
      }),
    });

    expect(applyResponse.status).toBe(200);
    expect(observedFilesExist).toBe(true);
    expect(preview.diff.files.every((file) => existsSync(file.path))).toBe(true);
  });

  test("rejects a stale review before writing or invoking Claude", async () => {
    let invoked = false;
    const app = createApp({
      port: 0,
      claudeDirOverride: userDir,
      serveWebAssets: false,
      runCustomConnectionInstall: async () => {
        invoked = true;
        return { exitCode: 0, stdout: "", stderr: "", cleanupSucceeded: true };
      },
    });
    const previewResponse = await app.request("/api/connections/custom/preview", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ operation: monitorOperation() }),
    });
    const preview = await previewResponse.json() as {
      operation: unknown;
      fingerprint: string;
      diff: { files: Array<{ path: string }> };
    };
    const applyResponse = await app.request("/api/connections/custom/apply", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        operation: preview.operation,
        fingerprint: `${preview.fingerprint}-stale`,
      }),
    });

    expect(applyResponse.status).toBe(409);
    expect(invoked).toBe(false);
    expect(preview.diff.files.every((file) => !existsSync(file.path))).toBe(true);
  });

  test("rolls authored files back when the Claude plugin command throws", async () => {
    const app = createApp({
      port: 0,
      claudeDirOverride: userDir,
      serveWebAssets: false,
      runCustomConnectionInstall: async () => {
        throw new Error("Claude executable unavailable");
      },
    });
    const previewResponse = await app.request("/api/connections/custom/preview", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ operation: monitorOperation() }),
    });
    const preview = await previewResponse.json() as {
      operation: unknown;
      fingerprint: string;
      diff: { files: Array<{ path: string }> };
    };
    const response = await app.request("/api/connections/custom/apply", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        operation: preview.operation,
        fingerprint: preview.fingerprint,
      }),
    });

    expect(response.status).toBe(502);
    expect(await response.json()).toMatchObject({ error: "Claude executable unavailable" });
    expect(preview.diff.files.every((file) => !existsSync(file.path))).toBe(true);
  });
});
