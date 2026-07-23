import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { buildSettingsSources } from "./settings-sources";
import {
  applyMarketplaceMutation,
  listMarketplaces,
  parseMarketplaceMutationOperation,
  planMarketplaceMutation,
} from "./marketplaces";

const roots: string[] = [];

function fixture() {
  const root = mkdtempSync(join(tmpdir(), "ccstack-marketplaces-"));
  roots.push(root);
  const userDir = join(root, "user");
  const projectDir = join(root, "project");
  mkdirSync(join(userDir, "plugins", "marketplaces", "acme", ".claude-plugin"), { recursive: true });
  mkdirSync(join(projectDir, ".claude"), { recursive: true });
  writeFileSync(join(userDir, "settings.json"), JSON.stringify({
    extraKnownMarketplaces: {
      acme: { source: { source: "github", repo: "acme/plugins" } },
    },
  }, null, 2));
  writeFileSync(join(projectDir, ".claude", "settings.json"), JSON.stringify({
    extraKnownMarketplaces: {
      team: { source: { source: "git", url: "https://example.com/team.git" } },
    },
  }, null, 2));
  writeFileSync(join(userDir, "plugins", "known_marketplaces.json"), JSON.stringify({
    acme: {
      source: { source: "github", repo: "acme/plugins" },
      installLocation: join(userDir, "plugins", "marketplaces", "acme"),
      lastUpdated: "2026-07-20T00:00:00.000Z",
    },
    runtime: {
      source: { source: "github", repo: "runtime/plugins" },
      installLocation: join(userDir, "plugins", "marketplaces", "runtime"),
    },
  }, null, 2));
  writeFileSync(
    join(userDir, "plugins", "marketplaces", "acme", ".claude-plugin", "marketplace.json"),
    JSON.stringify({
      name: "acme",
      metadata: { description: "Acme tools", version: "2.0.0" },
      plugins: [{ name: "one", source: "./one" }, { name: "two", source: "./two" }],
    }),
  );
  return { userDir, projectDir };
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe("marketplace inventory", () => {
  test("joins declarations, runtime registration, and exact Claude catalog paths", () => {
    const { userDir, projectDir } = fixture();
    const inventory = listMarketplaces({
      userDir,
      projectDir,
      view: "user",
      settingsSources: buildSettingsSources({ userDir, projectDir }),
    });
    const acme = inventory.marketplaces.find((item) => item.name === "acme");
    expect(acme?.registered).toBe(true);
    expect(acme?.declared).toBe(true);
    expect(acme?.pluginCount).toBe(2);
    expect(acme?.catalogDescription).toBe("Acme tools");
    expect(inventory.marketplaces.find((item) => item.name === "runtime")?.issues).toContain(
      "Registered at runtime without a declaration in the selected scope.",
    );
  });

  test("project view contains only project and local declarations", () => {
    const { userDir, projectDir } = fixture();
    const inventory = listMarketplaces({
      userDir,
      projectDir,
      view: "project",
      settingsSources: buildSettingsSources({ userDir, projectDir }),
    });
    expect(inventory.marketplaces.map((item) => item.name)).toContain("team");
    expect(inventory.marketplaces.map((item) => item.name)).not.toContain("acme");
  });
});

describe("marketplace declaration mutations", () => {
  test("writes one declaration through reviewed settings operations", () => {
    const { userDir, projectDir } = fixture();
    const operation = parseMarketplaceMutationOperation({
      action: "set",
      scope: "local",
      name: "local-tools",
      source: { source: "github", repo: "acme/local-tools" },
    });
    const plan = planMarketplaceMutation(userDir, projectDir, operation);
    expect(plan.diff.files[0]?.after).toContain('"local-tools"');
    expect(applyMarketplaceMutation(userDir, projectDir, operation, plan.fingerprint).status)
      .toBe("applied");
  });

  test("rejects credential-bearing sources", () => {
    expect(() => parseMarketplaceMutationOperation({
      action: "set",
      scope: "user",
      name: "private",
      source: { source: "git", url: "https://example.com/repo.git", token: "secret" },
    })).toThrow("Credential-bearing");
  });
});
