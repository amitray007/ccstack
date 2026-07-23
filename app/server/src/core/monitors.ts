import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type { ProvenanceSource } from "./effective-config";
import type { InstalledPluginRecord } from "./installed-plugins";
import type { PluginListItem } from "./plugins";

export type MonitorInstallScope = "user" | "project" | "local" | "managed";
export type MonitorDiagnosticSeverity = "info" | "warning" | "error";

export interface MonitorDiagnostic {
  code: string;
  severity: MonitorDiagnosticSeverity;
  message: string;
}

export interface MonitorListItem {
  id: string;
  name: string;
  command: string;
  description: string;
  when: "always" | `on-skill-invoke:${string}`;
  pluginId: string;
  pluginName: string;
  pluginDisplayName: string;
  pluginDescription?: string;
  marketplace: string;
  installScope: MonitorInstallScope;
  installPath: string;
  sourcePath: string;
  sourceKind: "plugin-manifest" | "plugin-file";
  authoredByCcstack: boolean;
  authoredSourcePath?: string;
  configuredState: PluginListItem["configuredState"];
  effectiveEnabled: boolean;
  winningSource?: ProvenanceSource;
  canToggle: boolean;
  toggleReason?: string;
  bareRelativeCommand: boolean;
  valid: boolean;
  diagnostics: MonitorDiagnostic[];
}

export interface MonitorInventoryIssue extends MonitorDiagnostic {
  pluginId?: string;
  path?: string;
}

export interface MonitorInventory {
  monitors: MonitorListItem[];
  issues: MonitorInventoryIssue[];
}

const MONITOR_FIELDS = new Set(["name", "command", "description", "when"]);

export function listMonitors(input: {
  plugins: PluginListItem[];
}): MonitorInventory {
  const monitors: MonitorListItem[] = [];
  const issues: MonitorInventoryIssue[] = [];

  for (const plugin of input.plugins) {
    if (!plugin.installed) continue;
    for (const install of plugin.installs) {
      if (!isMonitorInstallScope(install.scope)) continue;
      const loaded = loadMonitorDeclaration(plugin, install);
      issues.push(...loaded.issues);
      for (const entry of loaded.entries) {
        const item = monitorListItem(plugin, install, entry);
        monitors.push(item);
      }
    }
  }

  monitors.sort((a, b) =>
    scopeOrder(a.installScope) - scopeOrder(b.installScope) ||
    a.pluginDisplayName.localeCompare(b.pluginDisplayName) ||
    a.name.localeCompare(b.name)
  );
  return { monitors, issues };
}

interface LoadedMonitor {
  value: unknown;
  sourcePath: string;
  sourceKind: MonitorListItem["sourceKind"];
}

function loadMonitorDeclaration(
  plugin: PluginListItem,
  install: InstalledPluginRecord,
): { entries: LoadedMonitor[]; issues: MonitorInventoryIssue[] } {
  const issues: MonitorInventoryIssue[] = [];
  const pluginRoot = install.installPath;
  const manifestPath = join(pluginRoot, ".claude-plugin", "plugin.json");
  const manifest = readJSONObject(manifestPath) ?? {};
  const experimental = isRecord(manifest.experimental) ? manifest.experimental : undefined;
  const hasExperimental = experimental !== undefined &&
    Object.prototype.hasOwnProperty.call(experimental, "monitors");
  const hasTopLevel = Object.prototype.hasOwnProperty.call(manifest, "monitors");
  const fallbackPath = join(pluginRoot, "monitors", "monitors.json");

  if ((hasExperimental || hasTopLevel) && existsSync(fallbackPath)) {
    issues.push({
      code: "folder-shadowed-by-manifest",
      severity: "warning",
      message: `${plugin.displayName} declares monitors in its manifest, so monitors/monitors.json is ignored.`,
      pluginId: plugin.id,
      path: fallbackPath,
    });
  }

  const declaration = hasExperimental
    ? experimental!.monitors
    : hasTopLevel
      ? manifest.monitors
      : existsSync(fallbackPath)
        ? "./monitors/monitors.json"
        : undefined;
  if (declaration === undefined || declaration === null) return { entries: [], issues };

  let sourcePath = manifestPath;
  let sourceKind: MonitorListItem["sourceKind"] = "plugin-manifest";
  let value: unknown = declaration;
  if (typeof declaration === "string") {
    const path = safePluginPath(pluginRoot, declaration);
    if (!path) {
      issues.push({
        code: "unsafe-monitor-path",
        severity: "error",
        message: `${plugin.displayName} declares a monitor path outside its plugin root.`,
        pluginId: plugin.id,
        path: manifestPath,
      });
      return { entries: [], issues };
    }
    sourcePath = path;
    sourceKind = "plugin-file";
    value = readJSONValue(path);
  }

  if (!Array.isArray(value)) {
    issues.push({
      code: "invalid-monitor-list",
      severity: "error",
      message: `${plugin.displayName} monitor configuration must be a JSON array.`,
      pluginId: plugin.id,
      path: sourcePath,
    });
    return { entries: [], issues };
  }

  const entries = value.map((entry) => ({ value: entry, sourcePath, sourceKind }));
  const names = new Set<string>();
  for (const entry of value) {
    if (!isRecord(entry) || typeof entry.name !== "string") continue;
    if (names.has(entry.name)) {
      issues.push({
        code: "duplicate-monitor-name",
        severity: "error",
        message: `${plugin.displayName} declares the monitor name '${entry.name}' more than once.`,
        pluginId: plugin.id,
        path: sourcePath,
      });
    }
    names.add(entry.name);
  }
  return { entries, issues };
}

