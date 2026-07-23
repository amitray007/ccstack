import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type { ProvenanceSource, SourcedSettings } from "./effective-config";
import type { InstalledPluginRecord } from "./installed-plugins";
import type { PluginListItem } from "./plugins";

export type ChannelInstallScope = "user" | "project" | "local" | "managed";
export type ChannelDiagnosticSeverity = "info" | "warning" | "error";

export interface ChannelDiagnostic {
  code: string;
  severity: ChannelDiagnosticSeverity;
  message: string;
}

export interface ChannelConfigField {
  key: string;
  type: string;
  title?: string;
  description?: string;
  required: boolean;
  sensitive: boolean;
  multiple: boolean;
}

export interface ChannelListItem {
  id: string;
  server: string;
  displayName: string;
  pluginId: string;
  pluginName: string;
  pluginDisplayName: string;
  pluginDescription?: string;
  marketplace: string;
  installScope: ChannelInstallScope;
  installPath: string;
  sourcePath: string;
  authoredByCcstack: boolean;
  authoredSourcePath?: string;
  configuredState: PluginListItem["configuredState"];
  effectiveEnabled: boolean;
  winningSource?: ProvenanceSource;
  canToggle: boolean;
  toggleReason?: string;
  serverJoinResolves: boolean;
  allowlistState: "default" | "allowed" | "blocked";
  launchTarget: string;
  launchCommand: string;
  configuration: {
    transport: "stdio" | "http" | "unknown";
    command?: string;
    args: string[];
    url?: string;
  };
  configFields: ChannelConfigField[];
  sensitiveConfigKeys: string[];
  valid: boolean;
  diagnostics: ChannelDiagnostic[];
}

export interface ChannelPolicy {
  channelsEnabled?: boolean;
  channelsEnabledSource?: ProvenanceSource;
  allowedChannelPlugins?: Array<{ marketplace: string; plugin: string }>;
  allowedChannelPluginsSource?: ProvenanceSource;
  readOnly: true;
}

export interface ChannelInventory {
  channels: ChannelListItem[];
  policy: ChannelPolicy;
  issues: Array<ChannelDiagnostic & { pluginId?: string; path?: string }>;
  researchPreview: true;
}

export function listChannels(input: {
  plugins: PluginListItem[];
  settingsSources: SourcedSettings[];
}): ChannelInventory {
  const policy = readChannelPolicy(input.settingsSources);
  const channels: ChannelListItem[] = [];
  const issues = deadChannelPolicyIssues(input.settingsSources);

  for (const plugin of input.plugins) {
    if (!plugin.installed) continue;
    for (const install of plugin.installs) {
      if (!isChannelInstallScope(install.scope)) continue;
      const manifestPath = join(install.installPath, ".claude-plugin", "plugin.json");
      const manifest = readJSONObject(manifestPath);
      if (!manifest || !Array.isArray(manifest.channels)) continue;
      const serverDefinitions = readMcpServerDefinitions(install.installPath, manifest);
      for (const [index, declaration] of manifest.channels.entries()) {
        channels.push(channelListItem({
          plugin,
          install,
          manifest,
          manifestPath,
          declaration,
          index,
          serverDefinitions,
          policy,
        }));
      }
    }
  }

  channels.sort((a, b) =>
    scopeOrder(a.installScope) - scopeOrder(b.installScope) ||
    a.pluginDisplayName.localeCompare(b.pluginDisplayName) ||
    a.displayName.localeCompare(b.displayName)
  );
  return { channels, policy, issues, researchPreview: true };
}

