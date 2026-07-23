import { describe, expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import { resolve } from "node:path";
import { scan } from "./scanner";
import { SURFACE_TIER } from "./surface";

const GOLDEN_DIR = resolve(import.meta.dirname, "../../../../fixtures/golden-tree");
const USER_DIR = resolve(GOLDEN_DIR, "user/.claude");
const PROJECT_DIR = resolve(GOLDEN_DIR, "project");

describe("scan — golden fixture tree (F3 acceptance)", () => {
  // Assert the fixture, not just the outcome (merge-semantics-tests.md §2 method note) —
  // confirm the fixture tree itself actually contains what we think it does before trusting
  // any scan result built on top of it.
  test("fixture tree contains the expected files", () => {
    expect(readdirSync(resolve(USER_DIR, "skills")).sort()).toEqual([
      "linked-skill",
      "plugin-masquerade",
      "quirky-skill", // added in R1u — a skill with unknown frontmatter keys (skills.md §3)
      "real-skill",
    ]);
    expect(readdirSync(resolve(USER_DIR, "agents")).sort()).toEqual(["nested", "top-level.md"]);
  });

  const surfaces = scan({ userDir: USER_DIR, projectDir: PROJECT_DIR });

  test("finds both plain skills, dedupes the symlinked one, and skips the plugin masquerade", () => {
    const skillNames = surfaces.filter((s) => s.kind === "skill").map((s) => s.identity).sort();
    // "plugin-masquerade" must NOT appear as a skill — it has .claude-plugin/plugin.json.
    expect(skillNames).toEqual(["linked-skill", "proj-skill", "quirky-skill", "real-skill"]);
  });

  test("the symlinked skill records both the link path and the resolved real path", () => {
    const linked = surfaces.find((s) => s.kind === "skill" && s.identity === "linked-skill");
    expect(linked).toBeDefined();
    expect(linked?.isSymlink).toBe(true);
    expect(linked?.path).toContain("user/.claude/skills/linked-skill");
    expect(linked?.realPath).toContain("symlink-target/linked-skill");
    expect(linked?.path).not.toBe(linked?.realPath);
  });

  test("finds agents recursively, including the nested one, keyed on file not path", () => {
    const agents = surfaces.filter((s) => s.kind === "agent").map((s) => s.identity).sort();
    expect(agents).toEqual(["deep", "proj-agent", "top-level"]);
  });

  test("finds the legacy command file", () => {
    const commands = surfaces.filter((s) => s.kind === "command");
    expect(commands).toHaveLength(1);
    expect(commands[0]?.identity).toBe("legacy");
  });

  test("finds settings.json at user and project scope, plus settings.local.json at local scope", () => {
    const settings = surfaces.filter((s) => s.kind === "settings");
    const byScope = Object.fromEntries(settings.map((s) => [`${s.scope}:${s.identity}`, s]));
    expect(byScope["user:settings.json"]).toBeDefined();
    expect(byScope["project:settings.json"]).toBeDefined();
    expect(byScope["local:settings.local.json"]).toBeDefined();
  });

  test("finds the project .mcp.json", () => {
    const mcp = surfaces.filter((s) => s.kind === "mcp-project");
    expect(mcp).toHaveLength(1);
    expect(mcp[0]?.scope).toBe("project");
  });

  test("never classifies the legacy ConfigRoot .mcp.json as a live server source", () => {
    const mcp = surfaces.filter((s) => s.kind === "mcp-project");
    expect(mcp.every((surface) => surface.path === resolve(PROJECT_DIR, ".mcp.json"))).toBe(true);
  });

  test("finds ~/.claude.json and tiers it ReadOnlyPolicy (D3 — never write)", () => {
    const claudeJson = surfaces.find((s) => s.kind === "claude-json");
    expect(claudeJson).toBeDefined();
    expect(claudeJson?.tier).toBe("ReadOnlyPolicy");
  });

  test("finds agent-memory and tiers it RuntimeClaudeWritten", () => {
    const memory = surfaces.filter((surface) => surface.kind === "agent-memory");
    expect(memory.map((surface) => `${surface.scope}:${surface.identity}`).sort()).toEqual([
      "local:local-agent/notes.md",
      "project:proj-agent/MEMORY.md",
      "user:some-agent/MEMORY.md",
    ]);
    expect(memory.every((surface) => surface.tier === "RuntimeClaudeWritten")).toBe(true);
  });

  test("every discovered surface's tier matches SURFACE_TIER for its kind (R2 invariant)", () => {
    for (const s of surfaces) {
      expect(s.tier).toBe(SURFACE_TIER[s.kind]);
    }
  });

  test("an absent directory (e.g. no managed settings on this machine) yields zero surfaces, not a crash", () => {
    // managed-settings is absent in the fixture tree and the scanner probes a real fixed OS
    // path — this must not throw even though that path won't exist in CI.
    expect(surfaces.some((s) => s.kind === "managed-settings")).toBe(false);
  });

  test("scanning with only a userDir (no project) still works — D2 sequence, not a fixed pair", () => {
    const userOnly = scan({ userDir: USER_DIR });
    expect(userOnly.some((s) => s.scope === "project")).toBe(false);
    expect(userOnly.some((s) => s.kind === "skill" && s.identity === "real-skill")).toBe(true);
  });
});
