import { describe, expect, test } from "bun:test";
import { resolveScopes } from "./scope";
import type { ConfigRoot } from "./config-root";

const fixtureRoot: ConfigRoot = {
  path: "/fixture/.claude",
  source: "cli-flag",
  homeDir: "/fixture",
};

describe("resolveScopes — D2: scope list is a sequence", () => {
  test("returns an array (not a fixed pair) even with just one scope", () => {
    const scopes = resolveScopes({ configRoot: fixtureRoot, cwd: "/fixture/.claude" });
    expect(Array.isArray(scopes)).toBe(true);
    expect(scopes).toHaveLength(1);
    expect(scopes[0]).toEqual({ kind: "user", label: "Global", dir: "/fixture/.claude" });
  });

  test("adds a project scope when cwd differs from the config root", () => {
    const scopes = resolveScopes({
      configRoot: fixtureRoot,
      cwd: "/fixture/projects/demo",
      gitRoot: "/fixture/projects/demo",
    });
    expect(scopes).toHaveLength(2);
    expect(scopes[0]?.kind).toBe("user");
    expect(scopes[1]).toEqual({ kind: "project", label: "demo", dir: "/fixture/projects/demo" });
  });

  test("prefers gitRoot over raw cwd for the project scope", () => {
    const scopes = resolveScopes({
      configRoot: fixtureRoot,
      cwd: "/fixture/projects/demo/subdir",
      gitRoot: "/fixture/projects/demo",
    });
    expect(scopes[1]?.dir).toBe("/fixture/projects/demo");
  });
});
