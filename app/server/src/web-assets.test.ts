import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "./index";

let userDir: string | undefined;

afterEach(() => {
  if (userDir) rmSync(userDir, { recursive: true, force: true });
  userDir = undefined;
});

describe("production web assets", () => {
  test("serves embedded assets and the app shell without swallowing missing files", async () => {
    userDir = mkdtempSync(join(tmpdir(), "ccstack-web-assets-"));
    const webAssets = new Map<string, Blob>([
      ["/index.html", new Blob(["<main>ccstack</main>"], { type: "text/html" })],
      ["/assets/app.js", new Blob(["console.log('ccstack')"], { type: "text/javascript" })],
    ]);
    const app = createApp({
      port: 0,
      claudeDirOverride: userDir,
      webAssets,
    });

    const root = await app.request("/");
    expect(root.status).toBe(200);
    expect(await root.text()).toBe("<main>ccstack</main>");
    expect(root.headers.get("cache-control")).toBe("no-cache");

    const clientRoute = await app.request("/skills");
    expect(clientRoute.status).toBe(200);
    expect(await clientRoute.text()).toBe("<main>ccstack</main>");

    const asset = await app.request("/assets/app.js");
    expect(asset.status).toBe(200);
    expect(asset.headers.get("content-type")).toContain("text/javascript");
    expect(asset.headers.get("cache-control")).toBe(
      "public, max-age=31536000, immutable",
    );

    expect((await app.request("/assets/missing.js")).status).toBe(404);
    expect((await app.request("/api/missing")).status).toBe(404);
  });

  test("exposes a health check before the app-shell fallback", async () => {
    userDir = mkdtempSync(join(tmpdir(), "ccstack-health-"));
    const app = createApp({
      port: 0,
      claudeDirOverride: userDir,
      webAssets: new Map([
        ["/index.html", new Blob(["app"], { type: "text/html" })],
      ]),
    });

    const response = await app.request("/api/health");
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      status: "ok",
      service: "ccstack",
      configRoot: userDir,
    });
  });
});
