import { existsSync, readFileSync } from "node:fs";
import {
  classifyKey,
  computeEffectiveKey,
  type MergeClass,
  type ProvenanceSource,
  type SourcedSettings,
} from "./effective-config";
import {
  applySettingsPathOperation,
  planSettingsPathOperation,
  settingsPathFor,
  type EditableSettingsScope,
} from "./settings-operations";

export type SettingsView = "user" | "project";
export type SettingsEffect =
  | "live"
  | "reload-plugins"
  | "model-command"
  | "clear"
  | "new-session"
  | "startup"
  | "next-worktree"
  | "none"
  | "unknown";

export interface SettingsCatalogItem {
  key: string;
  label: string;
  description: string;
  category: string;
  effect: SettingsEffect;
  managedOnly: boolean;
  genericEditable: boolean;
  unavailableScopes: EditableSettingsScope[];
  dedicatedSurface?: string;
}

export interface SettingsSourceFile {
  source: ProvenanceSource;
  label: string;
  scope?: EditableSettingsScope;
  path: string;
  editable: boolean;
  exists: boolean;
  parseError?: string;
  configuredKeys: number;
}

export interface SettingsSourceValue {
  source: ProvenanceSource;
  label: string;
  scope?: EditableSettingsScope;
  path: string;
  editable: boolean;
  value: unknown;
  effective: boolean;
}

export interface SettingsListItem extends SettingsCatalogItem {
  configured: true;
  value: unknown;
  valueHidden: boolean;
  mergeClass: MergeClass;
  winningSource?: ProvenanceSource;
  contributingSources: ProvenanceSource[];
  sources: SettingsSourceValue[];
  issues: string[];
}

export interface SettingsInventory {
  view: SettingsView;
  settings: SettingsListItem[];
  catalog: SettingsCatalogItem[];
  files: SettingsSourceFile[];
  configuredCount: number;
  issues: string[];
}

export type SettingsMutationOperation =
  | { action: "set"; scope: EditableSettingsScope; key: string; value: unknown }
  | { action: "remove"; scope: EditableSettingsScope; key: string };

