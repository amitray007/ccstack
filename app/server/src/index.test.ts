import { describe, expect, test, beforeEach, afterEach } from "bun:test";
import { resolve, join } from "node:path";
import { mkdtempSync, rmSync, cpSync, readFileSync, writeFileSync, existsSync, mkdirSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { createApp } from "./index";

/**
 * F2 acceptance: "app run against a FIXTURE tree shows only fixture data" (D5's whole reason
 * for existing). This proves the server's config-root endpoint reflects the fixture dir when
 * --claude-dir points at fixtures/basic-tree, and never silently falls back to the real
 * ~/.claude. This test file must not call homedir() itself (R3 applies to tests too — the
 * lint rule enforces this repo-wide except config-root.ts), so it asserts the fixture path
 * directly rather than by comparing against a freshly-resolved real home directory.
 */
describe("createApp — serves fixture data only", () => {
  test("config-root endpoint reports exactly the fixture dir passed via --claude-dir", async () => {
    const fixtureDir = resolve(import.meta.dirname, "../../../fixtures/basic-tree");
    const app = createApp({ port: 0, claudeDirOverride: fixtureDir, serveWebAssets: false });

    const res = await app.request("/api/config-root");
    const body = (await res.json()) as { path: string; source: string };

    expect(body.path).toBe(fixtureDir);
    expect(body.source).toBe("cli-flag");
    // Sanity: the fixture dir actually contains only fixture content, not a real .claude tree.
    expect(await Bun.file(resolve(fixtureDir, "skills/hello-skill/SKILL.md")).exists()).toBe(true);
  });

  test("without --claude-dir, resolves through env/default (never crashes, never touches disk)", async () => {
    const app = createApp({ port: 0, serveWebAssets: false });
    const res = await app.request("/api/config-root");
    expect(res.status).toBe(200);
  });
});

describe("POST /api/project-context/pick", () => {
  test("returns the canonical Git root selected by the native picker", async () => {
    const root = mkdtempSync(join(tmpdir(), "ccstack-picker-http-"));
    try {
      mkdirSync(join(root, ".git"));
      const nested = join(root, "packages", "web");
      mkdirSync(nested, { recursive: true });
      const app = createApp({
        port: 0,
        serveWebAssets: false,
        pickProjectFolder: async () => nested,
      });

      const res = await app.request("/api/project-context/pick", { method: "POST" });
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({
        cancelled: false,
        dir: realpathSync(root),
        label: root.split("/").at(-1)!,
        isGitRepository: true,
      });
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test("returns a quiet cancellation instead of an error", async () => {
    const app = createApp({
      port: 0,
      serveWebAssets: false,
      pickProjectFolder: async () => undefined,
    });
    const res = await app.request("/api/project-context/pick", { method: "POST" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ cancelled: true });
  });
});

describe("GET /api/skills — scope views", () => {
  const fixtureRoot = resolve(import.meta.dirname, "../../../fixtures/golden-tree");
  const userDir = join(fixtureRoot, "user/.claude");
  const projectDir = join(fixtureRoot, "project");

  test("project view returns only skills owned by the selected project", async () => {
    const app = createApp({ port: 0, claudeDirOverride: userDir, serveWebAssets: false });
    const res = await app.request(
      `/api/skills?projectDir=${encodeURIComponent(projectDir)}&view=project`,
    );
    expect(res.status).toBe(200);

    const body = (await res.json()) as {
      skills: Array<{ invocationName: string; source: { kind: string }; surface: { scope: string } }>;
    };
    expect(body.skills.map((skill) => skill.invocationName)).toEqual(["proj-skill"]);
    expect(body.skills.every((skill) => skill.source.kind === "project")).toBe(true);
    expect(body.skills.every((skill) => skill.surface.scope === "project")).toBe(true);
  });

  test("project view requires a project directory", async () => {
    const app = createApp({ port: 0, claudeDirOverride: userDir, serveWebAssets: false });
    const res = await app.request("/api/skills?view=project");
    expect(res.status).toBe(400);
  });
});

/**
 * R1u-b acceptance: GET /api/skills/:id/content is the content-peek read only — never the
 * full editor route (W-series). Matching against listSkills()'s own discovered surfaces (not
 * trusting `id` as a raw path) is the point of this test: an arbitrary path must 404, not read.
 */
describe("GET /api/skills/:id/content", () => {
  const fixtureDir = resolve(import.meta.dirname, "../../../fixtures/golden-tree/user/.claude");

  test("returns the real skill's file content by surface.path", async () => {
    const app = createApp({ port: 0, claudeDirOverride: fixtureDir, serveWebAssets: false });
    const listRes = await app.request("/api/skills");
    const { skills } = (await listRes.json()) as { skills: Array<{ surface: { path: string }; invocationName: string }> };
    const real = skills.find((s) => s.invocationName === "real-skill");
    expect(real).toBeDefined();

    const res = await app.request(`/api/skills/${encodeURIComponent(real!.surface.path)}/content`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { content: string };
    expect(body.content).toContain("---");
  });

  test("an id that does not match any discovered skill 404s rather than reading an arbitrary path", async () => {
    const app = createApp({ port: 0, claudeDirOverride: fixtureDir, serveWebAssets: false });
    const res = await app.request(`/api/skills/${encodeURIComponent("/etc/passwd")}/content`);
    expect(res.status).toBe(404);
  });
});

/**
 * W2 acceptance (HTTP layer): the skillOverrides diff/apply routes, exercised end-to-end
 * through createApp() exactly as the web client will call them. Every test below copies
 * fixtures/golden-tree into a THROWAWAY tmpdir first and points --claude-dir at the copy —
 * never at the real fixtures/ tree (shared across the whole test suite; other units' tests
 * read it and must never see it mutated) and never at any real ~/.claude.
 */
describe("POST /api/skills/:id/skill-override/diff + /apply — W2", () => {
  let workDir: string;
  let userDir: string;

  beforeEach(() => {
    workDir = mkdtempSync(join(tmpdir(), "ccstack-w2-http-"));
    cpSync(resolve(import.meta.dirname, "../../../fixtures/golden-tree"), workDir, { recursive: true });
    userDir = join(workDir, "user/.claude");

    // The golden fixture's installed_plugins.json ships a literal "GOLDEN_TREE_ROOT" placeholder
    // token in installPath (a pre-existing gap from R1u: only skills.test.ts's hand-built
    // InstalledPluginEntry[] ever substitutes it — the real listEffectivelyEnabledPlugins /
    // GET /api/skills route reads it verbatim and never resolves a plugin skill from this
    // fixture at all, confirmed separately during this unit's build). Substitute it for OUR
    // throwaway copy so the "plugin skill is rejected" test below has a real plugin skill to
    // exercise the guard against, matching what a real installed_plugins.json (absolute
    // installPath, no placeholder) looks like.
    const installedPluginsPath = join(userDir, "plugins", "installed_plugins.json");
    const raw = readFileSync(installedPluginsPath, "utf8").replace(/GOLDEN_TREE_ROOT/g, workDir);
    writeFileSync(installedPluginsPath, raw);

    // computePluginEnablementState defaults to "no-opinion" (effective-config.ts) when
    // `enabledPlugins` never mentions a plugin id, and listEffectivelyEnabledPlugins only
    // surfaces "enabled" ones — the golden fixture's settings.json never opts demo-plugin in
    // (skills.test.ts works around this by hand-building InstalledPluginEntry[] directly,
    // bypassing this filter). Opt it in for OUR throwaway copy so the plugin-skill guard test
    // below has a real, effectively-enabled plugin skill to exercise against, matching what a
    // real enabledPlugins:true entry looks like.
    const settingsPath = join(userDir, "settings.json");
    const settings = JSON.parse(readFileSync(settingsPath, "utf8"));
    settings.enabledPlugins = { "demo-plugin@demo-marketplace": true };
    writeFileSync(settingsPath, JSON.stringify(settings, null, 2) + "\n");
  });
  afterEach(() => {
    rmSync(workDir, { recursive: true, force: true });
  });

  async function listSkillsViaApi(app: ReturnType<typeof createApp>) {
    const res = await app.request("/api/skills");
    const body = (await res.json()) as { skills: Array<{ surface: { path: string }; invocationName: string; isPluginSkill: boolean }> };
    return body.skills;
  }

  test("diff route returns a Diff without touching disk", async () => {
    const app = createApp({ port: 0, claudeDirOverride: userDir, serveWebAssets: false });
    const skills = await listSkillsViaApi(app);
    const real = skills.find((s) => s.invocationName === "real-skill")!;
    const settingsPath = join(userDir, "settings.json");
    const before = readFileSync(settingsPath, "utf8");

    const res = await app.request(`/api/skills/${encodeURIComponent(real.surface.path)}/skill-override/diff`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ state: "off" }),
    });
    expect(res.status).toBe(200);
    const { diff } = (await res.json()) as { diff: { summary: string; files: { path: string; before: string; after: string }[] } };
    expect(diff.files[0]!.path).toBe(settingsPath);
    // Dry run — disk must be untouched.
    expect(readFileSync(settingsPath, "utf8")).toBe(before);
  });

  test("apply route writes the exact diff.after to disk (dry-run diff equals the applied change)", async () => {
    const app = createApp({ port: 0, claudeDirOverride: userDir, serveWebAssets: false });
    const skills = await listSkillsViaApi(app);
    const real = skills.find((s) => s.invocationName === "real-skill")!;
    const settingsPath = join(userDir, "settings.json");

    const diffRes = await app.request(`/api/skills/${encodeURIComponent(real.surface.path)}/skill-override/diff`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ state: "name-only" }),
    });
    const { diff } = (await diffRes.json()) as { diff: unknown };

    const applyRes = await app.request(`/api/skills/${encodeURIComponent(real.surface.path)}/skill-override/apply`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ diff }),
    });
    expect(applyRes.status).toBe(200);
    const { result } = (await applyRes.json()) as { result: { status: string } };
    expect(result.status).toBe("applied");

    const expectedAfter = (diff as { files: { after: string }[] }).files[0]!.after;
    expect(readFileSync(settingsPath, "utf8")).toBe(expectedAfter);
  });

  test("applying the same diff twice is a no-op the second time", async () => {
    const app = createApp({ port: 0, claudeDirOverride: userDir, serveWebAssets: false });
    const skills = await listSkillsViaApi(app);
    const real = skills.find((s) => s.invocationName === "real-skill")!;

    // golden-tree's real-skill is already "off" at user scope — pick a genuinely different
    // state so the FIRST apply is a real write, and the second is the idempotent no-op.
    const diffRes = await app.request(`/api/skills/${encodeURIComponent(real.surface.path)}/skill-override/diff`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ state: "user-invocable-only" }),
    });
    const { diff } = (await diffRes.json()) as { diff: unknown };

    const apply = () =>
      app.request(`/api/skills/${encodeURIComponent(real.surface.path)}/skill-override/apply`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ diff }),
      });

    const first = (await (await apply()).json()) as { result: { status: string } };
    expect(first.result.status).toBe("applied");
    const second = (await (await apply()).json()) as { result: { status: string } };
    expect(second.result.status).toBe("no-op");
  });

  test("removing an override deletes the key rather than writing the literal \"on\"", async () => {
    const app = createApp({ port: 0, claudeDirOverride: userDir, serveWebAssets: false });
    const skills = await listSkillsViaApi(app);
    // golden-tree's real-skill already has skillOverrides["real-skill"] = "off" at user scope.
    const real = skills.find((s) => s.invocationName === "real-skill")!;

    const diffRes = await app.request(`/api/skills/${encodeURIComponent(real.surface.path)}/skill-override/diff`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ remove: true }),
    });
    const { diff } = (await diffRes.json()) as { diff: { files: { after: string }[] } };
    expect(diff.files[0]!.after).not.toContain("real-skill");

    await app.request(`/api/skills/${encodeURIComponent(real.surface.path)}/skill-override/apply`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ diff }),
    });
    const settingsPath = join(userDir, "settings.json");
    const onDisk = JSON.parse(readFileSync(settingsPath, "utf8"));
    expect(onDisk.skillOverrides.real).toBeUndefined();
    expect("real-skill" in (onDisk.skillOverrides ?? {})).toBe(false);
  });

  test("a plugin skill gets a reversible managed shadow, while its cache stays untouched", async () => {
    const app = createApp({ port: 0, claudeDirOverride: userDir, serveWebAssets: false });
    const skills = await listSkillsViaApi(app);
    const plugin = skills.find((s) => s.isPluginSkill)!;
    expect(plugin).toBeDefined();
    const pluginFile = plugin.surface.path;
    const pluginBefore = readFileSync(pluginFile, "utf8");
    const shadowDir = join(userDir, "skills", plugin.invocationName);

    const diffRes = await app.request(`/api/skills/${encodeURIComponent(plugin.surface.path)}/skill-override/diff`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ state: "off" }),
    });
    expect(diffRes.status).toBe(200);
    const change = (await diffRes.json()) as {
      diff: { files: Array<{ after?: string }> };
      shadowPlan: { action: string };
    };
    expect(change.shadowPlan.action).toBe("create");
    expect(existsSync(shadowDir)).toBe(false); // dry-run is still read-only

    const applyRes = await app.request(`/api/skills/${encodeURIComponent(plugin.surface.path)}/skill-override/apply`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(change),
    });
    expect(applyRes.status).toBe(200);
    expect(existsSync(shadowDir)).toBe(true);
    expect(readFileSync(pluginFile, "utf8")).toBe(pluginBefore);

    const afterDisable = await listSkillsViaApi(app) as Array<{
      surface: { path: string };
      invocationName: string;
      isPluginSkill: boolean;
      override?: { state: string };
      pluginControl?: { kind: string };
    }>;
    const controlled = afterDisable.filter((item) => item.invocationName === plugin.invocationName);
    expect(controlled).toHaveLength(1);
    expect(controlled[0]?.isPluginSkill).toBe(true);
    expect(controlled[0]?.pluginControl?.kind).toBe("managed-shadow");
    expect(controlled[0]?.override?.state).toBe("off");

    const removeRes = await app.request(`/api/skills/${encodeURIComponent(plugin.surface.path)}/skill-override/diff`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ remove: true }),
    });
    const removal = await removeRes.json();
    expect((removal as { shadowPlan: { action: string } }).shadowPlan.action).toBe("remove");
    const removeApply = await app.request(`/api/skills/${encodeURIComponent(plugin.surface.path)}/skill-override/apply`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(removal),
    });
    expect(removeApply.status).toBe(200);
    expect(existsSync(shadowDir)).toBe(false);
  });

  test("concurrent modification between diff and apply is detected and refused over HTTP", async () => {
    const app = createApp({ port: 0, claudeDirOverride: userDir, serveWebAssets: false });
    const skills = await listSkillsViaApi(app);
    const real = skills.find((s) => s.invocationName === "real-skill")!;
    const settingsPath = join(userDir, "settings.json");

    const diffRes = await app.request(`/api/skills/${encodeURIComponent(real.surface.path)}/skill-override/diff`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ state: "on", remove: true }),
    });
    const { diff } = (await diffRes.json()) as { diff: unknown };

    // Simulate a live Claude Code session (or the native /skills TUI) editing the file between
    // dry-run and apply.
    const current = readFileSync(settingsPath, "utf8");
    writeFileSync(settingsPath, current.replace('"name-only"', '"user-invocable-only"'));

    const applyRes = await app.request(`/api/skills/${encodeURIComponent(real.surface.path)}/skill-override/apply`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ diff }),
    });
    const { result } = (await applyRes.json()) as { result: { status: string } };
    expect(result.status).toBe("conflict");
    // The concurrent edit must survive untouched.
    expect(readFileSync(settingsPath, "utf8")).toContain("user-invocable-only");
  });

  test("create-if-missing: project scope with no existing settings.json", async () => {
    // A brand-new project directory that has NEVER had a .claude/settings.json — targeting
    // it via ?projectDir= is what makes `real-skill` (a personal skill, discoverable
    // independent of project scope) resolvable here, while the WRITE scope (project) still
    // has to create its settings file from scratch.
    const emptyProjectDir = join(workDir, "brand-new-project");
    const app = createApp({ port: 0, claudeDirOverride: userDir, serveWebAssets: false });
    const listRes = await app.request(`/api/skills?projectDir=${encodeURIComponent(emptyProjectDir)}`);
    const { skills } = (await listRes.json()) as { skills: Array<{ surface: { path: string }; invocationName: string; isPluginSkill: boolean }> };
    const real = skills.find((s) => s.invocationName === "real-skill")!;
    expect(real).toBeDefined();
    expect(existsSync(join(emptyProjectDir, ".claude", "settings.json"))).toBe(false);

    const diffRes = await app.request(
      `/api/skills/${encodeURIComponent(real.surface.path)}/skill-override/diff?projectDir=${encodeURIComponent(emptyProjectDir)}`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ scope: "project", state: "off" }),
      },
    );
    expect(diffRes.status).toBe(200);
    const { diff } = (await diffRes.json()) as { diff: { files: { before: string | undefined; path: string }[] } };
    expect(diff.files[0]!.before).toBeUndefined(); // no existing file — this diff creates it

    const applyRes = await app.request(
      `/api/skills/${encodeURIComponent(real.surface.path)}/skill-override/apply?projectDir=${encodeURIComponent(emptyProjectDir)}&scope=project`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ diff }),
      },
    );
    expect(applyRes.status).toBe(200);
    const { result } = (await applyRes.json()) as { result: { status: string } };
    expect(result.status).toBe("applied");
    const written = readFileSync(join(emptyProjectDir, ".claude", "settings.json"), "utf8");
    expect(written).toContain("real-skill");
    expect(JSON.parse(written)).toEqual({ skillOverrides: { "real-skill": "off" } });
  });
});

