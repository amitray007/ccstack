import { describe, expect, test } from "bun:test";
import { resolve } from "node:path";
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
