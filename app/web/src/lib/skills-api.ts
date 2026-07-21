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

// ---- W2 — skillOverrides mutation, mirrors app/server/src/core/diff.ts's Diff shape ----

export interface FileDiff {
  path: string;
  before: string | undefined;
  after: string | undefined;
}

export interface Diff {
  summary: string;
  files: FileDiff[];
}

export type ApplyResult =
  | { status: "applied"; changedFiles: string[] }
  | { status: "no-op" }
  | { status: "conflict"; conflictingFiles: { path: string; expectedBefore: string | undefined; actualCurrent: string | undefined }[] };

export type SkillOverrideScope = "user" | "project" | "local";

/** R5: dry-run first. Computes the Diff a skillOverrides write would make, WITHOUT writing
 * anything — the caller must pass this same Diff back to applySkillOverride to actually write
 * it. `scope` defaults server-side to "user" (Global) — this build has no scope selector yet,
 * matching the "Global scope" the status bar already shows. */
export async function dryRunSkillOverride(
  surfacePath: string,
  opts: { state?: SkillOverrideState; remove?: boolean; scope?: SkillOverrideScope },
): Promise<Diff> {
  const res = await fetch(`/api/skills/${encodeURIComponent(surfacePath)}/skill-override/diff`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(opts),
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error ?? `dry-run failed: ${res.status}`);
  }
  const body = (await res.json()) as { diff: Diff };
  return body.diff;
}

/** Apply an already-computed Diff (from dryRunSkillOverride). This is the "second, explicit
 * act" R5 requires — never called except with a Diff the caller has just gotten back from the
 * dry-run call above. */
export async function applySkillOverride(
  surfacePath: string,
  diff: Diff,
  opts: { scope?: SkillOverrideScope } = {},
): Promise<ApplyResult> {
  const qs = opts.scope ? `?scope=${encodeURIComponent(opts.scope)}` : "";
  const res = await fetch(`/api/skills/${encodeURIComponent(surfacePath)}/skill-override/apply${qs}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ diff }),
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error ?? `apply failed: ${res.status}`);
  }
  const body = (await res.json()) as { result: ApplyResult };
  return body.result;
}

/** Convenience: dry-run + apply in one call, for the common "space toggles on/off" and
 * row-menu "set a specific state" cases where the caller has no reason to show the diff to the
 * user before applying (design-guidelines.md's optimistic-update pattern — the undo toast is
 * the user-facing safety net, not a manual diff-approval step, for this one control). Returns
 * the ApplyResult so the caller can react to a conflict. */
export async function toggleSkillOverride(
  surfacePath: string,
  opts: { state?: SkillOverrideState; remove?: boolean; scope?: SkillOverrideScope },
): Promise<ApplyResult> {
  const diff = await dryRunSkillOverride(surfacePath, opts);
  return applySkillOverride(surfacePath, diff, { scope: opts.scope });
}