const CATALOG_GROUPS: Array<{ category: string; keys: string[] }> = [
  {
    category: "Permissions & safety",
    keys: [
      "permissions", "autoMode", "useAutoModeDuringPlan", "disableAutoMode", "sandbox",
      "disableSkillShellExecution", "allowManagedPermissionRulesOnly",
    ],
  },
  {
    category: "Hooks",
    keys: [
      "hooks", "disableAllHooks", "allowManagedHooksOnly", "allowedHttpHookUrls",
      "httpHookAllowedEnvVars",
    ],
  },
  {
    category: "Model & inference",
    keys: [
      "model", "fallbackModel", "availableModels", "modelOverrides", "advisorModel",
      "effortLevel", "fastMode", "fastModePerSessionOptIn", "alwaysThinkingEnabled", "agent",
      "autoCompactEnabled", "maxSkillDescriptionChars", "skillListingBudgetFraction",
    ],
  },
  {
    category: "Environment & authentication",
    keys: [
      "env", "apiKeyHelper", "awsAuthRefresh", "awsCredentialExport", "gcpAuthRefresh",
      "forceLoginMethod", "forceLoginOrgUUID", "forceRemoteSettingsRefresh", "policyHelper",
    ],
  },
  {
    category: "Plugins & marketplaces",
    keys: [
      "enabledPlugins", "extraKnownMarketplaces", "pluginConfigs", "strictKnownMarketplaces",
      "blockedMarketplaces", "disableBundledSkills", "skillOverrides", "disableWorkflows",
      "pluginSuggestionMarketplaces", "pluginTrustMessage", "strictPluginOnlyCustomization",
      "skippedMarketplaces", "skippedPlugins",
    ],
  },
  {
    category: "MCP",
    keys: [
      "enabledMcpjsonServers", "disabledMcpjsonServers", "enableAllProjectMcpServers",
      "allowedMcpServers", "deniedMcpServers", "allowManagedMcpServersOnly",
      "disableClaudeAiConnectors", "allowAllClaudeAiMcps", "managedMcpServers",
    ],
  },
  {
    category: "Memory & instructions",
    keys: [
      "claudeMd", "claudeMdExcludes", "autoMemoryEnabled", "autoMemoryDirectory",
      "includeGitInstructions", "outputStyle", "plansDirectory",
    ],
  },
  {
    category: "Interface & terminal",
    keys: [
      "statusLine", "subagentStatusLine", "theme", "tui", "viewMode", "verbose", "editorMode",
      "axScreenReader", "prefersReducedMotion", "syntaxHighlightingDisabled", "autoScrollEnabled",
      "wheelScrollAccelerationEnabled", "terminalProgressBarEnabled", "showTurnDuration",
      "showThinkingSummaries", "showClearContextOnPlanAccept", "spinnerTipsEnabled",
      "spinnerTipsOverride", "spinnerVerbs", "awaySummaryEnabled", "preferredNotifChannel",
      "language", "footerLinksRegexes", "prUrlTemplate", "leftArrowOpensAgents",
      "fileSuggestion", "respectGitignore", "defaultShell", "respondToBashCommands", "voice",
      "voiceEnabled", "companyAnnouncements",
    ],
  },
  {
    category: "Agents & worktrees",
    keys: [
      "worktree", "teammateMode", "disableAgentView", "fileCheckpointingEnabled",
      "cleanupPeriodDays",
    ],
  },
  {
    category: "Remote control & desktop",
    keys: [
      "remoteControlAtStartup", "disableRemoteControl", "inputNeededNotifEnabled",
      "agentPushNotifEnabled", "channelsEnabled", "allowedChannelPlugins", "sshConfigs",
      "sshHostAllowlist", "disableDeepLinkRegistration",
    ],
  },
  {
    category: "Telemetry",
    keys: ["otelHeadersHelper", "feedbackSurveyRate"],
  },
  {
    category: "Updates & miscellaneous",
    keys: [
      "autoUpdatesChannel", "minimumVersion", "requiredMinimumVersion", "requiredMaximumVersion",
      "attribution", "includeCoAuthoredBy", "disableArtifact", "skipDangerousModePermissionPrompt",
      "skipWorkflowUsageWarning", "parentSettingsBehavior", "wslInheritsWindowsSettings",
      "workflowKeywordTriggerEnabled", "skipWebFetchPreflight", "enforceAvailableModels", "$schema",
    ],
  },
];

const DESCRIPTIONS: Record<string, string> = {
  permissions: "Tool access rules, default permission mode, and additional directories.",
  hooks: "Commands, prompts, agents, and HTTP handlers triggered by Claude Code events.",
  env: "Environment variables supplied to Claude Code. Values stay hidden in ccstack.",
  model: "Primary model used for new work.",
  enabledPlugins: "Per-plugin enablement opinions merged across settings scopes.",
  extraKnownMarketplaces: "Additional plugin catalogs declared to Claude Code.",
  enabledMcpjsonServers: "Project MCP servers explicitly allowed at this scope.",
  disabledMcpjsonServers: "Project MCP servers explicitly disabled at this scope.",
  skillOverrides: "Availability overrides for non-plugin skills.",
  statusLine: "Command that renders the main session status line.",
  theme: "Built-in or custom terminal theme selection.",
  outputStyle: "Response style loaded when the system prompt is rebuilt.",
  worktree: "Defaults for worktree creation, sparse paths, symlinks, and background isolation.",
  cleanupPeriodDays: "Retention period for sessions, tasks, snapshots, and orphaned worktrees.",
  autoUpdatesChannel: "Claude Code update channel.",
  skipDangerousModePermissionPrompt: "CLI-managed acknowledgement; editing it manually is discouraged.",
  skipWorkflowUsageWarning: "Runtime-supported key not present in the published settings schema.",
  "$schema": "JSON Schema URL used by editors; it does not change runtime behavior.",
};