function channelListItem(input: {
  plugin: PluginListItem;
  install: InstalledPluginRecord;
  manifest: Record<string, unknown>;
  manifestPath: string;
  declaration: unknown;
  index: number;
  serverDefinitions: Map<string, unknown>;
  policy: ChannelPolicy;
}): ChannelListItem {
  const diagnostics: ChannelDiagnostic[] = [];
  const value = isRecord(input.declaration) ? input.declaration : {};
  if (!isRecord(input.declaration)) diagnostics.push({
    code: "invalid-channel",
    severity: "error",
    message: "Channel declarations must be JSON objects.",
  });
  const server = typeof value.server === "string" && value.server.trim()
    ? value.server
    : "";
  if (!server) diagnostics.push({
    code: "missing-channel-server",
    severity: "error",
    message: "Channel server is required.",
  });
  const displayName = typeof value.displayName === "string" && value.displayName.trim()
    ? value.displayName
    : server || "Invalid channel";
  const unknownFields = Object.keys(value).filter((key) =>
    key !== "server" && key !== "displayName" && key !== "userConfig"
  );
  if (unknownFields.length > 0) diagnostics.push({
    code: "unknown-channel-fields",
    severity: "error",
    message: `Unknown channel fields: ${unknownFields.join(", ")}.`,
  });

  const serverJoinResolves = server !== "" && input.serverDefinitions.has(server);
  if (!serverJoinResolves) diagnostics.push({
    code: "missing-channel-mcp-server",
    severity: "error",
    message: `Channel server '${server || "(missing)"}' does not match an MCP server in this plugin.`,
  });
  const configFields = readConfigFields(value.userConfig, diagnostics);
  const allowlistState = channelAllowlistState(
    input.policy.allowedChannelPlugins,
    input.plugin.name,
    input.plugin.marketplace,
  );
  if (allowlistState === "blocked") diagnostics.push({
    code: "channel-blocked-by-allowlist",
    severity: "warning",
    message: "Organization policy does not allow this plugin as a channel.",
  });
  if (input.policy.channelsEnabled === false) diagnostics.push({
    code: "channels-disabled-by-policy",
    severity: "warning",
    message: "Organization policy disables inbound channel events.",
  });

  const ccstack = isRecord(input.manifest.ccstack) ? input.manifest.ccstack : undefined;
  const authoredByCcstack = ccstack?.kind === "custom-channel";
  const sourceRoot = authoredByCcstack && typeof ccstack?.sourceRoot === "string"
    ? ccstack.sourceRoot
    : undefined;
  const launchTarget = `plugin:${input.plugin.name}@${input.plugin.marketplace}`;
  const configuration = safeServerConfiguration(input.serverDefinitions.get(server));

  return {
    id: `${input.plugin.id}:${input.install.scope}:${server || input.index}`,
    server,
    displayName,
    pluginId: input.plugin.id,
    pluginName: input.plugin.name,
    pluginDisplayName: input.plugin.displayName,
    pluginDescription: input.plugin.description,
    marketplace: input.plugin.marketplace,
    installScope: input.install.scope as ChannelInstallScope,
    installPath: input.install.installPath,
    sourcePath: input.manifestPath,
    authoredByCcstack,
    authoredSourcePath: sourceRoot
      ? join(sourceRoot, "plugins", input.plugin.name, ".claude-plugin", "plugin.json")
      : undefined,
    configuredState: input.plugin.configuredState,
    effectiveEnabled: input.plugin.effectiveEnabled,
    winningSource: input.plugin.winningSource,
    canToggle: input.install.scope !== "managed",
    toggleReason: input.install.scope === "managed"
      ? "Organization policy owns this plugin installation."
      : undefined,
    serverJoinResolves,
    allowlistState,
    launchTarget,
    launchCommand: `claude --channels ${launchTarget}`,
    configuration,
    configFields,
    sensitiveConfigKeys: configFields.filter((field) => field.sensitive).map((field) => field.key),
    valid: diagnostics.every((diagnostic) => diagnostic.severity !== "error"),
    diagnostics,
  };
}

