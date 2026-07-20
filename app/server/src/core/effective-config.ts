/**
 * Effective-config engine — F4. Precedence chain + per-key merge class from settings.md §2,
 * using the EMPIRICALLY PINNED rules from merge-semantics-tests.md (not the merely-documented
 * ones — several of those were refuted). There is no CLI oracle for merged settings
 * (merge-semantics-tests.md §8.6), so this module and its golden fixtures ARE the
 * verification path; get this wrong and nothing else can catch it.
 *
 * R4: "Never present a computed value as fact without provenance and mode." Every
 * EffectiveValue carries provenance using Claude Code's OWN vocabulary (settings.md /
 * merge-semantics-tests.md): userSettings, projectSettings, localSettings, flagSettings,
 * policySettings. And the engine is mode-parameterized — auto mode drops wildcarded allow
 * rules, so the same input settings produce a DIFFERENT effective permissions view depending
 * on which mode is active. Presenting one view as "the" effective config would violate R4.
 */

/** Claude Code's own provenance vocabulary — reused verbatim, never invented synonyms. */
export type ProvenanceSource =
  | "policySettings" // managed / enterprise — cannot be overridden by anything lower
  | "flagSettings" // CLI args / --settings — session-only, never written to disk
  | "localSettings" // <repo-root>/.claude/settings.local.json
  | "projectSettings" // <cwd>/.claude/settings.json
  | "userSettings"; // ~/.claude/settings.json (or the configured root)

/** Precedence order, highest first — settings.md §1.1. This is DISTINCT from skills/agents
 * precedence (skills.md §11 item 2/3) — do not reuse this order for those surfaces. */
export const SETTINGS_PRECEDENCE: ProvenanceSource[] = [
  "policySettings",
  "flagSettings",
  "localSettings",
  "projectSettings",
  "userSettings",
];

export interface SourcedSettings {
  source: ProvenanceSource;
  /** Parsed settings.json content for this tier. Absent tiers are simply omitted. */
  value: Record<string, unknown>;
}

/** Permission mode — R4's other axis. Only "auto" changes effective-permission computation
 * in this unit; other modes are recorded for future units but do not alter merge output yet. */
export type PermissionMode =
  | "default"
  | "acceptEdits"
  | "plan"
  | "auto"
  | "dontAsk"
  | "bypassPermissions";

export interface EffectiveValue<T> {
  value: T;
  /** Which tier's value won, for a scalar-override key; undefined for merged (array/object) keys
   * where no single tier "wins" the whole value. */
  winningSource: ProvenanceSource | undefined;
  /** Every tier that contributed to this value, in precedence order (highest first). */
  contributingSources: ProvenanceSource[];
  /** Set only for permissions.allow — mode-parameterized rules dropped by the current mode (R4). */
  droppedByMode?: { rule: string; source: ProvenanceSource }[];
}

// ---- Merge-class classification (settings.md §2, upgraded by merge-semantics-tests.md) ----

const ARRAY_CONCAT_DEDUPE_KEYS = new Set([
  "permissions.allow",
  "permissions.deny",
  "permissions.ask",
  "permissions.additionalDirectories", // upgraded Medium -> High, merge-semantics-tests.md §4
  "allowedHttpHookUrls",
  "httpHookAllowedEnvVars",
  "availableModels",
  "companyAnnouncements",
  "blockedMarketplaces",
  "allowedMcpServers",
  "deniedMcpServers",
  "claudeMdExcludes",
]);

/** Open maps: deep-merge per key, higher tier wins per key (merge-semantics-tests.md §3 — High). */
const OPEN_MAP_DEEP_MERGE_KEYS = new Set([
  "enabledPlugins",
  "extraKnownMarketplaces",
  "pluginConfigs",
  "skillOverrides",
  "modelOverrides",
]);

/** Plain object deep-merge (settings.md §2.3), plus sandbox upgraded Low -> High. */
const OBJECT_DEEP_MERGE_KEYS = new Set([
  "env",
  "attribution",
  "fileSuggestion",
  "footerLinksRegexes",
  "autoMode",
  "sandbox",
]);

/** Keys that explicitly do NOT merge — highest-precedence definer supplies the whole value. */
const NON_MERGING_KEYS = new Set(["fallbackModel"]);

export type MergeClass =
  | "scalar-override"
  | "array-concat-dedupe"
  | "open-map-deep-merge"
  | "object-deep-merge"
  | "hooks-union";

export function classifyKey(key: string): MergeClass {
  if (key === "hooks") return "hooks-union";
  if (OPEN_MAP_DEEP_MERGE_KEYS.has(key)) return "open-map-deep-merge";
  if (OBJECT_DEEP_MERGE_KEYS.has(key)) return "object-deep-merge";
  if (ARRAY_CONCAT_DEDUPE_KEYS.has(key)) return "array-concat-dedupe";
  if (NON_MERGING_KEYS.has(key)) return "scalar-override";
  return "scalar-override";
}

// ---- Generic merge primitives ----

function dedupe<T>(items: T[]): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const item of items) {
    const key = JSON.stringify(item);
    if (!seen.has(key)) {
      seen.add(key);
      out.push(item);
    }
  }
  return out;
}

