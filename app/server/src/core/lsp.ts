import { accessSync, constants, existsSync, readFileSync } from "node:fs";
import { delimiter, isAbsolute, join, resolve } from "node:path";
import type { ProvenanceSource } from "./effective-config";
import type { InstalledPluginRecord } from "./installed-plugins";
import type { PluginListItem } from "./plugins";

export type LspInstallScope = "user" | "project" | "local" | "managed";
export type LspDiagnosticSeverity = "info" | "warning" | "error";

export interface LspDiagnostic {
  code: string;
  severity: LspDiagnosticSeverity;
  message: string;
}

export interface LspExtensionMapping {
  extension: string;
  language: string;
}

export interface LspBinaryResolution {
  status: "available" | "missing" | "unknown";
  path?: string;
  reason?: string;
}

export interface LspServerConfiguration {
  command?: string;
  args: string[];
  transport: "stdio" | "socket" | "unknown";
  extensions: LspExtensionMapping[];
  envKeys: string[];
  workspaceFolder?: string;
  startupTimeout?: number;
  shutdownTimeout?: number;
  restartOnCrash?: boolean;
  maxRestarts?: number;
  diagnostics?: boolean;
  hasInitializationOptions: boolean;
  hasSettings: boolean;
  unknownFields: string[];
}

export interface LspServerListItem {
  id: string;
  name: string;
  pluginId: string;
  pluginName: string;
  pluginDisplayName: string;
  pluginDescription?: string;
  marketplace: string;
  installScope: LspInstallScope;
  installPath: string;
  sourcePath: string;
  sourceKind: "marketplace" | "plugin-manifest" | "plugin-file";
  authoredByCcstack: boolean;
  authoredSourcePath?: string;
  configuredState: PluginListItem["configuredState"];
  effectiveEnabled: boolean;
  winningSource?: ProvenanceSource;
  canToggle: boolean;
  toggleReason?: string;
  configuration: LspServerConfiguration;
  binary: LspBinaryResolution;
  valid: boolean;
  conflicts: string[];
  diagnostics: LspDiagnostic[];
}

export interface LspRecommendationState {
  status: "enabled" | "explicitly-disabled" | "auto-disabled";
  ignoredCount: number;
  neverPlugins: string[];
  readOnly: true;
}

export interface LspInventoryIssue {
  code: string;
  severity: LspDiagnosticSeverity;
  message: string;
  pluginId?: string;
  path?: string;
}

export interface LspInventory {
  servers: LspServerListItem[];
  issues: LspInventoryIssue[];
  recommendation: LspRecommendationState;
}

interface LoadedDefinition {
  name: string;
  value: unknown;
  sourcePath: string;
  sourceKind: LspServerListItem["sourceKind"];
}

interface LoadedDefinitions {
  definitions: LoadedDefinition[];
  issues: LspInventoryIssue[];
}

const SERVER_FIELDS = new Set([
  "command",
  "extensionToLanguage",
  "args",
  "transport",
  "env",
  "initializationOptions",
  "settings",
  "workspaceFolder",
  "startupTimeout",
  "shutdownTimeout",
  "restartOnCrash",
  "maxRestarts",
  "diagnostics",
]);

export function listLspServers(input: {
  userDir: string;
  projectDir?: string;
  plugins: PluginListItem[];
  pathEnv?: string;
}): LspInventory {
  const issues: LspInventoryIssue[] = [];
  const servers: LspServerListItem[] = [];

  for (const plugin of input.plugins) {
    if (!plugin.installed) continue;
    for (const install of plugin.installs) {
      if (!isLspInstallScope(install.scope)) continue;
      const loaded = loadPluginDefinitions(input.userDir, plugin, install);
      issues.push(...loaded.issues);
      for (const definition of loaded.definitions) {
        servers.push(toListItem({
          plugin,
          install,
          definition,
          projectDir: input.projectDir,
          pathEnv: input.pathEnv ?? process.env.PATH ?? "",
        }));
      }
    }
  }

  applyExtensionConflicts(servers);
  servers.sort((a, b) =>
    scopeOrder(a.installScope) - scopeOrder(b.installScope) ||
    a.pluginDisplayName.localeCompare(b.pluginDisplayName) ||
    a.name.localeCompare(b.name)
  );

  return {
    servers,
    issues,
    recommendation: readRecommendationState(input.userDir),
  };
}