function readConfigFields(
  raw: unknown,
  diagnostics: ChannelDiagnostic[],
): ChannelConfigField[] {
  if (raw === undefined) return [];
  if (!isRecord(raw)) {
    diagnostics.push({
      code: "invalid-channel-user-config",
      severity: "error",
      message: "Channel userConfig must be an object.",
    });
    return [];
  }
  const fields: ChannelConfigField[] = [];
  for (const [key, entry] of Object.entries(raw)) {
    if (!/^[A-Za-z_]\w*$/.test(key) || !isRecord(entry)) {
      diagnostics.push({
        code: "invalid-channel-config-field",
        severity: "error",
        message: `Channel configuration key '${key}' is invalid.`,
      });
      continue;
    }
    fields.push({
      key,
      type: typeof entry.type === "string" ? entry.type : "string",
      title: typeof entry.title === "string" ? entry.title : undefined,
      description: typeof entry.description === "string" ? entry.description : undefined,
      required: entry.required === true,
      sensitive: entry.sensitive === true,
      multiple: entry.multiple === true,
    });
  }
  return fields;
}

function readChannelPolicy(sources: SourcedSettings[]): ChannelPolicy {
  const source = sources.find((entry) => entry.source === "policySettings");
  const allowed = Array.isArray(source?.value.allowedChannelPlugins)
    ? source.value.allowedChannelPlugins.flatMap((entry) =>
      isRecord(entry) && typeof entry.marketplace === "string" && typeof entry.plugin === "string"
        ? [{ marketplace: entry.marketplace, plugin: entry.plugin }]
        : []
    )
    : undefined;
  return {
    channelsEnabled: typeof source?.value.channelsEnabled === "boolean"
      ? source.value.channelsEnabled
      : undefined,
    channelsEnabledSource: typeof source?.value.channelsEnabled === "boolean"
      ? "policySettings"
      : undefined,
    allowedChannelPlugins: allowed,
    allowedChannelPluginsSource: allowed ? "policySettings" : undefined,
    readOnly: true,
  };
}

function deadChannelPolicyIssues(sources: SourcedSettings[]) {
  return sources.flatMap((source) => {
    if (source.source === "policySettings") return [];
    return ["channelsEnabled", "allowedChannelPlugins"].flatMap((key) =>
      Object.prototype.hasOwnProperty.call(source.value, key)
        ? [{
            code: "dead-channel-policy",
            severity: "warning" as const,
            message: `${key} in ${source.source} is inert; Claude reads this key from managed policy only.`,
          }]
        : []
    );
  });
}

function channelAllowlistState(
  allowed: ChannelPolicy["allowedChannelPlugins"],
  plugin: string,
  marketplace: string,
): ChannelListItem["allowlistState"] {
  if (allowed === undefined) return "default";
  return allowed.some((entry) => entry.plugin === plugin && entry.marketplace === marketplace)
    ? "allowed"
    : "blocked";
}

function readMcpServerDefinitions(
  pluginRoot: string,
  manifest: Record<string, unknown>,
): Map<string, unknown> {
  let value = manifest.mcpServers;
  if (typeof value === "string") {
    const path = safePluginPath(pluginRoot, value);
    value = path ? readJSONValue(path) : undefined;
  }
  if (!isRecord(value)) {
    const fallback = join(pluginRoot, ".mcp.json");
    value = existsSync(fallback) ? readJSONValue(fallback) : undefined;
  }
  if (!isRecord(value)) return new Map();
  const map = isRecord(value.mcpServers) ? value.mcpServers : value;
  return new Map(Object.entries(map));
}

function safeServerConfiguration(value: unknown): ChannelListItem["configuration"] {
  if (!isRecord(value)) return { transport: "unknown", args: [] };
  const type = value.type;
  const url = typeof value.url === "string" ? value.url : undefined;
  const command = typeof value.command === "string" ? value.command : undefined;
  const args = Array.isArray(value.args)
    ? value.args.filter((entry): entry is string => typeof entry === "string")
    : [];
  if (type === "http" || type === "sse" || url) {
    return { transport: "http", url, args: [] };
  }
  if (command) return { transport: "stdio", command, args };
  return { transport: "unknown", args: [] };
}

function isChannelInstallScope(value: string): value is ChannelInstallScope {
  return value === "user" || value === "project" || value === "local" || value === "managed";
}

function scopeOrder(scope: ChannelInstallScope) {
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
