import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadWebAssets, WebBundleError } from "./web-assets";

let root: string | undefined;

afterEach(() => {
  if (root) rmSync(root, { recursive: true, force: true });
  root = undefined;
});

describe("loadWebAssets", () => {
  test("maps a built directory to stable URL paths", async () => {
    root = mkdtempSync(join(tmpdir(), "ccstack-cli-assets-"));
    mkdirSync(join(root, "assets"), { recursive: true });
    writeFileSync(join(root, "index.html"), "<main>ccstack</main>");
    writeFileSync(join(root, "assets/app.js"), "export {}");

    const assets = loadWebAssets(root);

    expect([...assets.keys()]).toEqual(["/assets/app.js", "/index.html"]);
    expect(await assets.get("/index.html")!.text()).toBe("<main>ccstack</main>");
  });

  test("reports how to create a missing web bundle", () => {
    root = mkdtempSync(join(tmpdir(), "ccstack-cli-assets-missing-"));
    expect(() => loadWebAssets(root!)).toThrow(WebBundleError);
    expect(() => loadWebAssets(root!)).toThrow('Run "bun run build:web" first.');
  });
});
