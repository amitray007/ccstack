import { readdirSync, readFileSync, statSync, lstatSync, realpathSync } from "node:fs";
import { join, basename } from "node:path";
import type { Surface, ScopeName } from "./surface";
import { parseFrontmatter, frontmatterToJS } from "./frontmatter";
import {
  computeEffectiveKey,
  SETTINGS_PRECEDENCE,
  type SourcedSettings,
  type ProvenanceSource,
} from "./effective-config";
import {
  isManagedPluginSkillShadow,
  pluginSkillShadowPath,
  readPluginSkillShadowMarker,
  type PluginSkillControl,
} from "./plugin-skill-shadows";

/**
 * Skills read model — R1u. Extends the F3 scanner's approach (it does not modify scanner.ts;
 * per INTERFACES.md, later units follow the scanner's established pattern rather than
 * reimplementing it) to cover what scan() deliberately leaves out for this unit to build:
 *
 *   1. Plugin-provided skills (scan() only enumerates personal/project skill dirs).
 *   2. Per-skill frontmatter (name label vs directory identity, description, unknown keys).
 *   3. The skillOverrides effective state, resolved through the F4 effective-config engine,
 *      WITH provenance (R4) — never presented as a bare fact.
 *
 * Read-only. This module has no write path — R1u is READ ONLY per the unit brief. skills.md
 * §9.1 is the only place skillOverrides is written, and that is unit W2's job, not this one.
 */

// ---- skillOverrides — the 4-state value skills.md §9.1 documents ----

/** The four states of skillOverrides for a name, per skills.md §9.1's table. "on" is also
 * what an ABSENT entry means — computeEffectiveKey returning no value maps to "on" here. */
export type SkillOverrideState = "on" | "name-only" | "user-invocable-only" | "off";

function normalizeOverrideValue(raw: unknown): SkillOverrideState {
  if (raw === "name-only" || raw === "user-invocable-only" || raw === "off") return raw;
  // "on" or any other/absent value defaults to "on" (skills.md §9.1 table: "on" (or absent)).
  return "on";
}

/** One settings tier's own contribution to a skill's effective override — the per-scope
 * toggle rows' data source (R1u-b). `value` is this tier's OWN skillOverrides entry for the
 * skill, if any — undefined means this tier's skillOverrides object doesn't mention the
 * skill at all (not the same as an explicit "on"). `isWinner` marks the tier whose value
 * became the effective state — at most one tier can be the winner. */
export interface SkillOverrideTierEntry {
  source: ProvenanceSource;
  /** This tier's own value for the skill, or undefined if this tier doesn't define it. */
  value: SkillOverrideState | undefined;
  isWinner: boolean;
}

/** The effective skillOverrides state for one skill name, with provenance (R4). A native
 * plugin definition does not receive one; a user-owned shadow of that plugin skill does. */
export interface EffectiveSkillOverride {
  state: SkillOverrideState;
  /** Which settings tier's skillOverrides entry won, or undefined if no tier sets this name
   * (state is then the "on"/absent default — still worth surfacing which tiers were even
   * consulted, so contributingSources is populated even when winningSource isn't). */
  winningSource: ProvenanceSource | undefined;
  contributingSources: ProvenanceSource[];
  /** Per-tier detail, one entry per settings tier PRESENT IN `sources` (not every tier that
   * could theoretically exist — a tier absent from disk contributes no row here; the caller
   * already knows which tiers exist because it built `sources`), in precedence order
   * (highest first). This is what the panel's "Enabled per scope" rows render: R1u-b's
   * headline gap was that only `winningSource` survived resolution and each tier's own
   * value was discarded — this field is the fix. Do not derive per-scope rows by re-deriving
   * this from `winningSource` alone; that is exactly the information that was lost before. */
  perTier: SkillOverrideTierEntry[];
}

/**
 * Resolve the effective skillOverrides state for a skill name across settings tiers, via
 * F4's computeEffectiveKey (skillOverrides is registered as an "open-map-deep-merge" key in
 * effective-config.ts — the correct merge class per merge-semantics-tests.md §3, NOT the
 * skills precedence order from skills.md §1.1, which governs which skill *definition* wins,
 * a different question from which *settings tier's override* wins. Do not conflate the two.)
 */
