import { existsSync, readFileSync } from "node:fs";
import { computeFileDiff, applyDiff, type ApplyResult } from "./dry-run";
import type { Diff } from "./diff";
import { deleteJSONPath, setJSONPath, tolerantParseJSON } from "./jsonc-edit";
import { settingsPathForScope, type SkillOverrideScope } from "./skill-overrides";

function currentDenyRules(raw: string): string[] {
  const { value } = tolerantParseJSON(raw);
  const root = value as Record<string, unknown> | undefined;
  const permissions = root?.permissions as Record<string, unknown> | undefined;
  return Array.isArray(permissions?.deny)
    ? permissions.deny.filter((rule): rule is string => typeof rule === "string")
    : [];
}

export function computeAgentStateDiff(input: {
  target: { scope: SkillOverrideScope; scopeDir: string };
  agentNames: string[];
  enabled: boolean;
  summary: string;
}): Diff {
  const path = settingsPathForScope(input.target);
  const existed = existsSync(path);
  let before = "";
  try { before = readFileSync(path, "utf8"); } catch { /* create on demand */ }
  const rules = currentDenyRules(before);
  const affected = new Set(input.agentNames.map((name) => `Agent(${name})`));
  const next = input.enabled
    ? rules.filter((rule) => !affected.has(rule))
    : [...new Set([...rules, ...affected])];
  const after = next.length === 0
    ? existed ? deleteJSONPath(before, ["permissions", "deny"]) : undefined
    : setJSONPath(before, ["permissions", "deny"], next);
  return computeFileDiff({ path, after, summary: input.summary });
}

export function applyAgentStateDiff(diff: Diff): ApplyResult {
  return applyDiff(diff);
}
