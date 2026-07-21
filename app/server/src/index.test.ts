import { describe, expect, test, beforeEach, afterEach } from "bun:test";
import { resolve, join } from "node:path";
import { mkdtempSync, rmSync, cpSync, readFileSync, writeFileSync, existsSync } from "node:fs";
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

  test("a plugin skill is rejected with 400, never written", async () => {
    const app = createApp({ port: 0, claudeDirOverride: userDir, serveWebAssets: false });
    const skills = await listSkillsViaApi(app);
    const plugin = skills.find((s) => s.isPluginSkill)!;
    expect(plugin).toBeDefined();

    const res = await app.request(`/api/skills/${encodeURIComponent(plugin.surface.path)}/skill-override/diff`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ state: "off" }),
    });
    expect(res.status).toBe(400);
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
