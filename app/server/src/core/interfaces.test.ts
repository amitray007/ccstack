import { describe, expect, test } from "bun:test";
// F5 acceptance: "F6+ units compile against it without modifying it." This file plays the
// role of a hypothetical first F6+ consumer — it imports every symbol INTERFACES.md
// documents and exercises the basic shape of each, without touching any core/*.ts file. If a
// future change to core/ breaks this file, that is exactly the signal INTERFACES.md exists to
// give: the contract moved out from under a consumer.
import { resolveConfigRoot, isNonDefaultRoot, type ConfigRoot } from "./config-root";
import { resolveScopes, type Scope, type ScopeKind } from "./scope";
import {
  isWritableSurface,
  isReadOnlySurface,
  isRuntimeSurface,
  SURFACE_TIER,
  type Surface,
  type SurfaceTier,
  type SurfaceKind,
  type ScopeName,
} from "./surface";
import { parseFrontmatter, reserialize, frontmatterToJS, type ParsedFile } from "./frontmatter";
import { scan, type ScanInput } from "./scanner";
import {
  classifyKey,
  computeEffectiveKey,
  computeEffectiveHooks,
  computeEffectivePermissionsAllow,
  computePluginEnablementState,
  SETTINGS_PRECEDENCE,
  type ProvenanceSource,
  type SourcedSettings,
  type PermissionMode,
  type EffectiveValue,
  type MergeClass,
} from "./effective-config";
import type { Diff, FileDiff, EffectStatus, EffectTiming } from "./diff";

describe("INTERFACES.md consumer smoke test", () => {
  test("ConfigRoot / Scope", () => {
    const root: ConfigRoot = resolveConfigRoot({ cliFlag: "/fixture/root" });
    expect(isNonDefaultRoot(root)).toBe(true);
    const scopes: Scope[] = resolveScopes({ configRoot: root, cwd: "/fixture/root" });
    expect(Array.isArray(scopes)).toBe(true);
    const kind: ScopeKind = scopes[0]?.kind ?? "user";
    expect(["user", "project", "local", "managed"]).toContain(kind);
  });

  test("Surface<Tier> narrowing helpers", () => {
    const tier: SurfaceTier = SURFACE_TIER.skill;
    expect(tier).toBe("EditableConfig");
    const s: Surface = {
      tier: "EditableConfig",
      kind: "skill" as SurfaceKind,
      path: "/x",
      realPath: "/x",
      isSymlink: false,
      scope: "user" as ScopeName,
      identity: "x",
    };
    expect(isWritableSurface(s)).toBe(true);
    expect(isReadOnlySurface(s)).toBe(false);
    expect(isRuntimeSurface(s)).toBe(false);
  });

  test("frontmatter round-trip helpers", () => {
    const raw = "---\nname: x\ndescription: y\n---\nbody\n";
    const parsed: ParsedFile = parseFrontmatter(raw);
    expect(reserialize(parsed, raw)).toBe(raw);
    expect(frontmatterToJS(parsed)?.name).toBe("x");
  });

  test("scanner", () => {
    const input: ScanInput = { userDir: "/nonexistent-fixture-dir-for-smoke-test" };
    expect(scan(input)).toEqual([]); // absence is not a crash
  });

  test("effective-config engine", () => {
    const sources: SourcedSettings[] = [{ source: "userSettings", value: { model: "opus" } }];
    expect(SETTINGS_PRECEDENCE[0]).toBe("policySettings");
    const cls: MergeClass = classifyKey("model");
    expect(cls).toBe("scalar-override");
    const effective: EffectiveValue<unknown> = computeEffectiveKey(sources, "model");
    expect(effective.value).toBe("opus");
    const source: ProvenanceSource | undefined = effective.winningSource;
    expect(source).toBe("userSettings");
    expect(computeEffectiveHooks(sources, "PreToolUse")).toEqual([]);
    const mode: PermissionMode = "auto";
    expect(computeEffectivePermissionsAllow(sources, mode).allow).toEqual([]);
    expect(computePluginEnablementState(sources, "x@y")).toBe("no-opinion");
  });

  test("Diff / EffectStatus shapes", () => {
    const fileDiff: FileDiff = { path: "/x", before: undefined, after: "content" };
    const diff: Diff = { summary: "create x", files: [fileDiff] };
    expect(diff.files).toHaveLength(1);
    const timing: EffectTiming = "live";
    const status: EffectStatus = { timing, label: "applies live" };
    expect(status.timing).toBe("live");
  });
});