/**
 * Tiers ordered highest-precedence-first, filtered to those that actually set `key`. `key`
 * may be dotted (e.g. "permissions.allow") — definition is checked via getPath, not a literal
 * `in` check, so a dotted key correctly looks inside nested objects rather than checking for
 * a literal dotted property name.
 */
function tiersDefiningKey(sources: SourcedSettings[], key: string): SourcedSettings[] {
  const byPrecedence = SETTINGS_PRECEDENCE
    .map((p) => sources.find((s) => s.source === p))
    .filter((s): s is SourcedSettings => s !== undefined);
  return byPrecedence.filter((s) => getPath(s.value, key) !== undefined);
}

function getPath(obj: Record<string, unknown>, path: string): unknown {
  const parts = path.split(".");
  let cur: unknown = obj;
  for (const part of parts) {
    if (typeof cur !== "object" || cur === null) return undefined;
    cur = (cur as Record<string, unknown>)[part];
  }
  return cur;
}

/** Deep-merge two objects; `override` wins on leaf conflicts, `base`'s other keys survive. */
function deepMergeObjects(
  base: Record<string, unknown>,
  override: Record<string, unknown>,
): Record<string, unknown> {
  const result: Record<string, unknown> = { ...base };
  for (const [k, v] of Object.entries(override)) {
    const baseVal = result[k];
    if (
      typeof v === "object" &&
      v !== null &&
      !Array.isArray(v) &&
      typeof baseVal === "object" &&
      baseVal !== null &&
      !Array.isArray(baseVal)
    ) {
      result[k] = deepMergeObjects(baseVal as Record<string, unknown>, v as Record<string, unknown>);
    } else {
      result[k] = v;
    }
  }
  return result;
}

/**
 * Compute the effective value for a single top-level (or dotted, e.g. "permissions.allow") key
 * across every settings tier. This is the core of F4; callers needing the WHOLE effective
 * settings object should iterate every key present across all tiers and call this per key.
 */
export function computeEffectiveKey(
  sources: SourcedSettings[],
  key: string,
): EffectiveValue<unknown> {
  const mergeClass = classifyKey(key);
  const definingTiers = tiersDefiningKey(sources, key);

  if (definingTiers.length === 0) {
    return { value: undefined, winningSource: undefined, contributingSources: [] };
  }

  const contributingSources = definingTiers.map((t) => t.source);

  switch (mergeClass) {
    case "array-concat-dedupe": {
      const all = definingTiers.flatMap((t) => (getPath(t.value, key) as unknown[]) ?? []);
      return { value: dedupe(all), winningSource: undefined, contributingSources };
    }
    case "open-map-deep-merge": {
      // Lower precedence first, so higher-precedence tiers overwrite per key when we spread
      // in precedence order at the end.
      let merged: Record<string, unknown> = {};
      for (const tier of [...definingTiers].reverse()) {
        const val = (getPath(tier.value, key) as Record<string, unknown>) ?? {};
        merged = { ...merged, ...val };
      }
      return { value: merged, winningSource: undefined, contributingSources };
    }
    case "object-deep-merge": {
      let merged: Record<string, unknown> = {};
      for (const tier of [...definingTiers].reverse()) {
        const val = (getPath(tier.value, key) as Record<string, unknown>) ?? {};
        merged = deepMergeObjects(merged, val);
      }
      return { value: merged, winningSource: undefined, contributingSources };
    }
    case "hooks-union":
      // Handled by computeEffectiveHooks — hooks need composite-key dedup, not a generic merge.
      throw new Error("classifyKey('hooks') routes to computeEffectiveHooks, not computeEffectiveKey");
    case "scalar-override":
    default: {
      const winner = definingTiers[0]; // SETTINGS_PRECEDENCE is already highest-first
      return {
        value: winner ? getPath(winner.value, key) : undefined,
        winningSource: winner?.source,
        contributingSources,
      };
    }
  }
}

// ---- Hooks: union across scopes, composite dedup key INCLUDING `if` ----

export interface HookHandler {
  type: string;
  command?: string;
  url?: string;
  if?: string;
  [k: string]: unknown;
}

export interface HookMatcherEntry {
  matcher?: string;
  hooks: HookHandler[];
}

export interface EffectiveHookHandler {
  event: string;
  matcher: string | undefined;
  handler: HookHandler;
  source: ProvenanceSource;
}

/**
 * Composite dedup key per merge-semantics-tests.md §2 Rule 1b: dedup is NOT command+args
 * alone — `if` is part of the key. Anthropic's own security-guidance plugin ships five
 * handlers whose command differs only by `if`; the documented (wrong) rule would collapse
 * them to one and under-report by four. This function must never regress to command-only.
 */
function hookDedupKey(event: string, matcher: string | undefined, h: HookHandler): string {
  return JSON.stringify({
    event,
    matcher: matcher ?? null,
    type: h.type,
    command: h.command ?? null,
    url: h.url ?? null,
    if: h.if ?? null, // <-- the load-bearing field the docs omit
  });
}

