import { readFileSync, existsSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { computePluginEnablementState, type SourcedSettings } from "./effective-config";
import type { InstalledPluginEntry } from "./skills";

/**
 * Reads `<userDir>/plugins/installed_plugins.json` — the authoritative install-path registry
 * Claude Code itself maintains. Deliberately NOT reconstructing paths by walking
 * `<marketplace>/<plugin>/<version>/` folders: the version segment is sometimes literally the
 * string "unknown" (verified on this machine — frontend-design@claude-plugins-official,
 * commit-commands@claude-plugins-official, pr-review-toolkit@claude-plugins-official), so a
 * path-guessing scanner would silently miss real plugins. This file is Claude Code's own
 * bookkeeping, not something ccstack writes — read-only, matching every other surface here.
 */

export interface InstalledPluginRecord {
  scope: "user" | "project" | "local" | "managed" | string;
  installPath: string;
  version: string;
  installedAt?: string;
  lastUpdated?: string;
  gitCommitSha?: string;
  projectPath?: string;
  [key: string]: unknown;
}

export interface InstalledPluginsFile {
  version: number;
  plugins: Record<string, InstalledPluginRecord[]>;
}

export interface InstalledPluginProject {
  dir: string;
  label: string;
  isGitRepository: boolean;
  installCount: number;
}

export function readInstalledPluginsFile(userDir: string): InstalledPluginsFile | undefined {
  const path = join(userDir, "plugins", "installed_plugins.json");
  if (!existsSync(path)) return undefined;
  try {
    return JSON.parse(readFileSync(path, "utf8")) as InstalledPluginsFile;
  } catch {
    return undefined;
  }
}

/** Exact project roots represented by project/local install records. These are intentionally not
 * normalized to a surrounding Git root: Claude's registry may contain a nested projectPath, and
 * collapsing it would make that installation impossible to select in ccstack. */
export function listInstalledPluginProjects(userDir: string): InstalledPluginProject[] {
  const file = readInstalledPluginsFile(userDir);
  if (!file) return [];
  const counts = new Map<string, number>();
  for (const installs of Object.values(file.plugins)) {
    for (const install of installs) {
      if ((install.scope !== "project" && install.scope !== "local") || !install.projectPath) continue;
      counts.set(install.projectPath, (counts.get(install.projectPath) ?? 0) + 1);
    }
  }
  return [...counts.entries()]
    .map(([dir, installCount]) => ({
      dir,
      label: basename(dir),
      isGitRepository: isWithinGitRepository(dir),
      installCount,
    }))
    .sort((a, b) => a.label.localeCompare(b.label) || a.dir.localeCompare(b.dir));
}

function isWithinGitRepository(path: string): boolean {
  let current = path;
  while (true) {
    if (existsSync(join(current, ".git"))) return true;
    const parent = dirname(current);
    if (parent === current) return false;
    current = parent;
  }
}

/** Validation helper for enablement writes. Unlike listEffectivelyEnabledPlugins, this checks
 * the install registry regardless of current enablement so an undo can re-enable a plugin that
 * disappeared from the active Skills list immediately after being disabled. */
export function isInstalledPlugin(userDir: string, pluginId: string): boolean {
  const file = readInstalledPluginsFile(userDir);
  return Boolean(file?.plugins[pluginId]?.length);
}

/**
 * Every installed plugin whose EFFECTIVE enablement (via F4's computePluginEnablementState,
 * across the given settings tiers) is "enabled" — "no-opinion"/"disabled" plugins are
 * excluded, matching what a real session would actually load. `installedPlugins`'s own
 * per-entry `scope` field ("user") is Claude Code's install-scope bookkeeping, distinct from
 * enablement — R2u's job to fully model; R1u only needs "does this plugin's skills show up".
 */
export function listEffectivelyEnabledPlugins(
  userDir: string,
  settingsSources: SourcedSettings[],
): InstalledPluginEntry[] {
  const file = readInstalledPluginsFile(userDir);
  if (!file) return [];

  const entries: InstalledPluginEntry[] = [];
  for (const [pluginId, installs] of Object.entries(file.plugins)) {
    const state = computePluginEnablementState(settingsSources, pluginId);
    if (state !== "enabled") continue;
    const install = installs[0];
    if (!install) continue;
    entries.push({ pluginId, installPath: install.installPath });
  }
  return entries;
}