function loadPluginDefinitions(
  userDir: string,
  plugin: PluginListItem,
  install: InstalledPluginRecord,
): LoadedDefinitions {
  const issues: LspInventoryIssue[] = [];
  const manifestPath = join(install.installPath, ".claude-plugin", "plugin.json");
  const manifest = readJSONObject(manifestPath) ?? {};
  const marketplacePath = join(
    userDir,
    "plugins",
    "marketplaces",
    plugin.marketplace,
    ".claude-plugin",
    "marketplace.json",
  );
  const marketplace = readJSONObject(marketplacePath);
  const marketplaceEntry = Array.isArray(marketplace?.plugins)
    ? marketplace.plugins.find((entry) => isRecord(entry) && entry.name === plugin.name)
    : undefined;
  const entry = isRecord(marketplaceEntry) ? marketplaceEntry : {};
  const manifestOwnsDeclaration = Object.prototype.hasOwnProperty.call(manifest, "lspServers");
  const marketplaceOwnsDeclaration = Object.prototype.hasOwnProperty.call(entry, "lspServers");
  const declaration = manifestOwnsDeclaration
    ? manifest.lspServers
    : marketplaceOwnsDeclaration
      ? entry.lspServers
      : undefined;
  const declarationSourcePath = manifestOwnsDeclaration ? manifestPath : marketplacePath;
  const declarationSourceKind: LspServerListItem["sourceKind"] =
    manifestOwnsDeclaration ? "plugin-manifest" : "marketplace";

  if (declaration === null) return { definitions: [], issues };
  if (declaration === undefined) {
    const fallback = join(install.installPath, ".lsp.json");
    if (!existsSync(fallback)) return { definitions: [], issues };
    return loadPathDefinition(fallback, install.installPath, plugin.id, "plugin-file");
  }

  return loadDeclaration(
    declaration,
    install.installPath,
    plugin.id,
    declarationSourcePath,
    declarationSourceKind,
  );
}

function loadDeclaration(
  declaration: unknown,
  pluginRoot: string,
  pluginId: string,
  sourcePath: string,
  sourceKind: LspServerListItem["sourceKind"],
): LoadedDefinitions {
  if (typeof declaration === "string") {
    const path = safePluginPath(pluginRoot, declaration);
    if (!path) {
      return {
        definitions: [],
        issues: [{
          code: "unsafe-lsp-path",
          severity: "error",
          message: `Plugin '${pluginId}' declares an LSP path outside its plugin root.`,
          pluginId,
          path: sourcePath,
        }],
      };
    }
    return loadPathDefinition(path, pluginRoot, pluginId, "plugin-file");
  }

  if (Array.isArray(declaration)) {
    const definitions = new Map<string, LoadedDefinition>();
    const issues: LspInventoryIssue[] = [];
    for (const entry of declaration) {
      const loaded = loadDeclaration(entry, pluginRoot, pluginId, sourcePath, sourceKind);
      issues.push(...loaded.issues);
      for (const definition of loaded.definitions) definitions.set(definition.name, definition);
    }
    return { definitions: [...definitions.values()], issues };
  }

  if (!isRecord(declaration)) {
    return {
      definitions: [],
      issues: [{
        code: "invalid-lsp-declaration",
        severity: "error",
        message: `Plugin '${pluginId}' has an invalid lspServers declaration.`,
        pluginId,
        path: sourcePath,
      }],
    };
  }

  return {
    definitions: Object.entries(serverMap(declaration)).map(([name, value]) => ({
      name,
      value,
      sourcePath,
      sourceKind,
    })),
    issues: [],
  };
}