/**
 * Effective hooks for one event, unioned across every settings tier (merge-semantics-tests.md
 * §2 Rule 1: union, all tiers fire — higher precedence does NOT replace lower). Deduped on the
 * composite key above. Each surviving handler carries the provenance of ITS OWN tier — hooks
 * are a union, so there is no single "winning" source for the event as a whole.
 */
export function computeEffectiveHooks(
  sources: SourcedSettings[],
  event: string,
): EffectiveHookHandler[] {
  const seen = new Set<string>();
  const out: EffectiveHookHandler[] = [];

  // Union order doesn't matter for correctness (it's a set), but iterate highest-precedence
  // first so that when duplicates collapse, the surfaced provenance is the highest tier that
  // declared it — a reasonable default the UI can override by showing all contributors.
  for (const source of SETTINGS_PRECEDENCE) {
    const tier = sources.find((s) => s.source === source);
    if (!tier) continue;
    const hooksObj = tier.value.hooks as Record<string, HookMatcherEntry[]> | undefined;
    const entries = hooksObj?.[event] ?? [];
    for (const entry of entries) {
      for (const handler of entry.hooks) {
        const key = hookDedupKey(event, entry.matcher, handler);
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({ event, matcher: entry.matcher, handler, source });
      }
    }
  }

  return out;
}

// ---- R4: mode-parameterized permission view ----

/**
 * Rules auto mode drops, verbatim from permissions.md §3.3 (High confidence, documented):
 *   - Blanket `Bash(*)` / `PowerShell(*)`
 *   - Wildcarded interpreters, e.g. `Bash(python*)`, `Bash(python:*)`, `Bash(node:*)`
 *   - Package-manager run commands (npm/yarn/pnpm/bun run *, etc.)
 *   - All `Agent` allow rules
 * Narrow rules like `Bash(npm test)` (no wildcard) carry over. This function must not
 * regress to a narrower "bare tool name only" reading — that under-reports exactly the class
 * of live bug D7/decisions.md found in the owner's own corpus (`Bash(python:*)` inert today).
 */
const WILDCARDED_INTERPRETER_RE = /^(Bash|PowerShell)\((\*|[A-Za-z0-9_.-]+[:*]\*?)\)$/;
const BLANKET_TOOL_RE = /^(Bash|PowerShell)(\(\*\))?$/;
const PACKAGE_MANAGER_RUN_RE =
  /^(Bash|PowerShell)\((npm|yarn|pnpm|bun|deno)\s+run(\s+\*)?\)$/;

function isWildcardedAllowRule(rule: string): boolean {
  const trimmed = rule.trim();
  if (BLANKET_TOOL_RE.test(trimmed)) return true;
  if (WILDCARDED_INTERPRETER_RE.test(trimmed)) return true;
  if (PACKAGE_MANAGER_RUN_RE.test(trimmed)) return true;
  if (trimmed === "Agent" || /^Agent\(/.test(trimmed)) return true; // "ALL Agent allow rules"
  return false;
}

export interface EffectivePermissionsView {
  allow: string[];
  droppedByMode: string[];
}

/**
 * R4: "defaultMode: 'auto' silently drops wildcarded allow rules" (permissions.md §3.3, cited
 * directly in plan.md's R4). This is why EffectiveValue for permissions.allow must never be
 * presented without the active mode — the SAME settings produce a different effective allow
 * list under "auto" vs any other mode.
 */
export function computeEffectivePermissionsAllow(
  sources: SourcedSettings[],
  mode: PermissionMode,
): EffectivePermissionsView {
  const merged = computeEffectiveKey(sources, "permissions.allow").value as string[] | undefined;
  const allowRules = merged ?? [];

  if (mode !== "auto") {
    return { allow: allowRules, droppedByMode: [] };
  }

  const kept: string[] = [];
  const dropped: string[] = [];
  for (const rule of allowRules) {
    if (isWildcardedAllowRule(rule)) {
      dropped.push(rule);
    } else {
      kept.push(rule);
    }
  }
  return { allow: kept, droppedByMode: dropped };
}

// ---- Tri-state enabledPlugins convenience view ----

export type PluginEnablementState = "enabled" | "disabled" | "no-opinion";

/**
 * enabledPlugins is tri-state per surface-inventory.md §2.1: true = enabled here, false =
 * ACTIVELY disabled here (not the same as absent), absent = no opinion, defer down the chain.
 * This reads the already-deep-merged open map and classifies each entry — the merge itself
 * happens in computeEffectiveKey's "open-map-deep-merge" branch.
 */
export function computePluginEnablementState(
  sources: SourcedSettings[],
  pluginId: string,
): PluginEnablementState {
  const merged = computeEffectiveKey(sources, "enabledPlugins").value as
    | Record<string, unknown>
    | undefined;
  if (!merged || !(pluginId in merged)) return "no-opinion";
  const val = merged[pluginId];
  if (val === true) return "enabled";
  if (val === false) return "disabled";
  // Array form (per-tool subset) counts as "enabled" for the tri-state read; a later unit
  // that needs the array's contents should read the merged value directly.
  return Array.isArray(val) ? "enabled" : "no-opinion";
}
