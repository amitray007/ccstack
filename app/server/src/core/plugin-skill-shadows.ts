import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  readlinkSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join, relative, resolve, sep } from "node:path";

/**
 * Claude Code intentionally ignores skillOverrides for plugin-sourced skills. ccstack's
 * reversible fallback is a user-owned shadow with the same qualified invocation name
 * (`plugin:skill`): Claude's normal definition precedence selects that user skill, after
 * which the native skillOverrides setting applies exactly as it does to any personal skill.
 *
 * The marketplace cache remains read-only. We snapshot the plugin root under a ccstack-owned
 * directory so relative resources keep working and a plugin cache cleanup cannot silently
 * break an active override. Every user-visible symlink has a marker; removal refuses to touch
 * anything that is not demonstrably ours.
 */

export type PluginSkillControlKind = "native" | "managed-shadow" | "user-shadow";

export interface PluginSkillControl {
  kind: PluginSkillControlKind;
  pluginRoot: string;
  originalSkillDir: string;
  shadowPath: string;
}

export interface PluginSkillShadowMarker {
  version: 1;
  invocationName: string;
  pluginId: string;
  pluginRoot: string;
  originalSkillDir: string;
  skillRelativePath: string;
  snapshotPath: string;
  shadowPath: string;
}

export type PluginSkillShadowPlan =
  | { action: "none" }
  | { action: "create"; marker: PluginSkillShadowMarker }
  | { action: "remove"; marker: PluginSkillShadowMarker };

function encoded(value: string): string {
  return encodeURIComponent(value).replace(/%/g, "_");
}

function assertQualifiedSkillName(name: string): void {
  // Most plugin skills use plugin:skill. Claude also accepts a plugin-root SKILL.md whose
  // derived invocation can be unqualified, so keep that documented single-skill form valid.
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*(?::[A-Za-z0-9][A-Za-z0-9._-]*)?$/.test(name)) {
    throw new Error(`Unsafe plugin skill invocation name '${name}'`);
  }
}

function baseDir(userDir: string): string {
  return join(userDir, ".ccstack", "plugin-skill-shadows");
}

export function pluginSkillShadowPath(userDir: string, invocationName: string): string {
  assertQualifiedSkillName(invocationName);
  return join(userDir, "skills", invocationName);
}

export function pluginSkillMarkerPath(userDir: string, invocationName: string): string {
  assertQualifiedSkillName(invocationName);
  return join(baseDir(userDir), "markers", `${encoded(invocationName)}.json`);
}

function pathIsInside(parent: string, child: string): boolean {
  const rel = relative(resolve(parent), resolve(child));
  return rel === "" || (!rel.startsWith(`..${sep}`) && rel !== "..");
}

function markerLooksSafe(userDir: string, marker: PluginSkillShadowMarker): boolean {
  try {
    assertQualifiedSkillName(marker.invocationName);
  } catch {
    return false;
  }
  if (marker.version !== 1) return false;
  if (marker.shadowPath !== pluginSkillShadowPath(userDir, marker.invocationName)) return false;
  if (!pathIsInside(baseDir(userDir), marker.snapshotPath)) return false;
  if (!pathIsInside(marker.pluginRoot, marker.originalSkillDir)) return false;
  if (marker.skillRelativePath !== relative(marker.pluginRoot, marker.originalSkillDir)) return false;
  return true;
}

export function readPluginSkillShadowMarker(
  userDir: string,
  invocationName: string,
): PluginSkillShadowMarker | undefined {
  try {
    const path = pluginSkillMarkerPath(userDir, invocationName);
    const parsed = JSON.parse(readFileSync(path, "utf8")) as PluginSkillShadowMarker;
    return markerLooksSafe(userDir, parsed) ? parsed : undefined;
  } catch {
    return undefined;
  }
}

export function isManagedPluginSkillShadow(
  userDir: string,
  invocationName: string,
  discoveredSkillDir: string,
): boolean {
  const marker = readPluginSkillShadowMarker(userDir, invocationName);
  if (!marker || resolve(discoveredSkillDir) !== resolve(marker.shadowPath)) return false;
  try {
    if (!lstatSync(marker.shadowPath).isSymbolicLink()) return false;
    const linked = resolve(dirname(marker.shadowPath), readlinkSync(marker.shadowPath));
    const expected = resolve(marker.snapshotPath, marker.skillRelativePath);
    return realpathSync(linked) === realpathSync(expected);
  } catch {
    return false;
  }
}

function makeMarker(input: {
  userDir: string;
  invocationName: string;
  pluginId: string;
  pluginRoot: string;
  originalSkillDir: string;
}): PluginSkillShadowMarker {
  assertQualifiedSkillName(input.invocationName);
  if (!pathIsInside(input.pluginRoot, input.originalSkillDir)) {
    throw new Error("Plugin skill directory is outside its plugin root");
  }
  const rootFingerprint = createHash("sha256")
    .update(realpathSync(input.pluginRoot))
    .digest("hex")
    .slice(0, 16);
  const snapshotPath = join(
    baseDir(input.userDir),
    "snapshots",
    encoded(input.pluginId),
    rootFingerprint,
  );
  return {
    version: 1,
    invocationName: input.invocationName,
    pluginId: input.pluginId,
    pluginRoot: realpathSync(input.pluginRoot),
    originalSkillDir: realpathSync(input.originalSkillDir),
    skillRelativePath: relative(realpathSync(input.pluginRoot), realpathSync(input.originalSkillDir)),
    snapshotPath,
    shadowPath: pluginSkillShadowPath(input.userDir, input.invocationName),
  };
}

