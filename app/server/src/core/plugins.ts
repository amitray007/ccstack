import {
  existsSync,
  readdirSync,
  readFileSync,
  statSync,
} from "node:fs";
import { basename, extname, join, resolve } from "node:path";
import {
  computePluginEnablementState,
  SETTINGS_PRECEDENCE,
  type PluginEnablementState,
  type ProvenanceSource,
  type SourcedSettings,
} from "./effective-config";
import {
  readInstalledPluginsFile,
  type InstalledPluginRecord,
} from "./installed-plugins";

export interface PluginEnablementTier {
  source: ProvenanceSource;
  state: "enabled" | "disabled";
  isWinner: boolean;
}

export interface PluginComponentSummary {
  skills: number;
  commands: number;
  agents: number;
  hooks: number;
  mcpServers: number;
  lspServers: number;
  monitors: number;
  channels: number;
  themes: number;
  outputStyles: number;
}

export interface PluginListItem {
  id: string;
  name: string;
  marketplace: string;
  displayName: string;
  description?: string;
  version: string;
  versionKind: "pinned" | "unversioned" | "not-installed";
  shortCommit?: string;
  installs: InstalledPluginRecord[];
  installed: boolean;
  availableInProject: boolean;
  marketplaceKnown: boolean;
  orphanReason?: "not-installed" | "unknown-marketplace";
  configuredState: PluginEnablementState;
  effectiveEnabled: boolean;
  defaultEnabled: boolean;
  winningSource?: ProvenanceSource;
  perTier: PluginEnablementTier[];
  components: PluginComponentSummary;
  dependencies: string[];
  reverseDependents: string[];
  manifestPath?: string;
  installPath?: string;
  risks: Array<"hooks" | "mcp" | "monitors" | "channels">;
}

interface PluginDefinition {
  manifest: Record<string, unknown>;
  marketplaceEntry: Record<string, unknown>;
  manifestPath?: string;
  root?: string;
}

const EMPTY_COMPONENTS: PluginComponentSummary = {
  skills: 0,
  commands: 0,
  agents: 0,
  hooks: 0,
  mcpServers: 0,
  lspServers: 0,
  monitors: 0,
  channels: 0,
  themes: 0,
  outputStyles: 0,
};

export function listPlugins(input: {
  userDir: string;
  settingsSources: SourcedSettings[];
  projectDir?: string;
  /** Dependency validation needs the full graph even when the UI shows one install scope. */
  includeOtherScopes?: boolean;
}): PluginListItem[] {
  const installedFile = readInstalledPluginsFile(input.userDir);
  const installed = installedFile?.plugins ?? {};
  const scopedInstalls = new Map(
    Object.entries(installed)
      .map(([id, installs]) => [
        id,
        input.includeOtherScopes ? installs : installsForView(installs, input.projectDir),
      ] as const)
      .filter(([, installs]) => installs.length > 0),
  );
  const configuredIds = input.includeOtherScopes
    ? configuredPluginIds(input.settingsSources)
    : configuredPluginIdsForView(input.settingsSources, input.projectDir);
  const orphanIds = configuredIds.filter((id) => input.includeOtherScopes || (installed[id]?.length ?? 0) === 0);
  const ids = new Set([...scopedInstalls.keys(), ...orphanIds]);
  const knownMarketplaces = readKnownMarketplaceNames(input.userDir);
  const items: PluginListItem[] = [];

  for (const id of ids) {
    const { name, marketplace } = splitPluginId(id);
    const installs = scopedInstalls.get(id) ?? [];
    const contextInstall = chooseContextInstall(installs, input.projectDir);
    const definition = readDefinition(input.userDir, name, marketplace, contextInstall);
    const manifest = definition.manifest;
    const marketplaceEntry = definition.marketplaceEntry;
    const configuredState = computePluginEnablementState(input.settingsSources, id);
    const perTier = enablementTiers(input.settingsSources, id);
    const defaultEnabled = booleanValue(marketplaceEntry.defaultEnabled) ??
      booleanValue(manifest.defaultEnabled) ?? true;
    const effectiveEnabled = configuredState === "enabled"
      ? true
      : configuredState === "disabled"
        ? false
        : defaultEnabled;
    const version = contextInstall?.version ?? installs[0]?.version ?? "not installed";
    const commit = contextInstall?.gitCommitSha ?? installs[0]?.gitCommitSha;
    const marketplaceKnown = knownMarketplaces.has(marketplace) || installs.length > 0;
    const components = definition.root
      ? readComponents(definition.root, manifest, marketplaceEntry)
      : { ...EMPTY_COMPONENTS };
    const dependencies = readDependencies(manifest, marketplaceEntry, marketplace);

    items.push({
      id,
      name,
      marketplace,
      displayName: stringValue(manifest.displayName) ?? stringValue(marketplaceEntry.displayName) ?? name,
      description: stringValue(manifest.description) ?? stringValue(marketplaceEntry.description),
      version,
      versionKind: installs.length === 0
        ? "not-installed"
        : version === "unknown"
          ? "unversioned"
          : "pinned",
      shortCommit: commit?.slice(0, 8),
      installs,
      installed: installs.length > 0,
      availableInProject: contextInstall !== undefined,
      marketplaceKnown,
      orphanReason: installs.length > 0
        ? undefined
        : marketplaceKnown
          ? "not-installed"
          : "unknown-marketplace",
      configuredState,
      effectiveEnabled,
      defaultEnabled,
      winningSource: perTier.find((tier) => tier.isWinner)?.source,
      perTier,
      components,
      dependencies,
      reverseDependents: [],
      manifestPath: definition.manifestPath,
      installPath: definition.root,
      risks: componentRisks(components),
    });
  }

  const byId = new Map(items.map((item) => [item.id, item]));
  for (const item of items) {
    for (const dependency of item.dependencies) {
      const target = byId.get(dependency);
      if (target && !target.reverseDependents.includes(item.id)) {
        target.reverseDependents.push(item.id);
      }
    }
  }

  for (const item of items) item.reverseDependents.sort();
  return items.sort((a, b) => {
    if (a.orphanReason && !b.orphanReason) return -1;
    if (!a.orphanReason && b.orphanReason) return 1;
    return a.displayName.localeCompare(b.displayName);
  });
}