export function computeEffectiveSkillOverride(
  sources: SourcedSettings[],
  skillName: string,
): EffectiveSkillOverride {
  const effective = computeEffectiveKey(sources, "skillOverrides");
  const merged = effective.value as Record<string, unknown> | undefined;
  const raw = merged?.[skillName];
  const state = normalizeOverrideValue(raw);

  // skillOverrides merges as an open map (higher tier wins PER KEY), so the "winning source"
  // for this particular skill name is whichever tier's own skillOverrides object defined this
  // key — not necessarily the highest-precedence tier overall if that tier left this name
  // unset. Walk tiers highest-precedence-first (contributingSources is already ordered that
  // way by computeEffectiveKey) and find the first that actually defines this name.
  let winningSource: ProvenanceSource | undefined;
  for (const source of effective.contributingSources) {
    const tier = sources.find((s) => s.source === source);
    const tierMap = tier?.value.skillOverrides as Record<string, unknown> | undefined;
    if (tierMap && skillName in tierMap) {
      winningSource = source;
      break;
    }
  }

  // Per-tier detail (R1u-b): walk EVERY tier present in `sources` (not just the ones that
  // define skillOverrides at all — a tier with a skillOverrides object missing THIS key
  // still gets a row with value: undefined, so the UI can say "no override set" for that
  // scope specifically, rather than only ever showing one hardcoded "Global" row). Ordered
  // highest-precedence-first, matching SETTINGS_PRECEDENCE / contributingSources ordering.
  const perTier: SkillOverrideTierEntry[] = SETTINGS_PRECEDENCE
    .map((source) => sources.find((s) => s.source === source))
    .filter((s): s is SourcedSettings => s !== undefined)
    .map((tier) => {
      const tierMap = tier.value.skillOverrides as Record<string, unknown> | undefined;
      const hasEntry = tierMap !== undefined && skillName in tierMap;
      return {
        source: tier.source,
        value: hasEntry ? normalizeOverrideValue(tierMap![skillName]) : undefined,
        isWinner: tier.source === winningSource,
      };
    });

  return {
    state,
    winningSource,
    contributingSources: effective.contributingSources,
    perTier,
  };
}

// ---- Frontmatter view ----

/** Known-documented frontmatter keys (skills.md §2 + the three official-undocumented ones,
 * §2.1). Anything else present is preserved-but-unmanaged per skills.md §3's takeaway. */
const KNOWN_FRONTMATTER_KEYS = new Set([
  "name",
  "description",
  "when_to_use",
  "argument-hint",
  "arguments",
  "disable-model-invocation",
  "user-invocable",
  "allowed-tools",
  "disallowed-tools",
  "disallowedTools",
  "model",
  "effort",
  "context",
  "agent",
  "hooks",
  "paths",
  "shell",
  "version",
  "created_by",
  "improved_by",
  "metadata",
  "license",
  "compatibility",
  "hide-from-slash-command-tool",
]);

export interface SkillFrontmatterView {
  /** True if the file had a parseable frontmatter block at all. */
  hasFrontmatter: boolean;
  /** frontmatter `name`, if present — a display label, NOT necessarily the invocation name
   * (skills.md §7 pitfall table: `connect-chrome` declares `name: open-gstack-browser`). */
  name: string | undefined;
  /** The effective description Claude uses: frontmatter `description`, falling back to the
   * body's first paragraph per skills.md §7's "empty/whitespace description" pitfall. */
  description: string | undefined;
  disableModelInvocation: boolean;
  userInvocable: boolean;
  allowedTools: string[] | undefined;
  model: string | undefined;
  /** Every key present in frontmatter, split into known (documented/official-undocumented)
   * and unknown (third-party/dead, skills.md §3) — the UI must render unknown keys as
   * preserved-but-unmanaged, never flag them as errors or offer to "clean them up". */
  knownKeys: Record<string, unknown>;
  unknownKeys: Record<string, unknown>;
  /** True when the directory name and frontmatter `name` diverge — the invocation-name
   * pitfall (skills.md §7). The UI must flag this, since users read `name` and get it wrong. */
  nameDivergesFromDirectory: boolean;
}

function firstBodyParagraph(body: string): string | undefined {
  const trimmed = body.replace(/^\r?\n+/, "");
  const para = trimmed.split(/\r?\n\s*\r?\n/)[0]?.trim();
  return para ? para : undefined;
}

function toStringArray(v: unknown): string[] | undefined {
  if (v === undefined) return undefined;
  if (Array.isArray(v)) return v.map(String);
  if (typeof v === "string") return v.split(/\s+/).filter(Boolean);
  return undefined;
}