const DEDICATED_SURFACES: Record<string, string> = {
  permissions: "Permissions",
  hooks: "Hooks",
  model: "Model",
  fallbackModel: "Model",
  advisorModel: "Model",
  effortLevel: "Model",
  fastMode: "Model",
  alwaysThinkingEnabled: "Model",
  availableModels: "Model",
  modelOverrides: "Model",
  enabledPlugins: "Plugins",
  skillOverrides: "Skills",
  disableBundledSkills: "Skills",
  disableWorkflows: "Workflows",
  enabledMcpjsonServers: "MCP",
  disabledMcpjsonServers: "MCP",
  enableAllProjectMcpServers: "MCP",
  allowedMcpServers: "MCP",
  deniedMcpServers: "MCP",
  autoMemoryEnabled: "Memory",
  autoMemoryDirectory: "Memory",
  outputStyle: "Output styles",
  statusLine: "Statusline",
  subagentStatusLine: "Statusline",
  theme: "Theme & keys",
  extraKnownMarketplaces: "Marketplaces",
  worktree: "Worktrees",
};

const MANAGED_ONLY = new Set([
  "allowManagedPermissionRulesOnly", "allowManagedHooksOnly", "forceLoginMethod",
  "forceLoginOrgUUID", "forceRemoteSettingsRefresh", "policyHelper", "strictKnownMarketplaces",
  "blockedMarketplaces", "allowManagedMcpServersOnly", "managedMcpServers", "claudeMd",
  "companyAnnouncements", "disableAgentView", "channelsEnabled", "allowedChannelPlugins",
  "sshConfigs", "sshHostAllowlist", "requiredMinimumVersion", "requiredMaximumVersion",
  "parentSettingsBehavior", "wslInheritsWindowsSettings",
]);

const PROJECT_UNAVAILABLE = new Set(["autoMemoryDirectory", "footerLinksRegexes"]);
const SENSITIVE_KEYS = new Set([
  "env", "hooks", "apiKeyHelper", "awsAuthRefresh", "awsCredentialExport", "gcpAuthRefresh",
  "otelHeadersHelper", "policyHelper",
]);
const RELOAD_PLUGIN_KEYS = new Set([
  "enabledPlugins", "extraKnownMarketplaces", "pluginConfigs", "disableBundledSkills",
  "skillOverrides", "disableWorkflows",
]);
const NEW_SESSION_KEYS = new Set([
  "enabledMcpjsonServers", "disabledMcpjsonServers", "enableAllProjectMcpServers", "agent",
  "fallbackModel", "advisorModel", "includeGitInstructions",
]);
const STARTUP_KEYS = new Set([
  "availableModels", "autoUpdatesChannel", "minimumVersion", "requiredMinimumVersion",
  "requiredMaximumVersion", "cleanupPeriodDays", "teammateMode", "axScreenReader",
  "plansDirectory", ...MANAGED_ONLY,
]);

export const SETTINGS_CATALOG: SettingsCatalogItem[] = CATALOG_GROUPS.flatMap(({ category, keys }) =>
  keys.map((key) => ({
    key,
    label: humanizeKey(key),
    description: DESCRIPTIONS[key] ?? defaultDescription(key),
    category,
    effect: effectForKey(key),
    managedOnly: MANAGED_ONLY.has(key),
    genericEditable: !MANAGED_ONLY.has(key) && !SENSITIVE_KEYS.has(key),
    unavailableScopes: PROJECT_UNAVAILABLE.has(key) ? ["project", "local"] : [],
    ...(DEDICATED_SURFACES[key] ? { dedicatedSurface: DEDICATED_SURFACES[key] } : {}),
  }))
);

const CATALOG_BY_KEY = new Map(SETTINGS_CATALOG.map((item) => [item.key, item]));

export function listSettings(input: {
  userDir: string;
  projectDir?: string;
  view: SettingsView;
  settingsSources: SourcedSettings[];
}): SettingsInventory {
  if (input.view === "project" && !input.projectDir) {
    throw new Error("Project settings require a selected project.");
  }
  const selectedSources: ProvenanceSource[] = input.view === "project"
    ? ["localSettings", "projectSettings"]
    : ["policySettings", "userSettings"];
  const files = selectedSources.map((source) =>
    inspectSettingsFile(input.userDir, input.projectDir, source)
  );
  const selected = input.settingsSources.filter((source) => selectedSources.includes(source.source));
  const keys = new Set(selected.flatMap((source) => Object.keys(source.value)));
  const settings = [...keys].map((key) =>
    buildListItem(input.userDir, input.projectDir, key, input.settingsSources, selectedSources)
  ).sort(compareSettings);
  const issues = files.flatMap((file) =>
    file.parseError ? [`${file.label} could not be parsed: ${file.parseError}`] : []
  );
  return {
    view: input.view,
    settings,
    catalog: SETTINGS_CATALOG,
    files,
    configuredCount: settings.length,
    issues,
  };
}