/** Dependents first, target last — the safe disable order Claude Code's CLI recommends. */
export function pluginDisableClosure(items: PluginListItem[], targetId: string): string[] {
  const byId = new Map(items.map((item) => [item.id, item]));
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const ordered: string[] = [];

  function visit(id: string) {
    if (visited.has(id) || visiting.has(id)) return;
    visiting.add(id);
    const item = byId.get(id);
    for (const dependent of item?.reverseDependents ?? []) {
      const dependentItem = byId.get(dependent);
      if (dependentItem?.effectiveEnabled && dependentItem.availableInProject) visit(dependent);
    }
    visiting.delete(id);
    visited.add(id);
    ordered.push(id);
  }

  visit(targetId);
  return ordered;
}

/** Dependencies first, target last — the order needed when enabling a plugin bundle. */
export function pluginEnableClosure(items: PluginListItem[], targetId: string): {
  ordered: string[];
  missing: string[];
} {
  const byId = new Map(items.map((item) => [item.id, item]));
  const visited = new Set<string>();
  const ordered: string[] = [];
  const missing = new Set<string>();

  function visit(id: string) {
    if (visited.has(id)) return;
    visited.add(id);
    const item = byId.get(id);
    if (!item?.installed || !item.availableInProject) {
      if (id !== targetId) missing.add(id);
      return;
    }
    for (const dependency of item.dependencies) visit(dependency);
    ordered.push(id);
  }

  visit(targetId);
  return { ordered, missing: [...missing].sort() };
}

function configuredPluginIdsForView(sources: SourcedSettings[], projectDir?: string): string[] {
  const ids = new Set<string>();
  for (const source of sources) {
    const belongsToView = projectDir
      ? source.source === "projectSettings" || source.source === "localSettings"
      : source.source === "userSettings" || source.source === "policySettings";
    if (!belongsToView) continue;
    const map = source.value.enabledPlugins;
    if (!isRecord(map)) continue;
    for (const id of Object.keys(map)) ids.add(id);
  }
  return [...ids];
}

function configuredPluginIds(sources: SourcedSettings[]): string[] {
  const ids = new Set<string>();
  for (const source of sources) {
    const map = source.value.enabledPlugins;
    if (!isRecord(map)) continue;
    for (const id of Object.keys(map)) ids.add(id);
  }
  return [...ids];
}

function installsForView(
  installs: InstalledPluginRecord[],
  projectDir?: string,
): InstalledPluginRecord[] {
  return installs.filter((record) => projectDir
    ? (record.scope === "project" || record.scope === "local") && record.projectPath === projectDir
    : record.scope === "user" || record.scope === "managed");
}