function loadPathDefinition(
  path: string,
  pluginRoot: string,
  pluginId: string,
  sourceKind: LspServerListItem["sourceKind"],
): LoadedDefinitions {
  if (!safePluginPath(pluginRoot, path, true)) {
    return {
      definitions: [],
      issues: [{
        code: "unsafe-lsp-path",
        severity: "error",
        message: `Plugin '${pluginId}' declares an LSP path outside its plugin root.`,
        pluginId,
        path,
      }],
    };
  }
  const value = readJSONValue(path);
  if (!isRecord(value)) {
    return {
      definitions: [],
      issues: [{
        code: "invalid-lsp-file",
        severity: "error",
        message: `Could not parse the LSP configuration for plugin '${pluginId}'.`,
        pluginId,
        path,
      }],
    };
  }
  return {
    definitions: Object.entries(serverMap(value)).map(([name, entry]) => ({
      name,
      value: entry,
      sourcePath: path,
      sourceKind,
    })),
    issues: [],
  };
}

function toListItem(input: {
  plugin: PluginListItem;
  install: InstalledPluginRecord;
  definition: LoadedDefinition;
  projectDir?: string;
  pathEnv: string;
}): LspServerListItem {
  const diagnostics: LspDiagnostic[] = [];
  const manifest = readJSONObject(join(input.install.installPath, ".claude-plugin", "plugin.json"));
  const ccstackMetadata = isRecord(manifest?.ccstack) ? manifest.ccstack : undefined;
  const authoredByCcstack = ccstackMetadata?.kind === "custom-lsp";
  const authoredSourcePath = authoredByCcstack && typeof ccstackMetadata?.sourceRoot === "string"
    ? ccstackMetadata.sourceRoot
    : undefined;
  const value = isRecord(input.definition.value) ? input.definition.value : {};
  if (!isRecord(input.definition.value)) {
    diagnostics.push({
      code: "invalid-server-definition",
      severity: "error",
      message: "The server definition must be a JSON object.",
    });
  }

  const command = typeof value.command === "string" && value.command.length > 0
    ? value.command
    : undefined;
  if (!command) diagnostics.push({
    code: "missing-command",
    severity: "error",
    message: "The server is missing its required command.",
  });
  if (command?.includes(" ") && !command.startsWith("/")) diagnostics.push({
    code: "command-contains-arguments",
    severity: "error",
    message: "Command should not contain spaces. Put command arguments in the args array.",
  });

  const extensionRecord = isStringRecord(value.extensionToLanguage)
    ? value.extensionToLanguage
    : undefined;
  if (!extensionRecord || Object.keys(extensionRecord).length === 0) diagnostics.push({
    code: "missing-extension-map",
    severity: "error",
    message: "The server needs at least one extensionToLanguage mapping.",
  });
  const extensions = Object.entries(extensionRecord ?? {}).map(([extension, language]) => ({
    extension,
    language,
  }));
  const caseCollisions = new Map<string, string[]>();
  for (const mapping of extensions) {
    const key = mapping.extension.toLowerCase();
    const group = caseCollisions.get(key) ?? [];
    group.push(mapping.extension);
    caseCollisions.set(key, group);
  }
  for (const [extension, variants] of caseCollisions) {
    if (variants.length < 2) continue;
    diagnostics.push({
      code: "case-colliding-extension",
      severity: "warning",
      message: `${variants.join(" and ")} collapse to the same case-insensitive extension (${extension}).`,
    });
  }

  const unknownFields = Object.keys(value).filter((field) => !SERVER_FIELDS.has(field)).sort();
  if (unknownFields.length > 0) diagnostics.push({
    code: "unknown-server-fields",
    severity: "error",
    message: `Unknown LSP fields are rejected by Claude: ${unknownFields.join(", ")}.`,
  });

  const args = Array.isArray(value.args) && value.args.every((entry) => typeof entry === "string")
    ? value.args as string[]
    : [];
  if (value.args !== undefined && args.length !== (Array.isArray(value.args) ? value.args.length : -1)) {
    diagnostics.push({ code: "invalid-args", severity: "error", message: "args must be an array of strings." });
  }
  const transport = value.transport === undefined || value.transport === "stdio"
    ? "stdio"
    : value.transport === "socket"
      ? "socket"
      : "unknown";
  if (transport === "unknown") diagnostics.push({
    code: "invalid-transport",
    severity: "error",
    message: "transport must be stdio or socket.",
  });
  if (transport === "socket") diagnostics.push({
    code: "socket-unverified",
    severity: "warning",
    message: "Claude accepts socket transport in the schema, but ccstack has not verified its runtime behavior.",
  });

  validateOptionalFields(value, diagnostics);
  const env = isStringRecord(value.env) ? value.env : {};
  const valid = !diagnostics.some((diagnostic) => diagnostic.severity === "error");
  const binary = resolveBinary({
    command,
    pluginRoot: input.install.installPath,
    projectDir: input.projectDir,
    pathEnv: input.pathEnv,
    envOverridesPath: Object.prototype.hasOwnProperty.call(env, "PATH"),
  });
  if (input.plugin.effectiveEnabled && valid && binary.status === "missing") diagnostics.push({
    code: "missing-binary",
    severity: "error",
    message: `The enabled plugin cannot find '${command}' on PATH. Install the language server binary separately.`,
  });

  return {
    id: `${input.plugin.id}:${input.install.scope}:${input.install.installPath}:${input.definition.name}`,
    name: input.definition.name,
    pluginId: input.plugin.id,
    pluginName: input.plugin.name,
    pluginDisplayName: input.plugin.displayName,
    pluginDescription: input.plugin.description,
    marketplace: input.plugin.marketplace,
    installScope: input.install.scope as LspInstallScope,
    installPath: input.install.installPath,
    sourcePath: input.definition.sourcePath,
    sourceKind: input.definition.sourceKind,
    authoredByCcstack,
    authoredSourcePath,
    configuredState: input.plugin.configuredState,
    effectiveEnabled: input.plugin.effectiveEnabled,
    winningSource: input.plugin.winningSource,
    canToggle: input.install.scope !== "managed",
    toggleReason: input.install.scope === "managed"
      ? "Organization policy owns this plugin installation."
      : undefined,
    configuration: {
      command,
      args,
      transport,
      extensions,
      envKeys: Object.keys(env).sort(),
      workspaceFolder: typeof value.workspaceFolder === "string" ? value.workspaceFolder : undefined,
      startupTimeout: positiveInteger(value.startupTimeout),
      shutdownTimeout: positiveInteger(value.shutdownTimeout),
      restartOnCrash: typeof value.restartOnCrash === "boolean" ? value.restartOnCrash : undefined,
      maxRestarts: nonNegativeInteger(value.maxRestarts),
      diagnostics: typeof value.diagnostics === "boolean" ? value.diagnostics : undefined,
      hasInitializationOptions: value.initializationOptions !== undefined,
      hasSettings: value.settings !== undefined,
      unknownFields,
    },
    binary,
    valid,
    conflicts: [],
    diagnostics,
  };
}

