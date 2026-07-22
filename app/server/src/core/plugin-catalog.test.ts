import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { listCatalogPlugins } from "./plugin-catalog";

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe("registered plugin catalog", () => {
  test("joins marketplace entries with install scopes without scanning unknown folders", () => {
    const root = mkdtempSync(join(tmpdir(), "ccstack-catalog-"));
    roots.push(root);
    const userDir = join(root, ".claude");
    const marketplaceDir = join(userDir, "plugins", "marketplaces", "fixture");
    mkdirSync(join(marketplaceDir, ".claude-plugin"), { recursive: true });
    mkdirSync(join(userDir, "plugins"), { recursive: true });
    writeFileSync(join(userDir, "plugins", "known_marketplaces.json"), JSON.stringify({
      fixture: {
        source: { source: "github", repo: "example/plugins" },
        installLocation: marketplaceDir,
        lastUpdated: "2026-07-22T00:00:00Z",
      },
    }));
    writeFileSync(join(marketplaceDir, ".claude-plugin", "marketplace.json"), JSON.stringify({
      name: "fixture",
      plugins: [{
        name: "tool",
        displayName: "Fixture Tool",
        description: "Useful fixture",
        category: "development",
        version: "1.2.3",
        source: "./tool",
      }],
    }));
    writeFileSync(join(userDir, "plugins", "installed_plugins.json"), JSON.stringify({
      version: 2,
      plugins: {
        "tool@fixture": [{
          scope: "project",
          projectPath: "/projects/alpha",
          installPath: "/cache/tool/1.2.3",
          version: "1.2.3",
        }],
      },
    }));

    expect(listCatalogPlugins(userDir)).toEqual([{
      id: "tool@fixture",
      name: "tool",
      marketplace: "fixture",
      marketplaceSource: "github: example/plugins",
      marketplaceLastUpdated: "2026-07-22T00:00:00Z",
      displayName: "Fixture Tool",
      description: "Useful fixture",
      version: "1.2.3",
      category: "development",
      author: undefined,
      homepage: undefined,
      installedScopes: [{ scope: "project", projectPath: "/projects/alpha" }],
    }]);
  });
});