function enablementTiers(sources: SourcedSettings[], pluginId: string): PluginEnablementTier[] {
  const tiers: PluginEnablementTier[] = [];
  for (const source of SETTINGS_PRECEDENCE) {
    const settings = sources.find((entry) => entry.source === source);
    const map = settings?.value.enabledPlugins;
    if (!isRecord(map)) continue;
    const raw = map[pluginId];
    const state = raw === false ? "disabled" : raw === true || Array.isArray(raw) ? "enabled" : undefined;
    if (state) tiers.push({ source, state, isWinner: tiers.length === 0 });
  }
  return tiers;
}

function splitPluginId(id: string): { name: string; marketplace: string } {
  const at = id.lastIndexOf("@");
  if (at <= 0 || at === id.length - 1) return { name: id, marketplace: "unknown" };
  return { name: id.slice(0, at), marketplace: id.slice(at + 1) };
}

function chooseContextInstall(
  installs: InstalledPluginRecord[],
  projectDir?: string,
): InstalledPluginRecord | undefined {
  if (projectDir) {
    return installs.find((record) => record.projectPath === projectDir) ??
      installs.find((record) => record.scope === "user" || record.scope === "managed");
  }
  return installs.find((record) => record.scope === "user" || record.scope === "managed") ?? installs[0];
}

function readDefinition(
  userDir: string,
  name: string,
  marketplace: string,
  install?: InstalledPluginRecord,
): PluginDefinition {
  const root = install?.installPath;
  const manifestPath = root ? join(root, ".claude-plugin", "plugin.json") : undefined;
  const manifest = manifestPath ? readJSONObject(manifestPath) ?? {} : {};
  const marketplacePath = join(
    userDir,
    "plugins",
    "marketplaces",
    marketplace,
    ".claude-plugin",
    "marketplace.json",
  );
  const marketplaceFile = readJSONObject(marketplacePath);
  const plugins = Array.isArray(marketplaceFile?.plugins) ? marketplaceFile.plugins : [];
  const marketplaceEntry = plugins.find(
    (entry) => isRecord(entry) && entry.name === name,
  );
  return {
    manifest,
    marketplaceEntry: isRecord(marketplaceEntry) ? marketplaceEntry : {},
    manifestPath: manifestPath && existsSync(manifestPath) ? manifestPath : undefined,
    root: root && existsSync(root) ? root : undefined,
  };
}

function readKnownMarketplaceNames(userDir: string): Set<string> {
  const names = new Set<string>();
  const known = readJSONObject(join(userDir, "plugins", "known_marketplaces.json"));
  if (known) for (const name of Object.keys(known)) names.add(name);
  const dir = join(userDir, "plugins", "marketplaces");
  try {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) names.add(entry.name);
    }
  } catch {
    // Absence is a valid empty state.
  }
  return names;
}

function readDependencies(
  manifest: Record<string, unknown>,
  marketplaceEntry: Record<string, unknown>,
  marketplace: string,
): string[] {
  const result = new Set<string>();
  for (const raw of [manifest.dependencies, marketplaceEntry.dependencies]) {
    if (!Array.isArray(raw)) continue;
    for (const dependency of raw) {
      const id = normalizeDependency(dependency, marketplace);
      if (id) result.add(id);
    }
  }
  return [...result].sort();
}

function normalizeDependency(raw: unknown, ownMarketplace: string): string | undefined {
  if (typeof raw === "string") {
    const withoutConstraint = raw.replace(/@\^[^@]*$/, "");
    return withoutConstraint.includes("@") ? withoutConstraint : `${withoutConstraint}@${ownMarketplace}`;
  }
  if (!isRecord(raw) || typeof raw.name !== "string") return undefined;
  const marketplace = typeof raw.marketplace === "string" ? raw.marketplace : ownMarketplace;
  return `${raw.name}@${marketplace}`;
}

function readComponents(
  root: string,
  manifest: Record<string, unknown>,
  marketplaceEntry: Record<string, unknown>,
): PluginComponentSummary {
  const definition = { ...marketplaceEntry, ...manifest };
  return {
    skills: countMarkdownComponent(root, definition.skills, "skills", "SKILL.md"),
    commands: countCommandComponents(root, definition.commands),
    agents: countMarkdownComponent(root, definition.agents, "agents"),
    hooks: countObjectEntries(root, definition.hooks, join("hooks", "hooks.json"), countHookHandlers),
    mcpServers: countObjectEntries(root, definition.mcpServers, ".mcp.json", countMapKeys),
    lspServers: countObjectEntries(root, definition.lspServers, ".lsp.json", countMapKeys),
    monitors: countObjectEntries(
      root,
      isRecord(definition.experimental) ? definition.experimental.monitors ?? definition.monitors : definition.monitors,
      join("monitors", "monitors.json"),
      (value) => Array.isArray(value) ? value.length : 0,
    ),
    channels: Array.isArray(definition.channels) ? definition.channels.length : 0,
    themes: countMarkdownComponent(root, definition.themes, "themes", undefined, ".json"),
    outputStyles: countMarkdownComponent(root, definition.outputStyles, "output-styles"),
  };
}