describe("source-level skill controls", () => {
  let workDir: string;
  let userDir: string;
  const pluginId = "demo-plugin@demo-marketplace";

  beforeEach(() => {
    workDir = mkdtempSync(join(tmpdir(), "ccstack-source-http-"));
    cpSync(resolve(import.meta.dirname, "../../../fixtures/golden-tree"), workDir, {
      recursive: true,
    });
    userDir = join(workDir, "user/.claude");

    const installedPluginsPath = join(userDir, "plugins", "installed_plugins.json");
    writeFileSync(
      installedPluginsPath,
      readFileSync(installedPluginsPath, "utf8").replace(/GOLDEN_TREE_ROOT/g, workDir),
    );
    const settingsPath = join(userDir, "settings.json");
    const settings = JSON.parse(readFileSync(settingsPath, "utf8"));
    settings.enabledPlugins = { [pluginId]: true };
    writeFileSync(settingsPath, JSON.stringify(settings, null, 2) + "\n");
  });

  afterEach(() => {
    rmSync(workDir, { recursive: true, force: true });
  });

  test("bulk source disable applies off to every personal skill through one reviewed diff", async () => {
    const app = createApp({ port: 0, claudeDirOverride: userDir, serveWebAssets: false });
    const before = readFileSync(join(userDir, "settings.json"), "utf8");
    const diffRes = await app.request("/api/skill-sources/personal/disable/diff", {
      method: "POST",
    });
    expect(diffRes.status).toBe(200);
    const { diff, affectedCount } = (await diffRes.json()) as {
      diff: { summary: string; files: Array<{ path: string; before: string; after: string }> };
      affectedCount: number;
    };
    expect(affectedCount).toBeGreaterThan(0);
    expect(readFileSync(join(userDir, "settings.json"), "utf8")).toBe(before);

    const applyRes = await app.request("/api/skill-sources/personal/disable/apply", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ diff }),
    });
    expect(applyRes.status).toBe(200);
    const settings = JSON.parse(readFileSync(join(userDir, "settings.json"), "utf8"));
    expect(Object.values(settings.skillOverrides)).toContain("off");
  });

  test("project-scoped source state writes only the selected project's settings", async () => {
    const app = createApp({ port: 0, claudeDirOverride: userDir, serveWebAssets: false });
    const projectDir = join(workDir, "project");
    const userSettingsPath = join(userDir, "settings.json");
    const projectSettingsPath = join(projectDir, ".claude", "settings.json");
    const userBefore = readFileSync(userSettingsPath, "utf8");
    const query = `?projectDir=${encodeURIComponent(projectDir)}`;

    const diffRes = await app.request(`/api/skill-sources/personal/state/diff${query}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ enabled: false, scope: "project" }),
    });
    expect(diffRes.status).toBe(200);
    const { diff } = (await diffRes.json()) as {
      diff: { files: Array<{ path: string; before: string; after: string }> };
    };
    expect(diff.files[0]!.path).toBe(projectSettingsPath);

    const applyRes = await app.request(
      `/api/skill-sources/personal/state/apply${query}&scope=project`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ diff }),
      },
    );
    expect(applyRes.status).toBe(200);
    expect(readFileSync(userSettingsPath, "utf8")).toBe(userBefore);
    expect(Object.values(JSON.parse(readFileSync(projectSettingsPath, "utf8")).skillOverrides)).toContain("off");
  });

  test("plugin source skill state disables and re-enables all skills without disabling the plugin", async () => {
    const app = createApp({ port: 0, claudeDirOverride: userDir, serveWebAssets: false });
    const initial = (await (await app.request("/api/skills")).json()) as {
      skills: Array<{ invocationName: string; isPluginSkill: boolean; pluginControl?: { kind: string } }>;
    };
    const pluginSkill = initial.skills.find((item) => item.isPluginSkill)!;
    const sourceKey = `plugin:${pluginId}`;
    const routeKey = encodeURIComponent(sourceKey);

    const disableRes = await app.request(`/api/skill-sources/${routeKey}/state/diff`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ enabled: false }),
    });
    expect(disableRes.status).toBe(200);
    const disable = (await disableRes.json()) as {
      diff: { files: Array<{ path: string; before: string; after: string }> };
      shadowPlans: Array<{ action: string }>;
    };
    expect(disable.shadowPlans.map((plan) => plan.action)).toContain("create");
    const disableApply = await app.request(`/api/skill-sources/${routeKey}/state/apply`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ diff: disable.diff }),
    });
    expect(disableApply.status).toBe(200);
    const disabled = (await (await app.request("/api/skills")).json()) as {
      skills: Array<{
        invocationName: string;
        override?: { state: string };
        pluginControl?: { kind: string };
      }>;
    };
    const disabledSkill = disabled.skills.find((item) => item.invocationName === pluginSkill.invocationName)!;
    expect(disabledSkill.override?.state).toBe("off");
    expect(disabledSkill.pluginControl?.kind).toBe("managed-shadow");
    expect(JSON.parse(readFileSync(join(userDir, "settings.json"), "utf8")).enabledPlugins[pluginId]).toBe(true);

    const enableRes = await app.request(`/api/skill-sources/${routeKey}/state/diff`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ enabled: true }),
    });
    const enable = (await enableRes.json()) as { diff: unknown; shadowPlans: Array<{ action: string }> };
    expect(enable.shadowPlans.map((plan) => plan.action)).toContain("remove");
    const enableApply = await app.request(`/api/skill-sources/${routeKey}/state/apply`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ diff: enable.diff }),
    });
    expect(enableApply.status).toBe(200);
    const restored = (await (await app.request("/api/skills")).json()) as {
      skills: Array<{
        invocationName: string;
        override?: { state: string };
        pluginControl?: { kind: string };
      }>;
    };
    const restoredSkill = restored.skills.find((item) => item.invocationName === pluginSkill.invocationName)!;
    expect(restoredSkill.override).toBeUndefined();
    expect(restoredSkill.pluginControl?.kind).toBe("native");
  });

  test("plugin disable removes the source and the inverse diff can still re-enable it", async () => {
    const app = createApp({ port: 0, claudeDirOverride: userDir, serveWebAssets: false });
    const routeId = encodeURIComponent(pluginId);
    const diffRes = await app.request(`/api/plugins/${routeId}/enablement/diff`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ enabled: false }),
    });
    expect(diffRes.status).toBe(200);
    const { diff } = (await diffRes.json()) as {
      diff: { summary: string; files: Array<{ path: string; before: string; after: string }> };
    };

    const applyRes = await app.request(`/api/plugins/${routeId}/enablement/apply`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ diff }),
    });
    expect(applyRes.status).toBe(200);
    expect(JSON.parse(readFileSync(join(userDir, "settings.json"), "utf8")).enabledPlugins[pluginId]).toBe(false);

    const inverse = {
      summary: `Re-enable ${pluginId}`,
      files: diff.files.map((file) => ({
        path: file.path,
        before: file.after,
        after: file.before,
      })),
    };
    const undoRes = await app.request(`/api/plugins/${routeId}/enablement/apply`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ diff: inverse }),
    });
    expect(undoRes.status).toBe(200);
    expect(JSON.parse(readFileSync(join(userDir, "settings.json"), "utf8")).enabledPlugins[pluginId]).toBe(true);
  });

  test("plugin disable also turns off managed skill shadows and undo restores their state", async () => {
    const app = createApp({ port: 0, claudeDirOverride: userDir, serveWebAssets: false });
    const list = (await (await app.request("/api/skills")).json()) as {
      skills: Array<{ surface: { path: string }; invocationName: string; isPluginSkill: boolean }>;
    };
    const pluginSkill = list.skills.find((item) => item.isPluginSkill)!;

    const skillDiffRes = await app.request(
      `/api/skills/${encodeURIComponent(pluginSkill.surface.path)}/skill-override/diff`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ state: "name-only" }),
      },
    );
    const skillChange = await skillDiffRes.json();
    await app.request(
      `/api/skills/${encodeURIComponent(pluginSkill.surface.path)}/skill-override/apply`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(skillChange),
      },
    );

    const routeId = encodeURIComponent(pluginId);
    const disableRes = await app.request(`/api/plugins/${routeId}/enablement/diff`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ enabled: false }),
    });
    const { diff } = (await disableRes.json()) as {
      diff: { summary: string; files: Array<{ path: string; before: string; after: string }> };
    };
    expect(JSON.parse(diff.files[0]!.after).skillOverrides[pluginSkill.invocationName]).toBe("off");
    await app.request(`/api/plugins/${routeId}/enablement/apply`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ diff }),
    });
    const disabledList = (await (await app.request("/api/skills")).json()) as {
      skills: Array<{ invocationName: string }>;
    };
    expect(disabledList.skills.some((item) => item.invocationName === pluginSkill.invocationName)).toBe(false);

    const inverse = {
      summary: `Re-enable ${pluginId}`,
      files: diff.files.map((file) => ({ path: file.path, before: file.after, after: file.before })),
    };
    await app.request(`/api/plugins/${routeId}/enablement/apply`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ diff: inverse }),
    });
    const restored = (await (await app.request("/api/skills")).json()) as {
      skills: Array<{ invocationName: string; override?: { state: string } }>;
    };
    expect(restored.skills.find((item) => item.invocationName === pluginSkill.invocationName)?.override?.state).toBe("name-only");
  });
});

/**
 * W4 acceptance (HTTP layer): the editor save path + skill CRUD routes, exercised end-to-end.
 * Same throwaway-tmpdir-copy discipline as the W2 block above — never the shared fixtures/ tree,
 * never any real ~/.claude.
 */
describe("W4 — content edit + skill CRUD over HTTP", () => {
  let workDir: string;
  let userDir: string;

  beforeEach(() => {
    workDir = mkdtempSync(join(tmpdir(), "ccstack-w4-http-"));
    cpSync(resolve(import.meta.dirname, "../../../fixtures/golden-tree"), workDir, { recursive: true });
    userDir = join(workDir, "user/.claude");

    const installedPluginsPath = join(userDir, "plugins", "installed_plugins.json");
    const raw = readFileSync(installedPluginsPath, "utf8").replace(/GOLDEN_TREE_ROOT/g, workDir);
    writeFileSync(installedPluginsPath, raw);

    const settingsPath = join(userDir, "settings.json");
    const settings = JSON.parse(readFileSync(settingsPath, "utf8"));
    settings.enabledPlugins = { "demo-plugin@demo-marketplace": true };
    writeFileSync(settingsPath, JSON.stringify(settings, null, 2) + "\n");
  });
  afterEach(() => {
    rmSync(workDir, { recursive: true, force: true });
  });

  async function listSkillsViaApi(app: ReturnType<typeof createApp>) {
    const res = await app.request("/api/skills");
    const body = (await res.json()) as {
      skills: Array<{ surface: { path: string; realPath: string }; invocationName: string; isPluginSkill: boolean }>;
    };
    return body.skills;
  }

  test("content diff/apply: saving unedited content round-trips byte-identical on disk", async () => {
    const app = createApp({ port: 0, claudeDirOverride: userDir, serveWebAssets: false });
    const skills = await listSkillsViaApi(app);
    const quirky = skills.find((s) => s.invocationName === "quirky-skill")!;
    const original = readFileSync(quirky.surface.realPath, "utf8");

    const diffRes = await app.request(`/api/skills/${encodeURIComponent(quirky.surface.path)}/content/diff`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ content: original }),
    });
    expect(diffRes.status).toBe(200);
    const { diff } = (await diffRes.json()) as { diff: unknown };

    const applyRes = await app.request(`/api/skills/${encodeURIComponent(quirky.surface.path)}/content/apply`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ diff }),
    });
    expect(applyRes.status).toBe(200);
    const { result } = (await applyRes.json()) as { result: { status: string } };
    expect(result.status).toBe("no-op"); // unedited save — disk already matches byte-for-byte
    expect(readFileSync(quirky.surface.realPath, "utf8")).toBe(original);
  });

  test("content diff/apply: a real edit writes exactly the new bytes", async () => {
    const app = createApp({ port: 0, claudeDirOverride: userDir, serveWebAssets: false });
    const skills = await listSkillsViaApi(app);
    const real = skills.find((s) => s.invocationName === "real-skill")!;
    const edited = readFileSync(real.surface.realPath, "utf8").replace("golden fixture tree.", "EDITED.");

    const diffRes = await app.request(`/api/skills/${encodeURIComponent(real.surface.path)}/content/diff`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ content: edited }),
    });
    const { diff } = (await diffRes.json()) as { diff: unknown };

    const applyRes = await app.request(`/api/skills/${encodeURIComponent(real.surface.path)}/content/apply`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ diff }),
    });
    expect((await applyRes.json() as { result: { status: string } }).result.status).toBe("applied");
    expect(readFileSync(real.surface.realPath, "utf8")).toBe(edited);
  });

  test("content edit route refuses a plugin skill server-side (not just hidden in the UI)", async () => {
    const app = createApp({ port: 0, claudeDirOverride: userDir, serveWebAssets: false });
    const skills = await listSkillsViaApi(app);
    const plugin = skills.find((s) => s.isPluginSkill)!;
    expect(plugin).toBeDefined();

    const res = await app.request(`/api/skills/${encodeURIComponent(plugin.surface.path)}/content/diff`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ content: "malicious edit" }),
    });
    expect(res.status).toBe(400);
    // Never touched.
    expect(readFileSync(plugin.surface.realPath, "utf8")).not.toContain("malicious edit");
  });

  test("create: POST /api/skills scaffolds a skill the scanner then lists", async () => {
    const app = createApp({ port: 0, claudeDirOverride: userDir, serveWebAssets: false });
    const res = await app.request("/api/skills?scope=user", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "brand-new-skill", description: "Created via the API." }),
    });
    expect(res.status).toBe(200);
    const { result } = (await res.json()) as { result: { status: string } };
    expect(result.status).toBe("applied");

    const listed = await listSkillsViaApi(app);
    expect(listed.some((s) => s.invocationName === "brand-new-skill")).toBe(true);
    const written = readFileSync(join(userDir, "skills/brand-new-skill/SKILL.md"), "utf8");
    expect(written).toContain("Created via the API.");
  });

  test("create: rejects a name that collides with an existing skill", async () => {
    const app = createApp({ port: 0, claudeDirOverride: userDir, serveWebAssets: false });
    const res = await app.request("/api/skills?scope=user", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "real-skill", description: "collision" }),
    });
    expect(res.status).toBe(409);
  });

  test("create: rejects a traversal name", async () => {
    const app = createApp({ port: 0, claudeDirOverride: userDir, serveWebAssets: false });
    const res = await app.request("/api/skills?scope=user", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "../../escape", description: "x" }),
    });
    expect(res.status).toBe(400);
    expect(existsSync(join(workDir, "escape"))).toBe(false);
  });

  test("delete: removes the skill after diff/apply, and the scanner no longer lists it", async () => {
    const app = createApp({ port: 0, claudeDirOverride: userDir, serveWebAssets: false });
    const skills = await listSkillsViaApi(app);
    const proj = skills.find((s) => s.invocationName === "quirky-skill")!;

    const diffRes = await app.request(`/api/skills/${encodeURIComponent(proj.surface.path)}/delete/diff`, {
      method: "POST",
    });
    expect(diffRes.status).toBe(200);
    const { diff } = (await diffRes.json()) as { diff: unknown };

    const applyRes = await app.request(`/api/skills/${encodeURIComponent(proj.surface.path)}/delete/apply`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ diff }),
    });
    expect(applyRes.status).toBe(200);
    expect((await applyRes.json() as { result: { status: string } }).result.status).toBe("applied");

    const after = await listSkillsViaApi(app);
    expect(after.some((s) => s.invocationName === "quirky-skill")).toBe(false);
    expect(existsSync(join(userDir, "skills/quirky-skill"))).toBe(false);
  });

  test("delete: refuses a plugin skill server-side", async () => {
    const app = createApp({ port: 0, claudeDirOverride: userDir, serveWebAssets: false });
    const skills = await listSkillsViaApi(app);
    const plugin = skills.find((s) => s.isPluginSkill)!;

    const res = await app.request(`/api/skills/${encodeURIComponent(plugin.surface.path)}/delete/diff`, {
      method: "POST",
    });
    expect(res.status).toBe(400);
    expect(existsSync(plugin.surface.realPath)).toBe(true);
  });

  test("rename: moves the skill and warns about an orphaned skillOverrides entry", async () => {
    const app = createApp({ port: 0, claudeDirOverride: userDir, serveWebAssets: false });
    const skills = await listSkillsViaApi(app);
    // golden-tree's user settings.json has skillOverrides["real-skill"] = "off" — renaming it
    // must be reported as orphan-risky.
    const real = skills.find((s) => s.invocationName === "real-skill")!;

    const diffRes = await app.request(`/api/skills/${encodeURIComponent(real.surface.path)}/rename/diff`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ newName: "renamed-skill" }),
    });
    expect(diffRes.status).toBe(200);
    const body = (await diffRes.json()) as { diff: unknown; wouldOrphanOverride: boolean };
    expect(body.wouldOrphanOverride).toBe(true);

    const applyRes = await app.request(`/api/skills/${encodeURIComponent(real.surface.path)}/rename/apply`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ diff: body.diff }),
    });
    expect(applyRes.status).toBe(200);
    expect((await applyRes.json() as { result: { status: string } }).result.status).toBe("applied");

    const after = await listSkillsViaApi(app);
    expect(after.some((s) => s.invocationName === "renamed-skill")).toBe(true);
    expect(after.some((s) => s.invocationName === "real-skill")).toBe(false);
    expect(existsSync(join(userDir, "skills/real-skill"))).toBe(false);
    const moved = readFileSync(join(userDir, "skills/renamed-skill/SKILL.md"), "utf8");
    expect(moved).toContain("name: renamed-skill");
  });

  test("rename: refuses a plugin skill server-side", async () => {
    const app = createApp({ port: 0, claudeDirOverride: userDir, serveWebAssets: false });
    const skills = await listSkillsViaApi(app);
    const plugin = skills.find((s) => s.isPluginSkill)!;

    const res = await app.request(`/api/skills/${encodeURIComponent(plugin.surface.path)}/rename/diff`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ newName: "hijacked" }),
    });
    expect(res.status).toBe(400);
  });
});

describe("custom LSP authoring over HTTP", () => {
  test("preview is read-only and apply writes the reviewed plugin before invoking Claude", async () => {
    const userDir = mkdtempSync(join(tmpdir(), "ccstack-custom-lsp-http-"));
    try {
      let observedSource = false;
      const app = createApp({
        port: 0,
        claudeDirOverride: userDir,
        serveWebAssets: false,
        runCustomLspInstall: async (plan) => {
          observedSource = plan.diff.files.every((file) => existsSync(file.path));
          return { exitCode: 0, stdout: "installed", stderr: "", cleanupSucceeded: true };
        },
      });
      const operation = {
        scope: "user",
        definition: {
          name: "typescript",
          command: "typescript-language-server",
          args: ["--stdio"],
          extensionToLanguage: { ".ts": "typescript" },
          diagnostics: true,
          restartOnCrash: true,
        },
      };
      const previewRes = await app.request("/api/lsp/custom/preview", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ operation }),
      });
      expect(previewRes.status).toBe(200);
      const preview = await previewRes.json() as {
        operation: unknown;
        fingerprint: string;
        sourceRoot: string;
        diff: { files: Array<{ path: string }> };
      };
      expect(preview.diff.files.every((file) => !existsSync(file.path))).toBe(true);

      const applyRes = await app.request("/api/lsp/custom/apply", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          operation: preview.operation,
          fingerprint: preview.fingerprint,
        }),
      });
      expect(applyRes.status).toBe(200);
      expect(observedSource).toBe(true);
      expect(preview.diff.files.every((file) => existsSync(file.path))).toBe(true);
      expect(readFileSync(preview.diff.files[2]!.path, "utf8")).toContain('"typescript-language-server"');
    } finally {
      rmSync(userDir, { recursive: true, force: true });
    }
  });

  test("rejects a stale fingerprint before writing or invoking Claude", async () => {
    const userDir = mkdtempSync(join(tmpdir(), "ccstack-custom-lsp-stale-"));
    try {
      let invoked = false;
      const app = createApp({
        port: 0,
        claudeDirOverride: userDir,
        serveWebAssets: false,
        runCustomLspInstall: async () => {
          invoked = true;
          return { exitCode: 0, stdout: "", stderr: "", cleanupSucceeded: true };
        },
      });
      const previewRes = await app.request("/api/lsp/custom/preview", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          operation: {
            scope: "user",
            definition: {
              name: "rust",
              command: "rust-analyzer",
              args: [],
              extensionToLanguage: { ".rs": "rust" },
            },
          },
        }),
      });
      const preview = await previewRes.json() as {
        operation: unknown;
        sourceRoot: string;
      };
      const applyRes = await app.request("/api/lsp/custom/apply", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ operation: preview.operation, fingerprint: "stale" }),
      });
      expect(applyRes.status).toBe(409);
      expect(invoked).toBe(false);
      expect(existsSync(preview.sourceRoot)).toBe(false);
    } finally {
      rmSync(userDir, { recursive: true, force: true });
    }
  });

  test("rolls authored files back when Claude fails and cleans up its registration", async () => {
    const userDir = mkdtempSync(join(tmpdir(), "ccstack-custom-lsp-rollback-"));
    try {
      const app = createApp({
        port: 0,
        claudeDirOverride: userDir,
        serveWebAssets: false,
        runCustomLspInstall: async () => ({
          exitCode: 1,
          stdout: "",
          stderr: "validation failed",
          cleanupSucceeded: true,
        }),
      });
      const previewRes = await app.request("/api/lsp/custom/preview", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          operation: {
            scope: "user",
            definition: {
              name: "broken",
              command: "broken-lsp",
              args: [],
              extensionToLanguage: { ".broken": "broken" },
            },
          },
        }),
      });
      const preview = await previewRes.json() as {
        operation: unknown;
        fingerprint: string;
        diff: { files: Array<{ path: string }> };
      };
      const applyRes = await app.request("/api/lsp/custom/apply", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          operation: preview.operation,
          fingerprint: preview.fingerprint,
        }),
      });
      expect(applyRes.status).toBe(502);
      expect(preview.diff.files.every((file) => !existsSync(file.path))).toBe(true);
    } finally {
      rmSync(userDir, { recursive: true, force: true });
    }
  });
});
