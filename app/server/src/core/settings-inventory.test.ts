import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../index";
import { buildSettingsSources } from "./settings-sources";
import {
  applySettingsMutation,
  listSettings,
  planSettingsMutation,
} from "./settings-inventory";

const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function fixture() {
  const root = mkdtempSync(join(tmpdir(), "ccstack-settings-"));
  roots.push(root);
  const userDir = join(root, ".claude");
  const projectDir = join(root, "project");
  mkdirSync(userDir, { recursive: true });
  mkdirSync(join(projectDir, ".claude"), { recursive: true });
  return { root, userDir, projectDir };
}

function json(path: string, value: unknown) {
  mkdirSync(join(path, ".."), { recursive: true });
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);
}

describe("Settings inventory", () => {
  test("keeps Project rows scoped while retaining inherited provenance", () => {
    const { userDir, projectDir } = fixture();
    json(join(userDir, "settings.json"), {
      verbose: false,
      autoUpdatesChannel: "stable",
    });
    json(join(projectDir, ".claude", "settings.json"), {
      verbose: true,
      skipWorkflowUsageWarning: true,
    });
    json(join(projectDir, ".claude", "settings.local.json"), {
      verbose: false,
      futureRuntimeKey: { enabled: true },
    });
    const settingsSources = buildSettingsSources({ userDir, projectDir });
    const inventory = listSettings({ userDir, projectDir, view: "project", settingsSources });

    expect(inventory.settings.map((item) => item.key)).not.toContain("autoUpdatesChannel");
    const verbose = inventory.settings.find((item) => item.key === "verbose")!;
    expect(verbose.value).toBe(false);
    expect(verbose.winningSource).toBe("localSettings");
    expect(verbose.sources.map((source) => source.source)).toEqual([
      "localSettings",
      "projectSettings",
      "userSettings",
    ]);
    const unknown = inventory.settings.find((item) => item.key === "futureRuntimeKey")!;
    expect(unknown.category).toBe("Other");
    expect(unknown.issues[0]).toContain("forward-compatible");
  });

  test("redacts credential-bearing values from the client inventory", () => {
    const { userDir } = fixture();
    json(join(userDir, "settings.json"), {
      env: {
        API_TOKEN: "do-not-send",
        NORMAL_NAME: "also-hidden",
      },
      pluginConfigs: {
        demo: { apiKey: "nested-secret", enabled: true },
      },
    });
    const settingsSources = buildSettingsSources({ userDir });
    const inventory = listSettings({ userDir, view: "user", settingsSources });
    expect(JSON.stringify(inventory)).not.toContain("do-not-send");
    expect(JSON.stringify(inventory)).not.toContain("also-hidden");
    expect(JSON.stringify(inventory)).not.toContain("nested-secret");
    expect(inventory.settings.find((item) => item.key === "env")?.valueHidden).toBe(true);
  });

  test("applies a reviewed Project mutation without touching Global settings", () => {
    const { userDir, projectDir } = fixture();
    json(join(userDir, "settings.json"), { verbose: false });
    json(join(projectDir, ".claude", "settings.json"), { theme: "dark" });
    const beforeGlobal = readFileSync(join(userDir, "settings.json"), "utf8");
    const operation = {
      action: "set",
      scope: "project",
      key: "verbose",
      value: true,
    } as const;
    const plan = planSettingsMutation(userDir, projectDir, operation);
    expect(applySettingsMutation(userDir, projectDir, operation, plan.fingerprint).status)
      .toBe("applied");
    expect(JSON.parse(readFileSync(join(projectDir, ".claude", "settings.json"), "utf8")).verbose)
      .toBe(true);
    expect(readFileSync(join(userDir, "settings.json"), "utf8")).toBe(beforeGlobal);
  });

  test("allows documented sandbox credential declarations and preserves hidden advanced fields", () => {
    const { userDir, projectDir } = fixture();
    json(join(projectDir, ".claude", "settings.json"), {
      sandbox: {
        enabled: false,
        credentials: {
          files: [{ path: "~/.ssh", mode: "deny" }],
        },
        futureApiToken: "do-not-send",
      },
    });
    const inventory = listSettings({
      userDir,
      projectDir,
      view: "project",
      settingsSources: buildSettingsSources({ userDir, projectDir }),
    });
    const sandbox = inventory.settings.find((item) => item.key === "sandbox");
    expect(sandbox?.value).toEqual({
      enabled: false,
      credentials: {
        files: [{ path: "~/.ssh", mode: "deny" }],
      },
      futureApiToken: "<hidden>",
    });

    const operation = {
      action: "set",
      scope: "project",
      key: "sandbox",
      value: {
        enabled: true,
        credentials: {
          files: [{ path: "~/.ssh", mode: "deny" }],
          envVars: [{ name: "GITHUB_TOKEN", mode: "deny" }],
        },
        futureApiToken: "<hidden>",
      },
    } as const;
    const plan = planSettingsMutation(userDir, projectDir, operation);
    expect(applySettingsMutation(userDir, projectDir, operation, plan.fingerprint).status)
      .toBe("applied");
    expect(JSON.parse(readFileSync(join(projectDir, ".claude", "settings.json"), "utf8")).sandbox)
      .toEqual({
        enabled: true,
        credentials: {
          files: [{ path: "~/.ssh", mode: "deny" }],
          envVars: [{ name: "GITHUB_TOKEN", mode: "deny" }],
        },
        futureApiToken: "do-not-send",
      });
  });

  test("rejects new secret-shaped sandbox fields", () => {
    const { userDir, projectDir } = fixture();
    expect(() => planSettingsMutation(userDir, projectDir, {
      action: "set",
      scope: "project",
      key: "sandbox",
      value: { futureApiToken: "must-not-enter-browser" },
    })).toThrow("Credential-bearing settings");
    expect(() => planSettingsMutation(userDir, projectDir, {
      action: "set",
      scope: "project",
      key: "sandbox",
      value: { futureApiToken: "<hidden>" },
    })).toThrow("only preserve an existing field");
  });

  test("blocks managed-only and ineffective scoped writes", () => {
    const { userDir, projectDir } = fixture();
    expect(() => planSettingsMutation(userDir, projectDir, {
      action: "set",
      scope: "user",
      key: "channelsEnabled",
      value: true,
    })).toThrow("managed-policy only");
    expect(() => planSettingsMutation(userDir, projectDir, {
      action: "set",
      scope: "project",
      key: "footerLinksRegexes",
      value: [],
    })).toThrow("ignored");
  });
});

describe("Settings HTTP contract", () => {
  test("lists scoped settings and keeps previewed secrets out of the response", async () => {
    const { userDir, projectDir } = fixture();
    json(join(projectDir, ".claude", "settings.json"), {
      verbose: true,
      env: { PRIVATE_TOKEN: "route-secret" },
    });
    const app = createApp({ port: 0, claudeDirOverride: userDir, serveWebAssets: false });
    const query = `?view=project&projectDir=${encodeURIComponent(projectDir)}`;
    const listResponse = await app.request(`/api/settings${query}`);
    expect(listResponse.status).toBe(200);
    const inventory = await listResponse.json() as { configuredCount: number };
    expect(inventory.configuredCount).toBe(2);

    const operation = {
      action: "set",
      scope: "project",
      key: "prefersReducedMotion",
      value: true,
    };
    const previewResponse = await app.request(
      `/api/settings/operations/preview?projectDir=${encodeURIComponent(projectDir)}`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(operation),
      },
    );
    expect(previewResponse.status).toBe(200);
    const previewText = await previewResponse.text();
    expect(previewText).not.toContain("route-secret");
    expect(previewText).toContain("<redacted>");
  });
});
