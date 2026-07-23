import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { ProvenanceSource, SourcedSettings } from "./effective-config";
import { readInstalledPluginsFile } from "./installed-plugins";
import {
  applySettingsPathOperation,
  planSettingsPathOperation,
  type EditableSettingsScope,
} from "./settings-operations";

export type MarketplaceView = "user" | "project";

export interface MarketplaceDeclaration {
  source: ProvenanceSource;
  scope?: EditableSettingsScope;
  label: string;
  value: Record<string, unknown>;
  editable: boolean;
  effective: boolean;
}

export interface MarketplaceItem {
  name: string;
  sourceLabel: string;
  sourceKind: string;
  sourceValue?: string;
  registered: boolean;
  declared: boolean;
  sourceDrift: boolean;
  seedManaged: boolean;
  installLocation?: string;
  lastUpdated?: string;
  catalogPath?: string;
  catalogDescription?: string;
  catalogVersion?: string;
  pluginCount: number;
  installedPluginCount: number;
  blockedPluginCount: number;
  declarations: MarketplaceDeclaration[];
  issues: string[];
}

export interface MarketplaceInventory {
  view: MarketplaceView;
  marketplaces: MarketplaceItem[];
  registeredCount: number;
  declaredCount: number;
  driftCount: number;
  seedDirectory?: string;
  issues: string[];
}

export type MarketplaceMutationOperation =
  | {
    action: "set";
    scope: EditableSettingsScope;
    name: string;
    source: Record<string, unknown>;
  }
  | {
    action: "remove";
    scope: EditableSettingsScope;
    name: string;
  };

interface RuntimeMarketplace {
  source?: unknown;
  installLocation?: unknown;
  lastUpdated?: unknown;
}

const SOURCE_LABELS: Record<ProvenanceSource, string> = {
  policySettings: "Managed policy",
  flagSettings: "CLI flags",
  localSettings: "Local",
  projectSettings: "Project",
  userSettings: "Global",
};

const SOURCE_SCOPES: Partial<Record<ProvenanceSource, EditableSettingsScope>> = {
  localSettings: "local",
  projectSettings: "project",
  userSettings: "user",
};