export function parseSettingsMutationOperation(value: unknown): SettingsMutationOperation {
  if (!value || typeof value !== "object") throw new Error("A settings operation is required.");
  const input = value as Partial<SettingsMutationOperation>;
  if (input.action !== "set" && input.action !== "remove") {
    throw new Error("Settings action must be set or remove.");
  }
  if (input.scope !== "user" && input.scope !== "project" && input.scope !== "local") {
    throw new Error("Settings scope must be user, project, or local.");
  }
  if (typeof input.key !== "string" || !/^[A-Za-z_$][A-Za-z0-9_$-]*$/.test(input.key)) {
    throw new Error("A valid top-level settings key is required.");
  }
  if (input.action === "set" && !("value" in input)) {
    throw new Error("A settings value is required.");
  }
  return input as SettingsMutationOperation;
}

export function planSettingsMutation(
  userDir: string,
  projectDir: string | undefined,
  operation: SettingsMutationOperation,
) {
  assertWritableSetting(operation);
  const prepared = prepareSandboxMutation(userDir, projectDir, operation);
  return planSettingsPathOperation(userDir, projectDir, {
    scope: prepared.scope,
    path: [prepared.key],
    ...(prepared.action === "set" ? { value: prepared.value } : { remove: true }),
    summary: prepared.action === "set"
      ? `Set ${prepared.key} in ${scopeLabel(prepared.scope)} settings`
      : `Remove ${prepared.key} from ${scopeLabel(prepared.scope)} settings`,
  });
}

export function applySettingsMutation(
  userDir: string,
  projectDir: string | undefined,
  operation: SettingsMutationOperation,
  fingerprint: string,
) {
  const plan = planSettingsMutation(userDir, projectDir, operation);
  return applySettingsPathOperation(userDir, projectDir, plan.operation, fingerprint);
}

function buildListItem(
  userDir: string,
  projectDir: string | undefined,
  key: string,
  allSources: SourcedSettings[],
  selectedSources: ProvenanceSource[],
): SettingsListItem {
  const catalog = CATALOG_BY_KEY.get(key) ?? unknownCatalogItem(key);
  const mergeClass = key === "hooks" ? "hooks-union" : classifyKey(key);
  const effective = key === "hooks"
    ? { value: undefined, winningSource: undefined, contributingSources: sourceOrder(allSources, key) }
    : computeEffectiveKey(allSources, key);
  const valueHidden = SENSITIVE_KEYS.has(key);
  const sources = allSources
    .filter((source) => Object.hasOwn(source.value, key))
    .sort((a, b) => sourceRank(a.source) - sourceRank(b.source))
    .map((source) => {
      const details = sourceDetails(userDir, projectDir, source.source);
      return {
        source: source.source,
        label: details.label,
        scope: details.scope,
        path: details.path,
        editable: details.editable,
        value: redactValue(key, source.value[key]),
        effective: effective.winningSource === source.source
          || (effective.winningSource === undefined
            && effective.contributingSources.includes(source.source)),
      };
    });
  const selectedValues = sources.filter((source) => selectedSources.includes(source.source));
  const selectedValue = selectedValues[0]?.value;
  const issues: string[] = [];
  if (!CATALOG_BY_KEY.has(key)) {
    issues.push("Unknown to this ccstack build; preserved and editable as a forward-compatible key.");
  }
  if (catalog.managedOnly && selectedValues.some((source) => source.editable)) {
    issues.push("Claude only honors this key from managed policy; editable copies are ineffective.");
  }
  if (catalog.unavailableScopes.length > 0 && selectedValues.some((source) =>
    source.scope && catalog.unavailableScopes.includes(source.scope)
  )) {
    issues.push("Claude ignores this key at this scope.");
  }
  return {
    ...catalog,
    configured: true,
    value: valueHidden ? selectedValue : redactValue(key, effective.value),
    valueHidden,
    mergeClass,
    winningSource: effective.winningSource,
    contributingSources: effective.contributingSources,
    sources,
    issues,
  };
}