function validateOptionalFields(value: Record<string, unknown>, diagnostics: LspDiagnostic[]) {
  if (value.env !== undefined && !isStringRecord(value.env)) {
    diagnostics.push({ code: "invalid-env", severity: "error", message: "env must map names to string values." });
  }
  if (value.workspaceFolder !== undefined && typeof value.workspaceFolder !== "string") {
    diagnostics.push({ code: "invalid-workspace-folder", severity: "error", message: "workspaceFolder must be a string." });
  }
  for (const field of ["startupTimeout", "shutdownTimeout"] as const) {
    if (value[field] !== undefined && positiveInteger(value[field]) === undefined) {
      diagnostics.push({ code: `invalid-${field}`, severity: "error", message: `${field} must be a positive integer.` });
    }
  }
  if (value.maxRestarts !== undefined && nonNegativeInteger(value.maxRestarts) === undefined) {
    diagnostics.push({ code: "invalid-max-restarts", severity: "error", message: "maxRestarts must be a non-negative integer." });
  }
  for (const field of ["restartOnCrash", "diagnostics"] as const) {
    if (value[field] !== undefined && typeof value[field] !== "boolean") {
      diagnostics.push({ code: `invalid-${field}`, severity: "error", message: `${field} must be a boolean.` });
    }
  }
}

