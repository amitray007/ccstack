/**
 * Wire types for GET /api/skills — deliberately hand-mirrored from
 * app/server/src/core/skills.ts's SkillListItem rather than sharing a types package (this repo
 * has no shared types package between app/server and app/web yet — F1-F5 didn't set one up,
 * and inventing one is out of R1u's scope). Keep these in sync by hand; the shapes are small.
 */

export type SkillOverrideState = "on" | "name-only" | "user-invocable-only" | "off";

export type ProvenanceSource =
  | "policySettings"
  | "flagSettings"
  | "localSettings"
  | "projectSettings"
  | "userSettings";

export interface SkillOverrideTierEntry {
  source: ProvenanceSource;
  value: SkillOverrideState | undefined;
  isWinner: boolean;
}

export interface EffectiveSkillOverride {
  state: SkillOverrideState;
  winningSource: ProvenanceSource | undefined;
  contributingSources: ProvenanceSource[];
  perTier: SkillOverrideTierEntry[];
}

export type SkillSource =
  | { kind: "personal" }
  | { kind: "project"; label: string }
  | { kind: "plugin"; pluginId: string; pluginName: string; marketplace: string };

export interface SkillSurface {
  tier: "EditableConfig";
  kind: "skill";
  path: string;
  realPath: string;
  isSymlink: boolean;
  scope: "user" | "project" | "local" | "plugin" | "managed" | "added-dir";
  identity: string;
}

export interface SkillFrontmatterView {
  hasFrontmatter: boolean;
  name: string | undefined;
  description: string | undefined;
  disableModelInvocation: boolean;
  userInvocable: boolean;
  allowedTools: string[] | undefined;
  model: string | undefined;
  knownKeys: Record<string, unknown>;
  unknownKeys: Record<string, unknown>;
  nameDivergesFromDirectory: boolean;
}

export interface SkillListItem {
  surface: SkillSurface;
  invocationName: string;
  source: SkillSource;
  frontmatter: SkillFrontmatterView;
  override: EffectiveSkillOverride | undefined;
  isPluginSkill: boolean;
}

export interface SkillsResponse {
  skills: SkillListItem[];
}

export async function fetchSkills(): Promise<SkillListItem[]> {
  const res = await fetch("/api/skills");
  if (!res.ok) throw new Error(`GET /api/skills failed: ${res.status}`);
  const body = (await res.json()) as SkillsResponse;
  return body.skills;
}

/** Human label for a skill's source — matches the chip text in render-skills.html
 * ("superpowers", "personal", "gstack") — plugin skills show the plugin name as the chip. */
export function sourceLabel(source: SkillSource): string {
  switch (source.kind) {
    case "personal":
      return "personal";
    case "project":
      return source.label;
    case "plugin":
      return source.pluginName;
  }
}

/** Stable grouping key for the source-sections list (item 5) — plugin skills group by plugin
 * id (not just name), since two different marketplaces could ship same-named plugins;
 * personal/project skills group by their own kind. */
export function sourceGroupKey(source: SkillSource): string {
  switch (source.kind) {
    case "personal":
      return "personal";
    case "project":
      return `project:${source.label}`;
    case "plugin":
      return `plugin:${source.pluginId}`;
  }
}

/** Human label for a per-tier scope row in the detail panel — Claude Code's own provenance
 * vocabulary (ProvenanceSource) mapped to the quiet scope language design-guidelines.md uses
 * ("Global", "local override"). projectSettings/localSettings both describe the SAME project
 * scope but are genuinely different tiers (checked-in vs gitignored personal) — R1u-b renders
 * both rather than collapsing them, since collapsing would silently hide a real precedence
 * split (a project's checked-in settings.json vs your own untracked settings.local.json). */
export function tierScopeLabel(source: ProvenanceSource): string {
  switch (source) {
    case "policySettings":
      return "Managed policy";
    case "flagSettings":
      return "CLI flag";
    case "localSettings":
      return "Local (this repo, untracked)";
    case "projectSettings":
      return "Project (checked in)";
    case "userSettings":
      return "Global";
  }
}

export async function fetchSkillContent(surfacePath: string): Promise<string> {
  const res = await fetch(`/api/skills/${encodeURIComponent(surfacePath)}/content`);
  if (!res.ok) throw new Error(`GET /api/skills/:id/content failed: ${res.status}`);
  const body = (await res.json()) as { content: string };
  return body.content;
}