function countCommandComponents(root: string, declaration: unknown): number {
  if (declaration === undefined) return countMarkdownComponent(root, undefined, "commands");
  const entries = Array.isArray(declaration) ? declaration : [declaration];
  let total = 0;
  for (const entry of entries) {
    if (typeof entry === "string") {
      total += countMarkdownComponent(root, entry, "commands");
      continue;
    }
    if (!isRecord(entry)) continue;
    if (typeof entry.content === "string") {
      total += 1;
      continue;
    }
    if (typeof entry.source === "string") {
      total += countMarkdownComponent(root, entry.source, "commands");
    }
  }
  return total;
}

function countMarkdownComponent(
  root: string,
  declaration: unknown,
  fallback: string,
  exactName?: string,
  extension = ".md",
): number {
  const paths = declaredPaths(declaration);
  if (paths.length === 0) paths.push(fallback);
  const files = new Set<string>();
  for (const relative of paths) {
    const path = safePluginPath(root, relative);
    if (!path) continue;
    walk(path, (file) => {
      if (exactName ? basename(file) === exactName : extname(file) === extension) files.add(file);
    });
  }
  return files.size;
}

function countObjectEntries(
  root: string,
  declaration: unknown,
  fallback: string,
  counter: (value: unknown) => number,
): number {
  if (declaration !== undefined && typeof declaration !== "string" && !Array.isArray(declaration)) {
    return counter(declaration);
  }
  let total = 0;
  const values = Array.isArray(declaration) ? declaration : declaration === undefined ? [fallback] : [declaration];
  for (const value of values) {
    if (typeof value === "string") {
      const path = safePluginPath(root, value);
      if (path) total += counter(readJSONValue(path));
    } else {
      total += counter(value);
    }
  }
  return total;
}

function countMapKeys(value: unknown): number {
  if (!isRecord(value)) return 0;
  const nested = value.mcpServers ?? value.lspServers;
  return isRecord(nested) ? Object.keys(nested).length : Object.keys(value).length;
}

function countHookHandlers(value: unknown): number {
  if (!isRecord(value)) return 0;
  const root = isRecord(value.hooks) ? value.hooks : value;
  let total = 0;
  for (const groups of Object.values(root)) {
    if (!Array.isArray(groups)) continue;
    for (const group of groups) {
      if (isRecord(group) && Array.isArray(group.hooks)) total += group.hooks.length;
    }
  }
  return total;
}

function declaredPaths(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (!Array.isArray(value)) return [];
  return value.filter((entry): entry is string => typeof entry === "string");
}

function safePluginPath(root: string, relative: string): string | undefined {
  const resolvedRoot = resolve(root);
  const path = resolve(resolvedRoot, relative);
  const prefix = resolvedRoot.endsWith("/") ? resolvedRoot : `${resolvedRoot}/`;
  return path === resolvedRoot || path.startsWith(prefix) ? path : undefined;
}

function walk(path: string, onFile: (path: string) => void) {
  let stat;
  try {
    stat = statSync(path);
  } catch {
    return;
  }
  if (stat.isFile()) {
    onFile(path);
    return;
  }
  if (!stat.isDirectory()) return;
  let entries;
  try {
    entries = readdirSync(path, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (entry.isSymbolicLink()) continue;
    walk(join(path, entry.name), onFile);
  }
}

function componentRisks(components: PluginComponentSummary): PluginListItem["risks"] {
  const risks: PluginListItem["risks"] = [];
  if (components.hooks > 0) risks.push("hooks");
  if (components.mcpServers > 0) risks.push("mcp");
  if (components.monitors > 0) risks.push("monitors");
  if (components.channels > 0) risks.push("channels");
  return risks;
}

function readJSONObject(path: string): Record<string, unknown> | undefined {
  const value = readJSONValue(path);
  return isRecord(value) ? value : undefined;
}

function readJSONValue(path: string): unknown {
  try {
    return JSON.parse(readFileSync(path, "utf8")) as unknown;
  } catch {
    return undefined;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stringValue(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

function booleanValue(value: unknown): boolean | undefined {
  return typeof value === "boolean" ? value : undefined;
}