export function listMarketplaces(input: {
  userDir: string;
  projectDir?: string;
  view: MarketplaceView;
  settingsSources: SourcedSettings[];
  seedDirectory?: string;
}): MarketplaceInventory {
  const issues: string[] = [];
  const knownPath = join(input.userDir, "plugins", "known_marketplaces.json");
  const known = readObjectFile(knownPath, issues, "marketplace registration");
  const blocklist = readObjectFile(
    join(input.userDir, "plugins", "blocklist.json"),
    issues,
    "plugin blocklist",
  );
  const installed = readInstalledPluginsFile(input.userDir)?.plugins ?? {};
  const declarations = collectDeclarations(input.settingsSources, input.view);
  const names = new Set<string>(input.view === "user"
    ? [...Object.keys(known ?? {}), ...declarations.keys()]
    : [...declarations.keys()]);

  const marketplaces = [...names].map((name): MarketplaceItem => {
    const runtime = asRecord(known?.[name]) as RuntimeMarketplace | undefined;
    const runtimeSource = normalizeSource(runtime?.source);
    const declarationsForName = declarations.get(name) ?? [];
    const effectiveDeclaration = declarationsForName.find((declaration) => declaration.effective)
      ?? declarationsForName[0];
    const declaredSource = normalizeSource(effectiveDeclaration?.value.source);
    const installLocation = stringValue(runtime?.installLocation);
    const catalogPath = installLocation
      ? join(installLocation, ".claude-plugin", "marketplace.json")
      : undefined;
    const catalogIssues: string[] = [];
    const catalog = catalogPath
      ? readObjectFile(catalogPath, catalogIssues, `${name} catalog`)
      : undefined;
    const metadata = asRecord(catalog?.metadata);
    const catalogPlugins = Array.isArray(catalog?.plugins) ? catalog.plugins : [];
    const installedPluginCount = Object.entries(installed)
      .filter(([id, records]) =>
        id.endsWith(`@${name}`) && records.some((record) => record.installPath))
      .length;
    const blockedPluginCount = Array.isArray(blocklist?.plugins)
      ? blocklist.plugins.filter((entry) =>
        stringValue(asRecord(entry)?.plugin)?.endsWith(`@${name}`)).length
      : 0;
    const source = runtimeSource ?? declaredSource;
    const sourceDrift = Boolean(
      runtimeSource && declaredSource && !sameSource(runtimeSource.raw, declaredSource.raw),
    );
    const itemIssues = [...catalogIssues];
    if (declarationsForName.length > 0 && !runtime) {
      itemIssues.push("Declared in settings but not registered by Claude Code yet.");
    }
    if (runtime && declarationsForName.length === 0 && name !== "claude-plugins-official") {
      itemIssues.push("Registered at runtime without a declaration in the selected scope.");
    }
    if (sourceDrift) {
      itemIssues.push("The registered source differs from the effective declaration.");
    }
    if (runtime && catalogPath && !catalog) {
      itemIssues.push("The registered catalog clone is missing or unreadable.");
    }
    return {
      name,
      sourceLabel: source?.label ?? "Unknown source",
      sourceKind: source?.kind ?? "unknown",
      sourceValue: source?.value,
      registered: Boolean(runtime),
      declared: declarationsForName.length > 0,
      sourceDrift,
      seedManaged: Boolean(input.seedDirectory && installLocation?.startsWith(input.seedDirectory)),
      installLocation,
      lastUpdated: stringValue(runtime?.lastUpdated),
      catalogPath,
      catalogDescription: stringValue(catalog?.description) ?? stringValue(metadata?.description),
      catalogVersion: stringValue(catalog?.version) ?? stringValue(metadata?.version),
      pluginCount: catalogPlugins.length,
      installedPluginCount,
      blockedPluginCount,
      declarations: declarationsForName,
      issues: itemIssues,
    };
  }).sort((a, b) =>
    Number(b.registered) - Number(a.registered)
    || a.name.localeCompare(b.name)
  );

  return {
    view: input.view,
    marketplaces,
    registeredCount: marketplaces.filter((item) => item.registered).length,
    declaredCount: marketplaces.filter((item) => item.declared).length,
    driftCount: marketplaces.filter((item) => item.issues.length > 0).length,
    seedDirectory: input.seedDirectory,
    issues,
  };
}

export function parseMarketplaceMutationOperation(value: unknown): MarketplaceMutationOperation {
  const record = asRecord(value);
  if (!record) throw new Error("A marketplace operation is required.");
  const action = record.action;
  const scope = record.scope;
  const name = stringValue(record.name);
  if (action !== "set" && action !== "remove") throw new Error("Unsupported marketplace action.");
  if (scope !== "user" && scope !== "project" && scope !== "local") {
    throw new Error("Marketplace scope must be user, project, or local.");
  }
  if (!name || !/^[a-z0-9][a-z0-9-]*$/.test(name)) {
    throw new Error("Marketplace names must use lowercase letters, numbers, and hyphens.");
  }
  if (action === "remove") return { action, scope, name };
  const source = normalizeEditableSource(record.source);
  return { action, scope, name, source };
}

export function planMarketplaceMutation(
  userDir: string,
  projectDir: string | undefined,
  operation: MarketplaceMutationOperation,
) {
  return planSettingsPathOperation(userDir, projectDir, {
    scope: operation.scope,
    path: ["extraKnownMarketplaces", operation.name],
    ...(operation.action === "remove"
      ? { remove: true }
      : { value: { source: operation.source } }),
    summary: operation.action === "remove"
      ? `Remove ${operation.name} marketplace declaration`
      : `${operation.action === "set" ? "Set" : "Update"} ${operation.name} marketplace declaration`,
  });
}

