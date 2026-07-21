import { describe, expect, test, beforeEach, afterEach } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync, readFileSync, mkdirSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  computeSkillOverrideDiff,
  applySkillOverrideDiff,
  settingsPathForScope,
  readCurrentOverrideValue,
} from "./skill-overrides";
import { tolerantParseJSON } from "./jsonc-edit";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "ccstack-skill-overrides-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("settingsPathForScope", () => {
  test("user scope writes directly to <scopeDir>/settings.json", () => {
    expect(settingsPathForScope({ scope: "user", scopeDir: "/fixture/.claude" })).toBe(
      "/fixture/.claude/settings.json",
    );
  });
  test("project scope writes to <scopeDir>/.claude/settings.json", () => {
    expect(settingsPathForScope({ scope: "project", scopeDir: "/fixture/repo" })).toBe(
      "/fixture/repo/.claude/settings.json",
    );
  });
  test("local scope writes to <scopeDir>/.claude/settings.local.json", () => {
    expect(settingsPathForScope({ scope: "local", scopeDir: "/fixture/repo" })).toBe(
      "/fixture/repo/.claude/settings.local.json",
    );
  });
});

describe("computeSkillOverrideDiff — the four skillOverrides.md §9.1 states", () => {
  for (const state of ["name-only", "user-invocable-only", "off"] as const) {
    test(`writes the literal "${state}" — matches skills.md §9.1's shape exactly`, () => {
      writeFileSync(join(dir, "settings.json"), "{}\n");
      const diff = computeSkillOverrideDiff({
        target: { scope: "user", scopeDir: dir },
        skillName: "review",
        state,
        remove: false,
      });
      expect(diff.files).toHaveLength(1);
      const { value } = tolerantParseJSON(diff.files[0]!.after!);
      // skills.md §9.1: { "skillOverrides": { "legacy-context": "name-only", "deploy": "off" } }
      expect(value).toEqual({ skillOverrides: { review: state } });
    });
  }

  test('"on" is written as the literal string when explicitly selected (not a delete)', () => {
    writeFileSync(join(dir, "settings.json"), '{"skillOverrides":{"review":"off"}}\n');
    const diff = computeSkillOverrideDiff({
      target: { scope: "user", scopeDir: dir },
      skillName: "review",
      state: "on",
      remove: false,
    });
    const { value } = tolerantParseJSON(diff.files[0]!.after!);
    expect(value).toEqual({ skillOverrides: { review: "on" } });
  });

  test("remove:true DELETES the key — distinct from writing the literal \"on\" (D1)", () => {
    writeFileSync(join(dir, "settings.json"), '{"skillOverrides":{"review":"off","deploy":"off"}}\n');
    const diff = computeSkillOverrideDiff({
      target: { scope: "user", scopeDir: dir },
      skillName: "review",
      state: "on", // ignored when remove: true
      remove: true,
    });
    const { value } = tolerantParseJSON(diff.files[0]!.after!);
    expect(value).toEqual({ skillOverrides: { deploy: "off" } });
    expect(diff.files[0]!.after).not.toContain('"review"');
  });

  test("create-if-missing: scope with no existing settings.json produces a minimal valid file", () => {
    const target = { scope: "project" as const, scopeDir: dir };
    expect(existsSync(settingsPathForScope(target))).toBe(false);
    const diff = computeSkillOverrideDiff({
      target,
      skillName: "review",
      state: "off",
      remove: false,
    });
    expect(diff.files[0]!.before).toBeUndefined();
    const { value } = tolerantParseJSON(diff.files[0]!.after!);
    expect(value).toEqual({ skillOverrides: { review: "off" } });
  });

  test("unknown sibling keys and other skillOverrides entries survive untouched", () => {
    writeFileSync(
      join(dir, "settings.json"),
      '{\n  "permissions": { "allow": ["Bash(git:*)"] },\n  "skillOverrides": { "deploy": "off" },\n  "someFutureKey": { "x": 1 }\n}\n',
    );
    const diff = computeSkillOverrideDiff({
      target: { scope: "user", scopeDir: dir },
      skillName: "review",
      state: "name-only",
      remove: false,
    });
    const after = diff.files[0]!.after!;
    expect(after).toContain('"permissions": { "allow": ["Bash(git:*)"] }');
    expect(after).toContain('"someFutureKey": { "x": 1 }');
    expect(after).toContain('"deploy": "off"');
  });
});

describe("dry-run diff equals the applied change (per-scope, per-state)", () => {
  for (const scope of ["user", "project", "local"] as const) {
    for (const state of ["on", "name-only", "user-invocable-only", "off"] as const) {
      test(`scope=${scope} state=${state}`, () => {
        const target = { scope, scopeDir: dir };
        const settingsPath = settingsPathForScope(target);
        mkdirSync(join(settingsPath, ".."), { recursive: true });
        writeFileSync(settingsPath, "{}\n");

        const diff = computeSkillOverrideDiff({ target, skillName: "review", state, remove: false });
        const expectedAfter = diff.files[0]!.after;

        const result = applySkillOverrideDiff(diff);
        expect(result.status).toBe("applied");
        expect(readFileSync(settingsPath, "utf8")).toBe(expectedAfter!);
      });
    }
  }
});

describe("apply idempotency for skillOverrides writes", () => {
  test("applying the same skillOverrides diff twice — second is a no-op", () => {
    const target = { scope: "user" as const, scopeDir: dir };
    writeFileSync(settingsPathForScope(target), "{}\n");
    const diff = computeSkillOverrideDiff({ target, skillName: "review", state: "off", remove: false });

    const first = applySkillOverrideDiff(diff);
    expect(first.status).toBe("applied");
    const second = applySkillOverrideDiff(diff);
    expect(second.status).toBe("no-op");
  });
});

describe("readCurrentOverrideValue", () => {
  test("reports the literal value currently at a scope", () => {
    const target = { scope: "user" as const, scopeDir: dir };
    writeFileSync(settingsPathForScope(target), '{"skillOverrides":{"review":"name-only"}}\n');
    expect(readCurrentOverrideValue(target, "review")).toBe("name-only");
  });

  test("returns undefined when the scope has no opinion (key absent)", () => {
    const target = { scope: "user" as const, scopeDir: dir };
    writeFileSync(settingsPathForScope(target), "{}\n");
    expect(readCurrentOverrideValue(target, "review")).toBeUndefined();
  });

  test("returns undefined when the settings file does not exist", () => {
    const target = { scope: "project" as const, scopeDir: dir };
    expect(readCurrentOverrideValue(target, "review")).toBeUndefined();
  });
});

describe("concurrency: simulated live-session edit between diff and apply", () => {
  test("a skillOverrides diff is refused, not silently overwritten, if the file changed", () => {
    const target = { scope: "user" as const, scopeDir: dir };
    const path = settingsPathForScope(target);
    writeFileSync(path, '{"skillOverrides":{"review":"off"}}\n');

    const diff = computeSkillOverrideDiff({ target, skillName: "review", state: "on", remove: true });

    // A live Claude Code session (or the native /skills TUI) writes the file in the meantime.
    writeFileSync(path, '{"skillOverrides":{"review":"off","deploy":"user-invocable-only"}}\n');

    const result = applySkillOverrideDiff(diff);
    expect(result.status).toBe("conflict");
    // The concurrent write must survive untouched.
    expect(readFileSync(path, "utf8")).toBe(
      '{"skillOverrides":{"review":"off","deploy":"user-invocable-only"}}\n',
    );
  });
});