function applyExtensionConflicts(servers: LspServerListItem[]) {
  const claims = new Map<string, LspServerListItem[]>();
  for (const server of servers) {
    if (!server.effectiveEnabled || !server.valid) continue;
    for (const mapping of server.configuration.extensions) {
      const extension = mapping.extension.toLowerCase();
      const group = claims.get(extension) ?? [];
      if (!group.includes(server)) group.push(server);
      claims.set(extension, group);
    }
  }
  for (const [extension, group] of claims) {
    if (group.length < 2) continue;
    for (const server of group) {
      const others = group.filter((candidate) => candidate.id !== server.id);
      const labels = others.map((candidate) => `${candidate.name} (${candidate.pluginDisplayName})`);
      server.conflicts.push(extension);
      server.diagnostics.push({
        code: "extension-conflict",
        severity: "warning",
        message: `${extension} is also claimed by ${labels.join(", ")}. Claude's plugin load order is not a stable winner.`,
      });
    }
  }
}

function resolveBinary(input: {
  command?: string;
  pluginRoot: string;
  projectDir?: string;
  pathEnv: string;
  envOverridesPath: boolean;
}): LspBinaryResolution {
  if (!input.command) return { status: "unknown", reason: "No valid command is configured." };
  if (input.envOverridesPath) {
    return { status: "unknown", reason: "The server overrides PATH, so ambient resolution would be misleading." };
  }
  let command = input.command.replaceAll("${CLAUDE_PLUGIN_ROOT}", input.pluginRoot);
  if (input.projectDir) command = command.replaceAll("${CLAUDE_PROJECT_DIR}", input.projectDir);
  if (command.includes("${")) {
    return { status: "unknown", reason: "The command contains a runtime placeholder." };
  }
  if (isAbsolute(command)) {
    return isExecutable(command) ? { status: "available", path: command } : { status: "missing" };
  }
  if (command.includes("/")) {
    return { status: "unknown", reason: "Relative command paths depend on Claude's session working directory." };
  }
  for (const dir of input.pathEnv.split(delimiter).filter(Boolean)) {
    const candidate = join(dir, command);
    if (isExecutable(candidate)) return { status: "available", path: candidate };
  }
  return { status: "missing" };
}

function readRecommendationState(userDir: string): LspRecommendationState {
  const candidates = [join(userDir, "..", ".claude.json"), join(userDir, ".claude.json")];
  const value = candidates.map(readJSONObject).find(Boolean) ?? {};
  const ignoredCount = nonNegativeInteger(value.lspRecommendationIgnoredCount) ?? 0;
  const neverPlugins = Array.isArray(value.lspRecommendationNeverPlugins)
    ? value.lspRecommendationNeverPlugins.filter((entry): entry is string => typeof entry === "string")
    : [];
  return {
    status: value.lspRecommendationDisabled === true
      ? "explicitly-disabled"
      : ignoredCount >= 5
        ? "auto-disabled"
        : "enabled",
    ignoredCount,
    neverPlugins,
    readOnly: true,
  };
}

function serverMap(value: Record<string, unknown>): Record<string, unknown> {
  return isRecord(value.lspServers) ? value.lspServers : value;
}

function safePluginPath(root: string, candidate: string, alreadyResolved = false): string | undefined {
  if (!alreadyResolved && isAbsolute(candidate)) return undefined;
  const resolvedRoot = resolve(root);
  const path = alreadyResolved ? resolve(candidate) : resolve(resolvedRoot, candidate);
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

function isExecutable(path: string): boolean {
  try {
    accessSync(path, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isStringRecord(value: unknown): value is Record<string, string> {
  return isRecord(value) && Object.values(value).every((entry) => typeof entry === "string");
}

function positiveInteger(value: unknown): number | undefined {
  return typeof value === "number" && Number.isInteger(value) && value > 0 ? value : undefined;
}

function nonNegativeInteger(value: unknown): number | undefined {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : undefined;
}

function isLspInstallScope(value: string): value is LspInstallScope {
  return value === "user" || value === "project" || value === "local" || value === "managed";
}

function scopeOrder(scope: LspInstallScope): number {
  if (scope === "user") return 0;
  if (scope === "project") return 1;
  if (scope === "local") return 2;
  return 3;
}