function monitorListItem(
  plugin: PluginListItem,
  install: InstalledPluginRecord,
  loaded: LoadedMonitor,
): MonitorListItem {
  const diagnostics: MonitorDiagnostic[] = [];
  const value = isRecord(loaded.value) ? loaded.value : {};
  if (!isRecord(loaded.value)) diagnostics.push({
    code: "invalid-monitor",
    severity: "error",
    message: "Monitor entries must be JSON objects.",
  });

  const name = requiredString(value.name, "name", diagnostics);
  const command = requiredString(value.command, "command", diagnostics);
  const description = requiredString(value.description, "description", diagnostics);
  const when = monitorWhen(value.when, diagnostics);
  const unknownFields = Object.keys(value).filter((key) => !MONITOR_FIELDS.has(key));
  if (unknownFields.length > 0) diagnostics.push({
    code: "unknown-monitor-fields",
    severity: "error",
    message: `Unknown monitor fields: ${unknownFields.join(", ")}.`,
  });
  const manifest = readJSONObject(join(install.installPath, ".claude-plugin", "plugin.json"));
  const ccstack = isRecord(manifest?.ccstack) ? manifest.ccstack : undefined;
  const authoredByCcstack = ccstack?.kind === "custom-monitor";
  const sourceRoot = authoredByCcstack && typeof ccstack?.sourceRoot === "string"
    ? ccstack.sourceRoot
    : undefined;

  const bareRelativeCommand = /(^|\s)(?:\.{1,2}\/)[^\s]+/.test(command) &&
    !command.includes("${CLAUDE_PLUGIN_ROOT}");
  if (bareRelativeCommand) diagnostics.push({
    code: "relative-monitor-command",
    severity: "warning",
    message: "Relative monitor commands run from the session directory. Use ${CLAUDE_PLUGIN_ROOT} or an absolute path.",
  });
  if (install.scope === "managed") diagnostics.push({
    code: "managed-monitor",
    severity: "info",
    message: "Organization policy owns this plugin and its monitor state.",
  });

  return {
    id: `${plugin.id}:${install.scope}:${name || "invalid"}`,
    name: name || "Invalid monitor",
    command,
    description,
    when,
    pluginId: plugin.id,
    pluginName: plugin.name,
    pluginDisplayName: plugin.displayName,
    pluginDescription: plugin.description,
    marketplace: plugin.marketplace,
    installScope: install.scope as MonitorInstallScope,
    installPath: install.installPath,
    sourcePath: loaded.sourcePath,
    sourceKind: loaded.sourceKind,
    authoredByCcstack,
    authoredSourcePath: sourceRoot
      ? join(sourceRoot, "plugins", plugin.name, "monitors", "monitors.json")
      : undefined,
    configuredState: plugin.configuredState,
    effectiveEnabled: plugin.effectiveEnabled,
    winningSource: plugin.winningSource,
    canToggle: install.scope !== "managed",
    toggleReason: install.scope === "managed"
      ? "Organization policy owns this plugin installation."
      : undefined,
    bareRelativeCommand,
    valid: diagnostics.every((diagnostic) => diagnostic.severity !== "error"),
    diagnostics,
  };
}

function requiredString(
  value: unknown,
  field: string,
  diagnostics: MonitorDiagnostic[],
): string {
  if (typeof value === "string" && value.trim().length > 0) return value;
  diagnostics.push({
    code: `missing-${field}`,
    severity: "error",
    message: `Monitor ${field} is required.`,
  });
  return "";
}

function monitorWhen(
  value: unknown,
  diagnostics: MonitorDiagnostic[],
): MonitorListItem["when"] {
  if (value === undefined || value === "always") return "always";
  if (
    typeof value === "string" &&
    value.startsWith("on-skill-invoke:") &&
    value.slice("on-skill-invoke:".length).trim().length > 0
  ) return value as `on-skill-invoke:${string}`;
  diagnostics.push({
    code: "invalid-when",
    severity: "error",
    message: "Monitor when must be 'always' or 'on-skill-invoke:<skill>'.",
  });
  return "always";
}

function isMonitorInstallScope(value: string): value is MonitorInstallScope {
  return value === "user" || value === "project" || value === "local" || value === "managed";
}

function scopeOrder(scope: MonitorInstallScope) {
  return scope === "user" ? 0 : scope === "project" ? 1 : scope === "local" ? 2 : 3;
}

function safePluginPath(root: string, relative: string): string | undefined {
  const resolvedRoot = resolve(root);
  const path = resolve(resolvedRoot, relative);
  const prefix = resolvedRoot.endsWith("/") ? resolvedRoot : `${resolvedRoot}/`;
  return path === resolvedRoot || path.startsWith(prefix) ? path : undefined;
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