export function computePluginSkillShadowPlan(input: {
  userDir: string;
  invocationName: string;
  pluginId: string;
  pluginRoot: string;
  originalSkillDir: string;
  currentKind: PluginSkillControlKind;
  desiredOverridePresent: boolean;
}): PluginSkillShadowPlan {
  if (input.currentKind === "user-shadow") return { action: "none" };
  if (input.currentKind === "managed-shadow") {
    if (input.desiredOverridePresent) return { action: "none" };
    const marker = readPluginSkillShadowMarker(input.userDir, input.invocationName);
    if (!marker) throw new Error("Managed plugin skill shadow marker is missing or invalid");
    return { action: "remove", marker };
  }
  if (!input.desiredOverridePresent) return { action: "none" };
  return {
    action: "create",
    marker: makeMarker(input),
  };
}

function rewritePluginRootTokens(root: string, replacementRoot: string): void {
  const visit = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) {
        visit(path);
        continue;
      }
      if (!entry.isFile()) continue;
      const bytes = readFileSync(path);
      if (bytes.length > 4 * 1024 * 1024 || bytes.includes(0)) continue;
      const text = bytes.toString("utf8");
      if (!text.includes("${CLAUDE_PLUGIN_ROOT}")) continue;
      writeFileSync(path, text.replaceAll("${CLAUDE_PLUGIN_ROOT}", () => replacementRoot));
    }
  };
  visit(root);
}

function writeMarker(userDir: string, marker: PluginSkillShadowMarker): void {
  const markerPath = pluginSkillMarkerPath(userDir, marker.invocationName);
  mkdirSync(dirname(markerPath), { recursive: true });
  const temp = `${markerPath}.tmp-${process.pid}-${Date.now()}`;
  writeFileSync(temp, `${JSON.stringify(marker, null, 2)}\n`);
  renameSync(temp, markerPath);
}

function createShadow(userDir: string, marker: PluginSkillShadowMarker): string[] {
  if (!markerLooksSafe(userDir, marker)) throw new Error("Refusing an unsafe plugin skill shadow plan");
  const existingMarker = readPluginSkillShadowMarker(userDir, marker.invocationName);
  if (existsSync(marker.shadowPath) && !existingMarker) {
    throw new Error(`A personal skill named '${marker.invocationName}' already exists`);
  }

  const changed: string[] = [];
  if (!existsSync(marker.snapshotPath)) {
    mkdirSync(dirname(marker.snapshotPath), { recursive: true });
    const temp = `${marker.snapshotPath}.tmp-${process.pid}-${Date.now()}`;
    try {
      cpSync(marker.pluginRoot, temp, { recursive: true, dereference: false });
      rewritePluginRootTokens(temp, marker.snapshotPath);
      renameSync(temp, marker.snapshotPath);
      changed.push(marker.snapshotPath);
    } catch (error) {
      rmSync(temp, { recursive: true, force: true });
      throw error;
    }
  }

  if (!existsSync(marker.shadowPath)) {
    mkdirSync(dirname(marker.shadowPath), { recursive: true });
    symlinkSync(join(marker.snapshotPath, marker.skillRelativePath), marker.shadowPath, "dir");
    changed.push(marker.shadowPath);
  }
  writeMarker(userDir, marker);
  changed.push(pluginSkillMarkerPath(userDir, marker.invocationName));
  return changed;
}

function removeShadow(userDir: string, marker: PluginSkillShadowMarker): string[] {
  if (!markerLooksSafe(userDir, marker)) throw new Error("Refusing an unsafe plugin skill shadow removal");
  const current = readPluginSkillShadowMarker(userDir, marker.invocationName);
  if (!current || JSON.stringify(current) !== JSON.stringify(marker)) {
    throw new Error("Refusing to remove a plugin skill shadow without its matching marker");
  }
  const changed: string[] = [];
  try {
    if (lstatSync(marker.shadowPath).isSymbolicLink()) {
      unlinkSync(marker.shadowPath);
      changed.push(marker.shadowPath);
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  rmSync(pluginSkillMarkerPath(userDir, marker.invocationName), { force: true });
  changed.push(pluginSkillMarkerPath(userDir, marker.invocationName));

  const markerDir = join(baseDir(userDir), "markers");
  const snapshotStillUsed = (() => {
    try {
      return readdirSync(markerDir).some((name) => {
        try {
          const other = JSON.parse(readFileSync(join(markerDir, name), "utf8")) as PluginSkillShadowMarker;
          return other.snapshotPath === marker.snapshotPath;
        } catch {
          return false;
        }
      });
    } catch {
      return false;
    }
  })();
  if (!snapshotStillUsed) {
    rmSync(marker.snapshotPath, { recursive: true, force: true });
    changed.push(marker.snapshotPath);
  }
  return changed;
}

export function applyPluginSkillShadowPlan(
  userDir: string,
  plan: PluginSkillShadowPlan,
): string[] {
  switch (plan.action) {
    case "none":
      return [];
    case "create":
      return createShadow(userDir, plan.marker);
    case "remove":
      return removeShadow(userDir, plan.marker);
  }
}