function inspectSettingsFile(
  userDir: string,
  projectDir: string | undefined,
  source: ProvenanceSource,
): SettingsSourceFile {
  const details = sourceDetails(userDir, projectDir, source);
  const exists = existsSync(details.path);
  if (!exists) return { source, ...details, exists, configuredKeys: 0 };
  try {
    const value = JSON.parse(readFileSync(details.path, "utf8")) as unknown;
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      return {
        source, ...details, exists, configuredKeys: 0,
        parseError: "The root value must be a JSON object.",
      };
    }
    return {
      source, ...details, exists,
      configuredKeys: Object.keys(value as Record<string, unknown>).length,
    };
  } catch (error) {
    return {
      source, ...details, exists, configuredKeys: 0,
      parseError: error instanceof Error ? error.message : "Invalid JSON.",
    };
  }
}

function sourceDetails(
  userDir: string,
  projectDir: string | undefined,
  source: ProvenanceSource,
): Omit<SettingsSourceFile, "source" | "exists" | "configuredKeys" | "parseError"> {
  if (source === "policySettings") {
    return {
      label: "Managed policy",
      path: "/Library/Application Support/ClaudeCode/managed-settings.json",
      editable: false,
    };
  }
  if (source === "userSettings") {
    return {
      label: "Global",
      scope: "user",
      path: settingsPathFor(userDir, projectDir, "user"),
      editable: true,
    };
  }
  if (source === "projectSettings") {
    return {
      label: "Project",
      scope: "project",
      path: settingsPathFor(userDir, projectDir, "project"),
      editable: true,
    };
  }
  if (source === "localSettings") {
    return {
      label: "Local",
      scope: "local",
      path: settingsPathFor(userDir, projectDir, "local"),
      editable: true,
    };
  }
  return { label: "Session flags", path: "Claude Code process", editable: false };
}

function assertWritableSetting(operation: SettingsMutationOperation) {
  const item = CATALOG_BY_KEY.get(operation.key);
  if (item?.managedOnly) {
    throw new Error(`${operation.key} is managed-policy only and cannot be written here.`);
  }
  if (item?.unavailableScopes.includes(operation.scope)) {
    throw new Error(`${operation.key} is ignored in ${scopeLabel(operation.scope)} settings.`);
  }
  if (
    operation.action === "set"
    && (
      SENSITIVE_KEYS.has(operation.key)
      || (operation.key === "sandbox"
        ? containsUnsafeSandboxField(operation.value)
        : containsSensitiveField(operation.value))
    )
  ) {
    throw new Error(
      "Credential-bearing settings are read-only in the generic editor. Edit them at their source.",
    );
  }
}

function effectForKey(key: string): SettingsEffect {
  if (key === "$schema") return "none";
  if (key === "model") return "model-command";
  if (key === "outputStyle") return "clear";
  if (key === "worktree") return "next-worktree";
  if (RELOAD_PLUGIN_KEYS.has(key)) return "reload-plugins";
  if (NEW_SESSION_KEYS.has(key)) return "new-session";
  if (STARTUP_KEYS.has(key)) return "startup";
  if (key === "skipWorkflowUsageWarning") return "unknown";
  return "live";
}

function sourceOrder(sources: SourcedSettings[], key: string) {
  return sources
    .filter((source) => Object.hasOwn(source.value, key))
    .sort((a, b) => sourceRank(a.source) - sourceRank(b.source))
    .map((source) => source.source);
}

function sourceRank(source: ProvenanceSource) {
  return ["policySettings", "flagSettings", "localSettings", "projectSettings", "userSettings"]
    .indexOf(source);
}

function redactValue(key: string, value: unknown): unknown {
  if (SENSITIVE_KEYS.has(key)) {
    if (key === "env" && value && typeof value === "object" && !Array.isArray(value)) {
      return Object.fromEntries(Object.keys(value as Record<string, unknown>).map((name) =>
        [name, "<hidden>"]
      ));
    }
    return "<hidden>";
  }
  if (key === "sandbox") return redactSandboxValue(value);
  return redactNestedValue(value);
}

function redactSandboxValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redactSandboxValue);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([key, child]) => [
    key,
    key !== "credentials"
      && /(?:authorization|cookie|credential|password|secret|token|api[_-]?key)/i.test(key)
      ? "<hidden>"
      : redactSandboxValue(child),
  ]));
}

function redactNestedValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redactNestedValue);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([key, child]) => [
    key,
    /(?:authorization|cookie|credential|password|secret|token|api[_-]?key)/i.test(key)
      ? "<hidden>"
      : redactNestedValue(child),
  ]));
}

function containsSensitiveField(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(containsSensitiveField);
  if (!value || typeof value !== "object") return false;
  return Object.entries(value as Record<string, unknown>).some(([key, child]) =>
    /(?:authorization|cookie|credential|password|secret|token|api[_-]?key)/i.test(key)
    || containsSensitiveField(child)
  );
}

function containsUnsafeSandboxField(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(containsUnsafeSandboxField);
  if (!value || typeof value !== "object") return false;
  return Object.entries(value as Record<string, unknown>).some(([key, child]) =>
    (
      key !== "credentials"
      && /(?:authorization|cookie|credential|password|secret|token|api[_-]?key)/i.test(key)
      && child !== "<hidden>"
    )
    || containsUnsafeSandboxField(child)
  );
}

function prepareSandboxMutation(
  userDir: string,
  projectDir: string | undefined,
  operation: SettingsMutationOperation,
): SettingsMutationOperation {
  if (operation.action !== "set" || operation.key !== "sandbox") return operation;
  const path = settingsPathFor(userDir, projectDir, operation.scope);
  const existing = readSettingsValue(path);
  return {
    ...operation,
    value: restoreHiddenValues(
      operation.value,
      existing && typeof existing === "object" && !Array.isArray(existing)
        ? (existing as Record<string, unknown>).sandbox
        : undefined,
    ),
  };
}

function readSettingsValue(path: string): unknown {
  if (!existsSync(path)) return undefined;
  try {
    return JSON.parse(readFileSync(path, "utf8")) as unknown;
  } catch {
    return undefined;
  }
}

function restoreHiddenValues(value: unknown, existing: unknown): unknown {
  if (value === "<hidden>") {
    if (existing === undefined) {
      throw new Error("A hidden sandbox value can only preserve an existing field.");
    }
    return existing;
  }
  if (Array.isArray(value)) {
    const existingArray = Array.isArray(existing) ? existing : [];
    return value.map((entry, index) => restoreHiddenValues(entry, existingArray[index]));
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return value;
  const existingRecord = existing && typeof existing === "object" && !Array.isArray(existing)
    ? existing as Record<string, unknown>
    : {};
  return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([key, child]) => [
    key,
    restoreHiddenValues(child, existingRecord[key]),
  ]));
}

function unknownCatalogItem(key: string): SettingsCatalogItem {
  return {
    key,
    label: humanizeKey(key),
    description: "A runtime or forward-compatible setting not documented in this ccstack build.",
    category: "Other",
    effect: "unknown",
    managedOnly: false,
    genericEditable: true,
    unavailableScopes: [],
  };
}

function compareSettings(a: SettingsListItem, b: SettingsListItem) {
  const categoryA = CATALOG_GROUPS.findIndex((group) => group.category === a.category);
  const categoryB = CATALOG_GROUPS.findIndex((group) => group.category === b.category);
  const normalizedA = categoryA < 0 ? CATALOG_GROUPS.length : categoryA;
  const normalizedB = categoryB < 0 ? CATALOG_GROUPS.length : categoryB;
  return normalizedA - normalizedB || a.label.localeCompare(b.label);
}

function scopeLabel(scope: EditableSettingsScope) {
  return scope === "user" ? "Global" : scope === "project" ? "Project" : "Local";
}

function humanizeKey(key: string) {
  if (key === "$schema") return "Schema";
  return key
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replaceAll(/[-_]+/g, " ")
    .replace(/^./, (letter) => letter.toUpperCase());
}

function defaultDescription(key: string) {
  return `Claude Code setting \`${key}\`. Review its scoped value and effect timing before changing it.`;
}
