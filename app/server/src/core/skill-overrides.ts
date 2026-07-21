import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { setJSONPath, deleteJSONPath, tolerantParseJSON } from "./jsonc-edit";
import { computeFileDiff, applyDiff, type ApplyResult } from "./dry-run";
import type { Diff } from "./diff";
import type { SkillOverrideState } from "./skills";

/**
 * W2 — the skillOverrides mutation. Writes the settings key at a chosen scope, through W1's
 * generic dry-run/apply engine (dry-run.ts) and the minimal-mutation JSON writer
 * (jsonc-edit.ts). This module owns exactly one thing: mapping
 * (scope, skill name, desired state) -> the specific settings.json path + JSON path + value,
 * and handing the resulting before/after text to dry-run.ts. It does not know how to write a
 * file itself — that stays dry-run.ts's job, shared with any future whole-file editor.
 *
 * Scope: only "user" (Global, ~/.claude/settings.json) and "project" (checked-in
 * <projectDir>/.claude/settings.json) are writable via this module — matching skills.md §9.1
 * ("it's an ordinary settings key, so it works in ~/.claude/settings.json,
 * .claude/settings.json, and .claude/settings.local.json"). "local" (settings.local.json) is
 * included for completeness/parity with the native /skills TUI, which the research notes
 * "saves to .claude/settings.local.json" by default in a project context.
 *
 * Plugin skills are NEVER writable here — skillOverrides does not reach them (skills.md §9.1's
 * stated limitation, D1's consequence). Callers must reject a plugin-skill request before ever
 * calling into this module; see the isPluginSkill guard in the HTTP route (index.ts).
 */

export type SkillOverrideScope = "user" | "project" | "local";

export interface SkillOverrideTarget {
  scope: SkillOverrideScope;
  /** ConfigRoot.path for "user"; the project directory (containing .claude/) for "project"/"local". */
  scopeDir: string;
}

/** Resolve the absolute settings.json (or settings.local.json) path a given scope writes to. */
export function settingsPathForScope(target: SkillOverrideTarget): string {
  switch (target.scope) {
    case "user":
      return join(target.scopeDir, "settings.json");
    case "project":
      return join(target.scopeDir, ".claude", "settings.json");
    case "local":
      return join(target.scopeDir, ".claude", "settings.local.json");
  }
}

/**
 * The four states normalize to two write operations against `skillOverrides.<name>`:
 *   - "on"  => DELETE the key (returning to "no opinion" — D1/skills.md §9.1: "on" (or absent)
 *     are the same effective state, but writing the literal string "on" is a DIFFERENT,
 *     observable settings state from "the key is absent". A caller that wants to go back to
 *     "no opinion" must be able to express that distinctly from "explicitly on" — see
 *     `desiredWriteForState` below, which is the ONLY function that may collapse them, and it
 *     only does so for the specific "toggle to on via space" UX case, never silently elsewhere.
 *   - "name-only" / "user-invocable-only" / "off" => SET the key to that literal string.
 *
 * This function expresses the distinction explicitly rather than baking "on => delete" as an
 * unconditional rule, because the row-menu's four-state picker needs to be able to write the
 * literal "on" too in principle (matching native /skills, which always writes a concrete value
 * on Enter, never deletes) — see skills.md §9.1: "Space cycles state, Enter saves". ccstack's
 * choice (this build): removing an override (going back to "no opinion") is a DISTINCT action
 * from selecting "on", and only the former deletes. `writeOverride` below takes an explicit
 * `remove` boolean so callers state their intent rather than this module inferring it from the
 * state value alone.
 */
export interface ComputeSkillOverrideDiffInput {
  target: SkillOverrideTarget;
  skillName: string;
  /** The state to write. Ignored if `remove` is true. */
  state: SkillOverrideState;
  /** True = delete the skillOverrides.<name> key entirely ("no opinion"), never write "on" as
   * a sentinel for this case — D1/skills.md §9.1: those are different observable states. */
  remove: boolean;
}

export function computeSkillOverrideDiff(input: ComputeSkillOverrideDiffInput): Diff {
  const path = settingsPathForScope(input.target);
  const before = readCurrentOrEmpty(path);
  const after = input.remove
    ? deleteJSONPath(before, ["skillOverrides", input.skillName])
    : setJSONPath(before, ["skillOverrides", input.skillName], input.state);

  const verb = input.remove ? "Remove override for" : describeSetVerb(input.state);
  const scopeLabel = scopeLabelFor(input.target.scope);
  const summary = `${verb} '${input.skillName}' at ${scopeLabel} scope`;

  return computeFileDiff({ path, after, summary });
}

function describeSetVerb(state: SkillOverrideState): string {
  switch (state) {
    case "on":
      return "Set";
    case "off":
      return "Disable";
    case "name-only":
      return "Set name-only for";
    case "user-invocable-only":
      return "Set user-invocable-only for";
  }
}

function scopeLabelFor(scope: SkillOverrideScope): string {
  switch (scope) {
    case "user":
      return "Global";
    case "project":
      return "Project";
    case "local":
      return "Local";
  }
}

function readCurrentOrEmpty(path: string): string {
  if (!existsSync(path)) return "";
  try {
    return readFileSync(path, "utf8");
  } catch {
    return "";
  }
}

/** Apply a previously-computed skillOverrides Diff. Thin re-export of dry-run.ts's applyDiff —
 * kept here so callers of this module don't also need to import dry-run.ts directly for the
 * common case, without this module inventing a second apply implementation. */
export function applySkillOverrideDiff(diff: Diff): ApplyResult {
  return applyDiff(diff);
}

/** Read-only helper for the HTTP layer to report the CURRENT literal value at a scope (used by
 * the row-menu UI to show what's actually written, not just the effective/merged state). */
export function readCurrentOverrideValue(
  target: SkillOverrideTarget,
  skillName: string,
): SkillOverrideState | undefined {
  const path = settingsPathForScope(target);
  const text = readCurrentOrEmpty(path);
  if (!text) return undefined;
  const { value } = tolerantParseJSON(text);
  const obj = value as Record<string, unknown> | undefined;
  const overrides = obj?.skillOverrides as Record<string, unknown> | undefined;
  const raw = overrides?.[skillName];
  if (raw === "name-only" || raw === "user-invocable-only" || raw === "off" || raw === "on") {
    return raw;
  }
  return undefined;
}