export function readSkillFrontmatter(raw: string, directoryName: string): SkillFrontmatterView {
  const parsed = parseFrontmatter(raw);
  const fm = frontmatterToJS(parsed) ?? {};

  const known: Record<string, unknown> = {};
  const unknown: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(fm)) {
    if (KNOWN_FRONTMATTER_KEYS.has(k)) known[k] = v;
    else unknown[k] = v;
  }

  const nameField = typeof fm.name === "string" ? fm.name : undefined;
  const descriptionField = typeof fm.description === "string" ? fm.description : undefined;

  return {
    hasFrontmatter: parsed.hasFrontmatter,
    name: nameField,
    description: descriptionField ?? firstBodyParagraph(parsed.body),
    disableModelInvocation: fm["disable-model-invocation"] === true,
    // default true per skills.md §2's table ("user-invocable" default true).
    userInvocable: fm["user-invocable"] !== false,
    allowedTools: toStringArray(fm["allowed-tools"]),
    model: typeof fm.model === "string" ? fm.model : undefined,
    knownKeys: known,
    unknownKeys: unknown,
    nameDivergesFromDirectory: nameField !== undefined && nameField !== directoryName,
  };
}

// ---- Discovery: personal/project + plugin skills ----

export type SkillSource =
  | { kind: "personal" }
  | { kind: "project"; label: string }
  | { kind: "plugin"; pluginId: string; pluginName: string; marketplace: string };

/** A discovered skill, combining its Surface identity with skill-specific read-model data.
 * Deliberately NOT reusing scan()'s Surface<"skill"> alone — R1u needs source/override data
 * scan() has no reason to carry (scan() is the generic filesystem-discovery primitive; this
 * is the surface-specific read model INTERFACES.md's "What is explicitly NOT in this
 * contract" section says belongs to R1u, not effective-config.ts). */
export interface SkillListItem {
  surface: Surface<"EditableConfig">;
  /** Invocation name — directory name in every case except a plugin-root SKILL.md (skills.md
   * §5's derivation table), where the frontmatter name wins with directory-name fallback. */
  invocationName: string;
  source: SkillSource;
  frontmatter: SkillFrontmatterView;
  /** Plugin skills receive this only when a user-owned definition shadows the plugin. */
  override: EffectiveSkillOverride | undefined;
  /** True for plugin-provided definitions. Their cache content remains read-only. */
  isPluginSkill: boolean;
  /** How this plugin skill is currently sourced for Claude. Undefined for non-plugin skills. */
  pluginControl?: PluginSkillControl;
}

function safeReaddir(dir: string): string[] {
  try {
    return readdirSync(dir);
  } catch {
    return [];
  }
}