export function applyMarketplaceMutation(
  userDir: string,
  projectDir: string | undefined,
  operation: MarketplaceMutationOperation,
  fingerprint: string,
) {
  return applySettingsPathOperation(
    userDir,
    projectDir,
    planMarketplaceMutation(userDir, projectDir, operation).operation,
    fingerprint,
  );
}

function collectDeclarations(
  settingsSources: SourcedSettings[],
  view: MarketplaceView,
): Map<string, MarketplaceDeclaration[]> {
  const result = new Map<string, MarketplaceDeclaration[]>();
  const visible = view === "user"
    ? new Set<ProvenanceSource>(["policySettings", "userSettings"])
    : new Set<ProvenanceSource>(["localSettings", "projectSettings"]);
  for (const source of settingsSources) {
    if (!visible.has(source.source)) continue;
    const map = asRecord(source.value.extraKnownMarketplaces);
    if (!map) continue;
    for (const [name, raw] of Object.entries(map)) {
      const value = asRecord(raw);
      if (!value) continue;
      const declaration: MarketplaceDeclaration = {
        source: source.source,
        scope: SOURCE_SCOPES[source.source],
        label: SOURCE_LABELS[source.source],
        value,
        editable: source.source !== "policySettings",
        effective: false,
      };
      const entries = result.get(name) ?? [];
      entries.push(declaration);
      result.set(name, entries);
    }
  }
  for (const entries of result.values()) {
    const first = entries[0];
    if (first) first.effective = true;
  }
  return result;
}

function normalizeEditableSource(value: unknown): Record<string, unknown> {
  const source = asRecord(value);
  const kind = stringValue(source?.source);
  if (!source || !kind) throw new Error("A marketplace source type is required.");
  const location = kind === "github"
    ? stringValue(source.repo)
    : kind === "npm"
      ? stringValue(source.package)
      : kind === "hostPattern"
        ? stringValue(source.hostPattern)
        : kind === "pathPattern"
          ? stringValue(source.pathPattern)
          : stringValue(source.url) ?? stringValue(source.path);
  if (!location) throw new Error(`Marketplace source '${kind}' is missing its location.`);
  if (containsSensitiveKey(source)) {
    throw new Error("Credential-bearing marketplace sources cannot be saved through the browser.");
  }
  return source;
}

function normalizeSource(value: unknown) {
  const raw = asRecord(value);
  const kind = stringValue(raw?.source);
  if (!raw || !kind) return undefined;
  const location = stringValue(raw.repo)
    ?? stringValue(raw.url)
    ?? stringValue(raw.path)
    ?? stringValue(raw.package)
    ?? stringValue(raw.hostPattern)
    ?? stringValue(raw.pathPattern);
  const ref = stringValue(raw.ref);
  return {
    kind,
    value: location,
    label: location ? `${kind}: ${location}${ref ? ` @ ${ref}` : ""}` : kind,
    raw,
  };
}

function sameSource(a: Record<string, unknown>, b: Record<string, unknown>) {
  return JSON.stringify(sortRecord(a)) === JSON.stringify(sortRecord(b));
}

function sortRecord(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortRecord);
  const record = asRecord(value);
  if (!record) return value;
  return Object.fromEntries(
    Object.keys(record).sort().map((key) => [key, sortRecord(record[key])]),
  );
}

function readObjectFile(
  path: string,
  issues: string[],
  label: string,
): Record<string, unknown> | undefined {
  if (!existsSync(path)) return undefined;
  try {
    return asRecord(JSON.parse(readFileSync(path, "utf8")));
  } catch {
    issues.push(`Could not parse ${label} at ${path}.`);
    return undefined;
  }
}

function containsSensitiveKey(value: Record<string, unknown>) {
  return Object.keys(value).some((key) =>
    /(?:authorization|cookie|credential|password|secret|token|api[_-]?key)/i.test(key));
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

function stringValue(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}
