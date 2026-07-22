import { existsSync, readFileSync } from "node:fs";
import { deleteJSONPath, setJSONPath } from "./jsonc-edit";
import { computeFileDiff, applyDiff, type ApplyResult } from "./dry-run";
import type { Diff } from "./diff";
import {
  settingsPathForScope,
  type SkillOverrideTarget,
} from "./skill-overrides";

/**
 * Source-level controls use the same settings file and atomic dry-run/apply engine as the
 * individual skill switch. The two operations are intentionally different:
 *
 * - A personal/project source is a bulk skillOverrides write, one name at a time.
 * - A plugin source is one enabledPlugins write and affects every surface in that plugin.
 */
export function computeSkillSourceStateDiff(input: {
  target: SkillOverrideTarget;
  sourceName: string;
  skillNames: string[];
  enabled: boolean;
  /** Project/local scopes must be able to enable a skill even when a broader scope disables
   * it. User scope can return to the default by removing its key; narrower scopes write an
   * explicit `on` so the selected project actually wins over an inherited global `off`. */
  enableMode?: "inherit" | "explicit-on";
}): Diff {
  const path = settingsPathForScope(input.target);
  const before = readCurrentOrEmpty(path);
  const names = [...new Set(input.skillNames)];
  let after = before;

  for (const name of names) {
    after = input.enabled
      ? input.enableMode === "explicit-on"
        ? setJSONPath(after, ["skillOverrides", name], "on")
        : deleteJSONPath(after, ["skillOverrides", name])
      : setJSONPath(after, ["skillOverrides", name], "off");
  }

  return computeFileDiff({
    path,
    after,
    summary: `${input.enabled ? "Enable" : "Disable"} ${names.length} skills from '${input.sourceName}'`,
  });
}

/** Backwards-compatible wrapper for existing callers/tests. */
export function computeSkillSourceDisableDiff(
  input: Omit<Parameters<typeof computeSkillSourceStateDiff>[0], "enabled">,
): Diff {
  return computeSkillSourceStateDiff({ ...input, enabled: false });
}

export function computePluginEnablementDiff(input: {
  target: SkillOverrideTarget;
  pluginId: string;
  enabled?: boolean;
  state?: "enabled" | "disabled" | "inherit";
  /** Dependency-aware routes may change an ordered closure in the same reviewed diff. */
  pluginIds?: string[];
  /** Qualified plugin skills currently backed by user shadows. A disabled plugin must also
   * turn these off because Claude loads user skills independently of enabledPlugins. */
  shadowedSkillNames?: string[];
}): Diff {
  const path = settingsPathForScope(input.target);
  const before = readCurrentOrEmpty(path);
  const state = input.state ?? (input.enabled === false ? "disabled" : "enabled");
  const pluginIds = [...new Set(input.pluginIds ?? [input.pluginId])];
  let after = before;
  for (const pluginId of pluginIds) {
    after = state === "inherit"
      ? deleteJSONPath(after, ["enabledPlugins", pluginId])
      : setJSONPath(after, ["enabledPlugins", pluginId], state === "enabled");
  }
  if (state === "disabled") {
    for (const name of new Set(input.shadowedSkillNames ?? [])) {
      after = setJSONPath(after, ["skillOverrides", name], "off");
    }
  }

  return computeFileDiff({
    path,
    after,
    summary: state === "inherit"
      ? `Use inherited state for plugin '${input.pluginId}'`
      : `${state === "enabled" ? "Enable" : "Disable"} ${pluginIds.length === 1 ? "plugin" : `${pluginIds.length} plugins`} '${input.pluginId}'`,
  });
}

export function applySkillSourceControlDiff(diff: Diff): ApplyResult {
  return applyDiff(diff);
}

function readCurrentOrEmpty(path: string): string {
  if (!existsSync(path)) return "";
  try {
    return readFileSync(path, "utf8");
  } catch {
    return "";
  }
}