function isDir(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

function isFile(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

function readJSON(path: string): Record<string, unknown> | undefined {
  try {
    return JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>;
  } catch {
    return undefined;
  }
}

function buildSkillSurface(
  skillMdPath: string,
  scope: ScopeName,
  identity: string,
  linkAncestor: string,
  suffixFromAncestor: string,
): Surface<"EditableConfig"> {
  const isSymlink = (() => {
    try {
      return lstatSync(linkAncestor).isSymbolicLink();
    } catch {
      return false;
    }
  })();
  const realPath = (() => {
    try {
      const realAncestor = realpathSync(linkAncestor);
      return suffixFromAncestor ? join(realAncestor, suffixFromAncestor) : realAncestor;
    } catch {
      return skillMdPath;
    }
  })();
  return {
    tier: "EditableConfig",
    kind: "skill",
    path: skillMdPath,
    realPath,
    isSymlink,
    scope,
    identity,
  };
}

/** Discover plain skills (not skills-dir plugins) directly under `skillsDir`, one level,
 * matching scan()'s scanSkills behaviour exactly (dedupe on realpath, probe plugin.json). */
function discoverPlainSkills(
  skillsDir: string,
  scope: ScopeName,
  source: SkillSource,
): SkillListItem[] {
  if (!isDir(skillsDir)) return [];
  const items: SkillListItem[] = [];
  const seenRealPaths = new Set<string>();

  for (const entry of safeReaddir(skillsDir).sort()) {
    const entryDir = join(skillsDir, entry);
    if (!isDir(entryDir)) continue;

    const skillMd = join(entryDir, "SKILL.md");
    if (!isFile(skillMd)) continue;

    const pluginManifest = join(entryDir, ".claude-plugin", "plugin.json");
    if (isFile(pluginManifest)) continue; // skills-dir plugin — not a plain skill (skills.md §1.3)

    const surface = buildSkillSurface(skillMd, scope, entry, entryDir, "SKILL.md");
    if (seenRealPaths.has(surface.realPath)) continue;
    seenRealPaths.add(surface.realPath);

    const raw = (() => {
      try {
        return readFileSync(surface.realPath, "utf8");
      } catch {
        return "";
      }
    })();

    items.push({
      surface,
      invocationName: entry, // personal/project: directory name always wins (skills.md §5)
      source,
      frontmatter: readSkillFrontmatter(raw, entry),
      override: undefined, // filled in by caller once sources[] is known
      isPluginSkill: false,
    });
  }

  return items;
}

/** Resolve the directory a plugin's manifest points skills at (plugins.md: `skills` field
 * ADDS to the default `skills/` dir; string|array; special-cases the marketplace-root form).
 * Falls back to `<pluginRoot>/skills`, and additionally checks for a plugin-root SKILL.md
 * single-skill plugin (plugins.md: "a plugin with SKILL.md at its root, no skills/ subdir,
 * and no skills manifest field is automatically loaded as a single-skill plugin"). */
function resolvePluginSkillDirs(pluginRoot: string, manifest: Record<string, unknown> | undefined): string[] {
  const dirs = new Set<string>();
  const defaultDir = join(pluginRoot, "skills");
  if (isDir(defaultDir)) dirs.add(defaultDir);

  const skillsField = manifest?.skills;
  if (typeof skillsField === "string") {
    dirs.add(join(pluginRoot, skillsField));
  } else if (Array.isArray(skillsField)) {
    for (const d of skillsField) {
      if (typeof d === "string") dirs.add(join(pluginRoot, d));
    }
  }

  return [...dirs];
}

/** Enumerate skills for every plugin listed in `installedPlugins` (installed_plugins.json's
 * shape — the authoritative installPath per plugin id; do NOT reconstruct paths by walking
 * marketplace/plugin/version folders, since the version segment can be "unknown"). Only
 * plugins the caller has already filtered to "effectively enabled" should be passed in —
 * R1u lists what a session would actually load, not every plugin ever installed. */
export interface InstalledPluginEntry {
  pluginId: string; // "<plugin-name>@<marketplace>"
  installPath: string;
}

function discoverPluginSkills(entry: InstalledPluginEntry): SkillListItem[] {
  const [pluginName, marketplace] = entry.pluginId.split("@");
  const manifestPath = join(entry.installPath, ".claude-plugin", "plugin.json");
  const manifest = readJSON(manifestPath);

  const items: SkillListItem[] = [];
  const seenRealPaths = new Set<string>();

  // Plugin-root single-skill form (plugins.md §1.3-adjacent / "automatic single-skill
  // plugin"): SKILL.md at plugin root, no skills/ subdir, no skills manifest field.
  const rootSkillMd = join(entry.installPath, "SKILL.md");
  const hasSkillsSubdir = isDir(join(entry.installPath, "skills"));
  if (isFile(rootSkillMd) && !hasSkillsSubdir && manifest?.skills === undefined) {
    const surface = buildSkillSurface(rootSkillMd, "plugin", pluginName ?? entry.pluginId, entry.installPath, "SKILL.md");
    const raw = (() => {
      try {
        return readFileSync(surface.realPath, "utf8");
      } catch {
        return "";
      }
    })();
    const fm = readSkillFrontmatter(raw, pluginName ?? entry.pluginId);
    // plugin root SKILL.md: frontmatter `name` decides invocation name, falling back to the
    // plugin directory name (skills.md §5's derivation table, last row).
    items.push({
      surface,
      invocationName: fm.name ?? pluginName ?? entry.pluginId,
      source: { kind: "plugin", pluginId: entry.pluginId, pluginName: pluginName ?? entry.pluginId, marketplace: marketplace ?? "" },
      frontmatter: fm,
      override: undefined,
      isPluginSkill: true,
      pluginControl: {
        kind: "native",
        pluginRoot: entry.installPath,
        originalSkillDir: entry.installPath,
        shadowPath: "",
      },
    });
    return items;
  }

  for (const skillsDir of resolvePluginSkillDirs(entry.installPath, manifest)) {
    for (const skillName of safeReaddir(skillsDir).sort()) {
      const entryDir = join(skillsDir, skillName);
      if (!isDir(entryDir)) continue;
      const skillMd = join(entryDir, "SKILL.md");
      if (!isFile(skillMd)) continue;

      const surface = buildSkillSurface(skillMd, "plugin", skillName, entryDir, "SKILL.md");
      if (seenRealPaths.has(surface.realPath)) continue;
      seenRealPaths.add(surface.realPath);

      const raw = (() => {
        try {
          return readFileSync(surface.realPath, "utf8");
        } catch {
          return "";
        }
      })();

      items.push({
        surface,
        // plugin skills namespace as <plugin>:<skill> (skills.md §1 table + §5).
        invocationName: `${pluginName}:${skillName}`,
        source: { kind: "plugin", pluginId: entry.pluginId, pluginName: pluginName ?? entry.pluginId, marketplace: marketplace ?? "" },
        frontmatter: readSkillFrontmatter(raw, skillName),
        override: undefined,
        isPluginSkill: true,
        pluginControl: {
          kind: "native",
          pluginRoot: entry.installPath,
          originalSkillDir: entryDir,
          shadowPath: "",
        },
      });
    }
  }

  return items;
}

export interface ListSkillsInput {
  userDir: string; // ConfigRoot.path (or a fixture dir)
  projectDir?: string | undefined;
  projectLabel?: string | undefined;
  /** Plugins to scan for skills — callers pass the effectively-enabled set (§ "no-opinion"/
   * disabled plugins should already be filtered out by the caller using
   * computePluginEnablementState from effective-config.ts). Empty array is a valid input —
   * every "surface supported, nothing here yet" case must be an empty list, never a throw. */
  installedPlugins?: InstalledPluginEntry[];
  /** Settings sources for resolving skillOverrides — see effective-config.ts. */
  settingsSources: SourcedSettings[];
}

/**
 * List every skill across personal, project, and plugin scope, with frontmatter and the
 * effective skillOverrides state resolved and attached. Read-only; never writes; tolerant of
 * absent directories (mirrors scan()'s "return [], not a throw" contract).
 */
export function listSkills(input: ListSkillsInput): SkillListItem[] {
  const items: SkillListItem[] = [];

  items.push(...discoverPlainSkills(join(input.userDir, "skills"), "user", { kind: "personal" }));

  if (input.projectDir) {
    items.push(
      ...discoverPlainSkills(join(input.projectDir, ".claude", "skills"), "project", {
        kind: "project",
        label: input.projectLabel ?? basename(input.projectDir),
      }),
    );
  }

  for (const plugin of input.installedPlugins ?? []) {
    items.push(...discoverPluginSkills(plugin));
  }

  const userPlainByName = new Map(
    items
      .filter((item) => !item.isPluginSkill && item.source.kind === "personal")
      .map((item) => [item.invocationName, item] as const),
  );
  const collapsedUserPaths = new Set<string>();

  for (const item of items) {
    if (!item.isPluginSkill) {
      item.override = computeEffectiveSkillOverride(input.settingsSources, item.invocationName);
      continue;
    }
    const control = item.pluginControl!;
    control.shadowPath = pluginSkillShadowPath(input.userDir, item.invocationName);
    const shadow = userPlainByName.get(item.invocationName);
    if (!shadow) continue;

    const shadowDir = join(input.userDir, "skills", item.invocationName);
    control.kind = isManagedPluginSkillShadow(input.userDir, item.invocationName, shadowDir)
      ? "managed-shadow"
      : "user-shadow";
    item.override = computeEffectiveSkillOverride(input.settingsSources, item.invocationName);
    // A managed snapshot is byte-derived from the plugin, so retain the plugin-relative
    // frontmatter interpretation (otherwise the qualified shadow directory falsely looks like
    // a name mismatch). An independently user-owned shadow may genuinely differ and wins.
    if (control.kind === "user-shadow") item.frontmatter = shadow.frontmatter;
    collapsedUserPaths.add(shadow.surface.path);
  }

  return items.filter((item) => {
    if (collapsedUserPaths.has(item.surface.path)) return false;
    if (item.isPluginSkill || item.source.kind !== "personal") return true;
    // A managed shadow whose plugin is disabled/uninstalled must remain hidden from the
    // Personal table. Its marker and override are retained so undo can restore the source.
    return readPluginSkillShadowMarker(input.userDir, item.invocationName) === undefined;
  });
}
