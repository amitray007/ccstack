import { existsSync, readFileSync } from "node:fs";
import { basename, join, resolve, sep } from "node:path";
import type { SourcedSettings } from "./effective-config";

export type McpTransport = "stdio" | "http" | "sse" | "ws" | "connector" | "unknown";
export type McpAccess = "approved" | "rejected" | "pending" | "not-gated";
export type McpResolution = "effective" | "shadowed" | "policy-blocked" | "suppressed-by-managed" | "invalid";
export type McpAuth = "not-required" | "configured" | "needs-auth" | "unknown";
export type McpSourceKind = "local" | "project" | "user" | "plugin" | "managed" | "connector";

export interface McpDiagnostic {
  severity: "info" | "warning" | "error";
  code: string;
  message: string;
  field?: string;
}

export interface McpSourceRef {
  kind: McpSourceKind;
  key: string;
  label: string;
  path?: string;
  pluginId?: string;
  readOnly: boolean;
}

export interface McpApprovalOpinion {
  source: string;
  state: "approved" | "rejected" | "approve-all";
}

export interface McpRestrictionOpinion {
  source: string;
  kind: "denied" | "not-allowed" | "connectors-disabled";
}

export interface McpEnablement {
  enabled: boolean;
  canToggle: boolean;
  mechanism: "project-access" | "settings-deny" | null;
  reason?: string;
}

export interface McpDefinitionEditability {
  canEdit: boolean;
  method: "project-file" | "claude-replace" | null;
  reason?: string;
}

export interface RedactedEntry {
  key: string;
  valueKind: "environment-reference" | "configured" | "empty";
}

export interface McpSafeDefinition {
  type: McpTransport;
  command?: string;
  args?: string[];
  url?: string;
  env?: RedactedEntry[];
  headers?: RedactedEntry[];
  headersHelper?: "configured";
  oauthFields?: string[];
  timeout?: number;
  alwaysLoad?: boolean;
  unknownFields: string[];
}

export interface McpServerListItem {
  id: string;
  name: string;
  registeredName: string;
  source: McpSourceRef;
  transport: McpTransport;
  endpointLabel: string;
  effective: boolean;
  shadowedBy?: McpSourceRef;
  access: McpAccess;
  resolution: McpResolution;
  auth: McpAuth;
  approvalOpinions: McpApprovalOpinion[];
  restrictionOpinions: McpRestrictionOpinion[];
  enablement: McpEnablement;
  definitionEditability: McpDefinitionEditability;
  diagnostics: McpDiagnostic[];
  hardcodedSecretFields: string[];
  missingEnvironmentVariables: string[];
  effectTiming: "new-session" | "reload-plugins";
  safeDefinition: McpSafeDefinition;
}

export interface McpInventoryIssue extends McpDiagnostic {
  path?: string;
}

export interface McpInventory {
  servers: McpServerListItem[];
  issues: McpInventoryIssue[];
  trust: {
    projectDir?: string;
    accepted?: boolean;
    approvalSources: string[];
  };
  managedExclusive: boolean;
  staleConfigPath?: string;
}

export interface McpPluginInput {
  pluginId: string;
  installPath: string;
}

export interface ListMcpInput {
  userDir: string;
  projectDir?: string;
  projectLabel?: string;
  settingsSources: SourcedSettings[];
  plugins?: McpPluginInput[];
  managedMcpPath?: string;
}

type RawObject = Record<string, unknown>;
interface Candidate {
  raw: RawObject;
  item: McpServerListItem;
  endpointKey?: string;
}

const MANAGED_MCP_PATH = "/Library/Application Support/ClaudeCode/managed-mcp.json";
const KNOWN_FIELDS = new Set([
  "type", "command", "args", "env", "url", "headers", "headersHelper", "oauth", "timeout", "alwaysLoad",
]);
const SECRET_KEY_RE = /(?:authorization|api[-_]?key|token|secret|password|credential|private[-_]?key)/i;
const SECRET_VALUE_RE = /(?:\bBearer\s+\S+|\bgh[pousr]_[A-Za-z0-9_]+|\bsk-[A-Za-z0-9_-]{12,}|\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)/i;

function isRecord(value: unknown): value is RawObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readObject(path: string, issues: McpInventoryIssue[], label: string): RawObject | undefined {
  if (!existsSync(path)) return undefined;
  try {
    const parsed = JSON.parse(readFileSync(path, "utf8")) as unknown;
    if (!isRecord(parsed)) {
      issues.push({ severity: "error", code: "invalid-root", message: `${label} must contain a JSON object.`, path });
      return undefined;
    }
    return parsed;
  } catch {
    issues.push({ severity: "error", code: "invalid-json", message: `${label} is not valid JSON.`, path });
    return undefined;
  }
}

function claudeJsonPath(userDir: string): string | undefined {
  const candidates = [join(userDir, "..", ".claude.json"), join(userDir, ".claude.json")];
  return candidates.find(existsSync);
}

function safePluginPath(root: string, value: string): string | undefined {
  const resolvedRoot = resolve(root);
  const path = resolve(resolvedRoot, value);
  const prefix = resolvedRoot.endsWith(sep) ? resolvedRoot : `${resolvedRoot}${sep}`;
  return path === resolvedRoot || path.startsWith(prefix) ? path : undefined;
}

function transportFor(raw: RawObject): McpTransport {
  const type = raw.type;
  if (type === undefined || type === "stdio") return "stdio";
  if (type === "http" || type === "streamable-http") return "http";
  if (type === "sse" || type === "ws") return type;
  return "unknown";
}

function redactText(value: string): string {
  if (SECRET_VALUE_RE.test(value)) return "••••••••";
  try {
    const url = new URL(value);
    if (url.username || url.password || url.search || url.hash) {
      url.username = "";
      url.password = "";
      url.search = "";
      url.hash = "";
      return url.toString();
    }
  } catch {
    // Not a URL.
  }
  return value;
}

function redactedArgs(raw: unknown): string[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const args = raw.filter((value): value is string => typeof value === "string");
  return args.map((arg, index) => {
    const previous = args[index - 1] ?? "";
    if (SECRET_KEY_RE.test(previous) || SECRET_KEY_RE.test(arg.split("=")[0] ?? "")) return "••••••••";
    return redactText(arg);
  });
}

function valueKind(value: unknown): RedactedEntry["valueKind"] {
  if (value === "") return "empty";
  return typeof value === "string" && /\$\{[A-Za-z_][A-Za-z0-9_]*(?::-.*)?\}/.test(value)
    ? "environment-reference"
    : "configured";
}

function redactedMap(value: unknown): RedactedEntry[] | undefined {
  if (!isRecord(value)) return undefined;
  return Object.entries(value).map(([key, entry]) => ({ key, valueKind: valueKind(entry) }));
}

function secretFields(raw: RawObject): string[] {
  const fields: string[] = [];
  for (const mapName of ["headers", "env"] as const) {
    const map = raw[mapName];
    if (!isRecord(map)) continue;
    for (const [key, value] of Object.entries(map)) {
      const literal = typeof value === "string" && !value.includes("${");
      if (literal && (SECRET_KEY_RE.test(key) || SECRET_VALUE_RE.test(value))) fields.push(`${mapName}.${key}`);
    }
  }
  const oauth = raw.oauth;
  if (isRecord(oauth)) {
    for (const [key, value] of Object.entries(oauth)) {
      if (typeof value === "string" && !value.includes("${") && SECRET_KEY_RE.test(key)) fields.push(`oauth.${key}`);
    }
  }
  return [...new Set(fields)].sort();
}

function environmentVariables(raw: RawObject): string[] {
  const names = new Set<string>();
  const visit = (value: unknown) => {
    if (typeof value === "string") {
      for (const match of value.matchAll(/\$\{([A-Za-z_][A-Za-z0-9_]*)(?::-([^}]*))?\}/g)) {
        const name = match[1];
        const fallback = match[2];
        if (name && fallback === undefined && process.env[name] === undefined) names.add(name);
      }
    } else if (Array.isArray(value)) value.forEach(visit);
    else if (isRecord(value)) Object.values(value).forEach(visit);
  };
  visit(raw);
  return [...names].sort();
}

function safeDefinition(raw: RawObject, transport: McpTransport): McpSafeDefinition {
  const oauth = isRecord(raw.oauth) ? Object.keys(raw.oauth).sort() : undefined;
  return {
    type: transport,
    command: typeof raw.command === "string" ? redactText(raw.command) : undefined,
    args: redactedArgs(raw.args),
    url: typeof raw.url === "string" ? redactText(raw.url) : undefined,
    env: redactedMap(raw.env),
    headers: redactedMap(raw.headers),
    headersHelper: typeof raw.headersHelper === "string" ? "configured" : undefined,
    oauthFields: oauth,
    timeout: typeof raw.timeout === "number" ? raw.timeout : undefined,
    alwaysLoad: typeof raw.alwaysLoad === "boolean" ? raw.alwaysLoad : undefined,
    unknownFields: Object.keys(raw).filter((key) => !KNOWN_FIELDS.has(key)).sort(),
  };
}

function endpointKey(raw: RawObject, transport: McpTransport): string | undefined {
  if (transport === "stdio") {
    if (typeof raw.command !== "string") return undefined;
    return `stdio:${JSON.stringify([raw.command, Array.isArray(raw.args) ? raw.args : []])}`;
  }
  if (transport === "http" || transport === "sse" || transport === "ws") {
    return typeof raw.url === "string" && raw.url ? `remote:${raw.url}` : undefined;
  }
  return undefined;
}

function endpointLabel(raw: RawObject, transport: McpTransport): string {
  if (transport === "connector") return "Claude.ai connector";
  if (transport === "stdio") {
    const command = typeof raw.command === "string" ? redactText(raw.command) : "Command missing";
    const args = redactedArgs(raw.args) ?? [];
    return [command, ...args].join(" ");
  }
  if (transport === "unknown") return "Unsupported transport";
  return typeof raw.url === "string" && raw.url ? redactText(raw.url) : "Not configured";
}

function diagnosticsFor(raw: RawObject, transport: McpTransport, secrets: string[], missing: string[]): McpDiagnostic[] {
  const diagnostics: McpDiagnostic[] = [];
  const remote = transport === "http" || transport === "sse" || transport === "ws";
  if (transport === "unknown") diagnostics.push({ severity: "error", code: "unsupported-transport", message: "This server uses an unsupported transport type.", field: "type" });
  if (transport === "stdio" && typeof raw.command !== "string") diagnostics.push({ severity: "error", code: "missing-command", message: "A stdio server requires a command.", field: "command" });
  if (remote && typeof raw.url !== "string") diagnostics.push({ severity: "error", code: "missing-url", message: "A remote server requires a URL.", field: "url" });
  if (remote && raw.url === "") diagnostics.push({ severity: "warning", code: "not-configured", message: "The URL is empty, so Claude treats this server as not configured.", field: "url" });
  if (remote && raw.env !== undefined) diagnostics.push({ severity: "warning", code: "incompatible-env", message: "The env field belongs to stdio servers and is not part of the remote transport schema.", field: "env" });
  if (transport === "stdio") {
    for (const field of ["url", "headers", "headersHelper", "oauth"] as const) {
      if (raw[field] !== undefined) diagnostics.push({
        severity: "warning",
        code: `incompatible-${field}`,
        message: `${field} belongs to remote MCP transports and is not part of the stdio schema.`,
        field,
      });
    }
  }
  if (transport === "sse") diagnostics.push({ severity: "info", code: "deprecated-sse", message: "SSE is supported but deprecated; prefer HTTP for new servers." });
  if (secrets.length > 0) diagnostics.push({ severity: "warning", code: "hardcoded-credential", message: `Literal credentials may be present in ${secrets.join(", ")}. Use environment references instead.` });
  if (missing.length > 0) diagnostics.push({ severity: "warning", code: "missing-environment", message: `Environment variables are not currently set: ${missing.join(", ")}.` });
  if (transport === "stdio") diagnostics.push({ severity: "info", code: "executes-command", message: "Connecting starts this command as a local subprocess." });
  if (typeof raw.headersHelper === "string") diagnostics.push({ severity: "warning", code: "executes-headers-helper", message: "Connecting executes headersHelper in a shell after workspace trust is accepted.", field: "headersHelper" });
  return diagnostics;
}

function authFor(raw: RawObject, registeredName: string, needsAuth: Set<string>, transport: McpTransport): McpAuth {
  if (needsAuth.has(registeredName)) return "needs-auth";
  if (isRecord(raw.oauth) || isRecord(raw.headers) || typeof raw.headersHelper === "string") return "configured";
  if (transport === "stdio" || transport === "connector") return "not-required";
  return "unknown";
}

function sourceKey(kind: McpSourceKind, label: string, path?: string, pluginId?: string) {
  return `${kind}:${pluginId ? `${pluginId}:${path ?? "inline"}` : path ?? label}`;
}

function makeSource(kind: McpSourceKind, label: string, options: { path?: string; pluginId?: string } = {}): McpSourceRef {
  return {
    kind,
    key: sourceKey(kind, label, options.path, options.pluginId),
    label,
    path: options.path,
    pluginId: options.pluginId,
    readOnly: kind !== "project",
  };
}

function makeCandidate(name: string, rawValue: unknown, source: McpSourceRef, needsAuth: Set<string>): Candidate {
  const validObject = isRecord(rawValue);
  const raw = validObject ? rawValue : {};
  const transport = transportFor(raw);
  const registeredName = source.kind === "plugin" ? `plugin:${source.pluginId}:${name}` : name;
  const secrets = secretFields(raw);
  const missing = environmentVariables(raw);
  const diagnostics = validObject
    ? diagnosticsFor(raw, transport, secrets, missing)
    : [{ severity: "error", code: "invalid-definition", message: "A server definition must be a JSON object." } satisfies McpDiagnostic];
  const invalid = diagnostics.some((entry) => entry.severity === "error");
  const cliOwned = source.kind === "user" || source.kind === "local";
  const cliUnsupportedFields = ["env", "headers", "headersHelper", "oauth", "timeout", "alwaysLoad"]
    .filter((field) => raw[field] !== undefined);
  const unknownFields = Object.keys(raw).filter((key) => !KNOWN_FIELDS.has(key));
  const definitionEditability: McpDefinitionEditability = source.kind === "project" && !invalid
    ? { canEdit: true, method: "project-file" }
    : cliOwned && !invalid && transport !== "ws" && cliUnsupportedFields.length === 0 && unknownFields.length === 0
      ? { canEdit: true, method: "claude-replace" }
      : {
          canEdit: false,
          method: null,
          reason: invalid
            ? "Fix this definition before editing it."
            : cliOwned && (cliUnsupportedFields.length > 0 || unknownFields.length > 0)
              ? "This definition contains hidden or CLI-unsupported fields that a replacement could lose."
              : cliOwned && transport === "ws"
                ? "Claude CLI cannot replace WebSocket MCP definitions."
                : source.kind === "plugin"
                  ? "This definition belongs to a plugin installation."
                  : source.kind === "connector"
                    ? "Claude.ai owns this connector definition."
                    : source.kind === "managed"
                      ? "Organization policy owns this definition."
                      : "This definition is read-only in the current scope.",
        };
  return {
    raw,
    endpointKey: endpointKey(raw, transport),
    item: {
      id: `${source.key}:${name}`,
      name,
      registeredName,
      source,
      transport,
      endpointLabel: endpointLabel(raw, transport),
      effective: false,
      access: "not-gated",
      resolution: invalid ? "invalid" : "shadowed",
      auth: authFor(raw, registeredName, needsAuth, transport),
      approvalOpinions: [],
      restrictionOpinions: [],
      enablement: {
        enabled: false,
        canToggle: false,
        mechanism: null,
        reason: "This definition has not been resolved yet.",
      },
      definitionEditability,
      diagnostics,
      hardcodedSecretFields: secrets,
      missingEnvironmentVariables: missing,
      effectTiming: source.kind === "plugin" ? "reload-plugins" : "new-session",
      safeDefinition: safeDefinition(raw, transport),
    },
  };
}

function serverMap(value: unknown): RawObject | undefined {
  if (!isRecord(value)) return undefined;
  return isRecord(value.mcpServers) ? value.mcpServers : value;
}

function addMap(candidates: Candidate[], value: unknown, source: McpSourceRef, needsAuth: Set<string>, issues: McpInventoryIssue[]) {
  const map = serverMap(value);
  if (!map) {
    issues.push({ severity: "error", code: "invalid-envelope", message: `${source.label} MCP configuration must contain an mcpServers object.`, path: source.path });
    return;
  }
  for (const [name, raw] of Object.entries(map)) candidates.push(makeCandidate(name, raw, source, needsAuth));
}

function pluginDeclarations(plugin: McpPluginInput, issues: McpInventoryIssue[]): Array<{ value: unknown; path?: string }> {
  const manifestPath = join(plugin.installPath, ".claude-plugin", "plugin.json");
  const manifest = readObject(manifestPath, issues, `${plugin.pluginId} manifest`) ?? {};
  const declaration = manifest.mcpServers;
  const values = declaration === undefined ? [".mcp.json"] : Array.isArray(declaration) ? declaration : [declaration];
  const result: Array<{ value: unknown; path?: string }> = [];
  for (const value of values) {
    if (typeof value === "string") {
      const path = safePluginPath(plugin.installPath, value);
      if (!path) {
        issues.push({ severity: "error", code: "plugin-path-escape", message: `${plugin.pluginId} declares an MCP path outside its plugin root.` });
        continue;
      }
      const parsed = readObject(path, issues, `${plugin.pluginId} MCP configuration`);
      if (parsed) result.push({ value: parsed, path });
    } else result.push({ value });
  }
  return result;
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : [];
}

function approvalState(candidates: Candidate[], projectState: RawObject | undefined, settings: SourcedSettings[]) {
  const opinionsByName = new Map<string, McpApprovalOpinion[]>();
  const add = (name: string, opinion: McpApprovalOpinion) => {
    const current = opinionsByName.get(name);
    if (current) current.push(opinion); else opinionsByName.set(name, [opinion]);
  };
  for (const name of stringArray(projectState?.enabledMcpjsonServers)) add(name, { source: "~/.claude.json project state", state: "approved" });
  for (const name of stringArray(projectState?.disabledMcpjsonServers)) add(name, { source: "~/.claude.json project state", state: "rejected" });
  for (const tier of settings) {
    for (const name of stringArray(tier.value.enabledMcpjsonServers)) add(name, { source: tier.source, state: "approved" });
    for (const name of stringArray(tier.value.disabledMcpjsonServers)) add(name, { source: tier.source, state: "rejected" });
    if (tier.value.enableAllProjectMcpServers === true) add("*", { source: tier.source, state: "approve-all" });
  }
  for (const candidate of candidates) {
    if (candidate.item.source.kind !== "project" || !candidate.item.effective) continue;
    const opinions = [...(opinionsByName.get(candidate.item.name) ?? []), ...(opinionsByName.get("*") ?? [])];
    candidate.item.approvalOpinions = opinions;
    const rejected = opinions.some((entry) => entry.state === "rejected");
    const approved = opinions.some((entry) => entry.state === "approved" || entry.state === "approve-all");
    candidate.item.access = rejected ? "rejected" : approved ? "approved" : "pending";
    if (rejected && approved) candidate.item.diagnostics.push({ severity: "warning", code: "approval-conflict", message: "Approval sources disagree. Rejection is treated as the safe effective state." });
  }
}

function wildcardMatches(pattern: string, value: string): boolean {
  const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replaceAll("*", ".*");
  try { return new RegExp(`^${escaped}$`, "i").test(value); } catch { return false; }
}

function entryMatches(entry: unknown, candidate: Candidate): boolean {
  if (!isRecord(entry)) return false;
  if (typeof entry.serverName === "string"
    && (entry.serverName === candidate.item.name || entry.serverName === candidate.item.registeredName)) return true;
  if (typeof entry.serverUrl === "string" && typeof candidate.raw.url === "string") return wildcardMatches(entry.serverUrl, candidate.raw.url);
  if (Array.isArray(entry.serverCommand) && typeof candidate.raw.command === "string") {
    return JSON.stringify(entry.serverCommand) === JSON.stringify([candidate.raw.command, ...(Array.isArray(candidate.raw.args) ? candidate.raw.args : [])]);
  }
  return false;
}

function applyRestrictions(candidates: Candidate[], settings: SourcedSettings[]) {
  const allowSources = settings.filter((tier) => Array.isArray(tier.value.allowedMcpServers));
  const managedOnly = settings.some((tier) => tier.source === "policySettings" && tier.value.allowManagedMcpServersOnly === true);
  const effectiveAllowSources = managedOnly ? allowSources.filter((tier) => tier.source === "policySettings") : allowSources;
  const allowed = effectiveAllowSources.flatMap((tier) => tier.value.allowedMcpServers as unknown[]);
  const allowlistPresent = effectiveAllowSources.length > 0;
  const connectorsDisabled = settings.some((tier) => tier.value.disableClaudeAiConnectors === true);
  for (const candidate of candidates) {
    if (!candidate.item.effective) continue;
    const deniedMatches = settings.filter((tier) =>
      Array.isArray(tier.value.deniedMcpServers)
      && tier.value.deniedMcpServers.some((entry) => entryMatches(entry, candidate)));
    const deniedMatch = deniedMatches.length > 0;
    const allowedMatch = !allowlistPresent || allowed.some((entry) => entryMatches(entry, candidate));
    const connectorBlocked = candidate.item.source.kind === "connector" && connectorsDisabled;
    if (!deniedMatch && allowedMatch && !connectorBlocked) continue;
    candidate.item.restrictionOpinions = [
      ...deniedMatches.map((tier) => ({ source: tier.source, kind: "denied" as const })),
      ...(!allowedMatch ? effectiveAllowSources.map((tier) => ({ source: tier.source, kind: "not-allowed" as const })) : []),
      ...(connectorBlocked
        ? settings.filter((tier) => tier.value.disableClaudeAiConnectors === true)
          .map((tier) => ({ source: tier.source, kind: "connectors-disabled" as const }))
        : []),
    ];
    candidate.item.effective = false;
    candidate.item.resolution = "policy-blocked";
    candidate.item.diagnostics.push({ severity: "warning", code: "policy-blocked", message: connectorBlocked
      ? "Claude.ai connectors are disabled by settings."
      : deniedMatch ? "A deniedMcpServers rule blocks this server." : "No allowedMcpServers rule admits this server." });
  }
}

function applyEnablement(candidates: Candidate[], projectDir?: string) {
  const writableSettingsSource = projectDir ? "localSettings" : "userSettings";
  for (const candidate of candidates) {
    const item = candidate.item;
    if (item.source.kind === "project") {
      const rejectedOutsideTarget = item.approvalOpinions.some((opinion) =>
        opinion.state === "rejected" && opinion.source !== writableSettingsSource);
      const resolutionEligible = item.resolution === "effective";
      item.enablement = {
        enabled: resolutionEligible && item.access === "approved",
        canToggle: resolutionEligible && (!rejectedOutsideTarget || item.access !== "rejected"),
        mechanism: resolutionEligible ? "project-access" : null,
        reason: !resolutionEligible
          ? "Resolve this definition's state before changing project access."
          : rejectedOutsideTarget && item.access === "rejected"
            ? "A higher or shared settings tier rejects this server."
            : undefined,
      };
      continue;
    }

    const disabledOnlyAtWritableTier = item.resolution === "policy-blocked"
      && item.restrictionOpinions.length > 0
      && item.restrictionOpinions.every((opinion) =>
        opinion.kind === "denied" && opinion.source === writableSettingsSource);
    const canDisable = item.resolution === "effective" && item.source.kind !== "managed";
    const canEnable = disabledOnlyAtWritableTier && item.source.kind !== "managed";
    item.enablement = {
      enabled: item.resolution === "effective",
      canToggle: canDisable || canEnable,
      mechanism: canDisable || canEnable ? "settings-deny" : null,
      reason: canDisable || canEnable
        ? undefined
        : item.source.kind === "managed"
          ? "Managed MCP definitions can only be changed by policy."
          : item.resolution === "policy-blocked"
            ? "Another settings or policy rule blocks this server."
            : item.resolution === "shadowed"
              ? "This definition is shadowed by a higher-precedence server."
              : item.resolution === "suppressed-by-managed"
                ? "Managed MCP configuration suppresses this definition."
                : "Fix this definition before changing its enablement.",
    };
  }
}

function markEffective(candidate: Candidate) {
  candidate.item.effective = true;
  candidate.item.resolution = candidate.item.diagnostics.some((entry) => entry.severity === "error") ? "invalid" : "effective";
}

function resolveCandidates(candidates: Candidate[], managedExclusive: boolean, allowConnectorsWithManaged: boolean) {
  if (managedExclusive) {
    for (const candidate of candidates) {
      if (candidate.item.source.kind === "managed" || (allowConnectorsWithManaged && candidate.item.source.kind === "connector")) markEffective(candidate);
      else {
        candidate.item.resolution = "suppressed-by-managed";
        candidate.item.diagnostics.push({ severity: "info", code: "managed-exclusive", message: "Managed MCP configuration suppresses this definition." });
      }
    }
    return;
  }

  const winnersByName = new Map<string, Candidate>();
  const endpointWinners = new Map<string, Candidate>();
  for (const kind of ["local", "project", "user"] as const) {
    for (const candidate of candidates.filter((entry) => entry.item.source.kind === kind)) {
      const winner = winnersByName.get(candidate.item.name);
      if (!winner) {
        winnersByName.set(candidate.item.name, candidate);
        markEffective(candidate);
        if (candidate.endpointKey) endpointWinners.set(candidate.endpointKey, candidate);
      } else candidate.item.shadowedBy = winner.item.source;
    }
  }
  for (const kind of ["plugin", "connector"] as const) {
    for (const candidate of candidates.filter((entry) => entry.item.source.kind === kind)) {
      const winner = candidate.endpointKey ? endpointWinners.get(candidate.endpointKey) : undefined;
      if (winner) candidate.item.shadowedBy = winner.item.source;
      else {
        markEffective(candidate);
        if (candidate.endpointKey) endpointWinners.set(candidate.endpointKey, candidate);
      }
    }
  }
}

function compareItems(a: McpServerListItem, b: McpServerListItem) {
  const order: Record<McpSourceKind, number> = { local: 0, project: 1, user: 2, plugin: 3, connector: 4, managed: 5 };
  return order[a.source.kind] - order[b.source.kind] || a.source.label.localeCompare(b.source.label) || a.name.localeCompare(b.name);
}

export function listMcpServers(input: ListMcpInput): McpInventory {
  const issues: McpInventoryIssue[] = [];
  const candidates: Candidate[] = [];
  const authCache = readObject(join(input.userDir, "mcp-needs-auth-cache.json"), issues, "MCP auth cache") ?? {};
  const needsAuth = new Set(Object.keys(authCache));
  const claudePath = claudeJsonPath(input.userDir);
  const claudeJson = claudePath ? readObject(claudePath, issues, "~/.claude.json") : undefined;
  const projectState = input.projectDir && isRecord(claudeJson?.projects)
    ? (claudeJson.projects as RawObject)[input.projectDir]
    : undefined;
  const projectStateObject = isRecord(projectState) ? projectState : undefined;

  if (input.projectDir && projectStateObject?.mcpServers !== undefined) {
    addMap(candidates, projectStateObject.mcpServers, makeSource("local", "Local", { path: claudePath }), needsAuth, issues);
  }
  if (input.projectDir) {
    const projectPath = join(input.projectDir, ".mcp.json");
    const projectFile = readObject(projectPath, issues, `${input.projectLabel ?? basename(input.projectDir)} .mcp.json`);
    if (projectFile) addMap(candidates, projectFile, makeSource("project", input.projectLabel ?? basename(input.projectDir), { path: projectPath }), needsAuth, issues);
  }
  if (claudeJson?.mcpServers !== undefined) {
    addMap(candidates, claudeJson.mcpServers, makeSource("user", "User", { path: claudePath }), needsAuth, issues);
  }

  for (const plugin of input.plugins ?? []) {
    const pluginName = plugin.pluginId.split("@")[0] ?? plugin.pluginId;
    for (const declaration of pluginDeclarations(plugin, issues)) {
      const source = makeSource("plugin", pluginName, { path: declaration.path, pluginId: plugin.pluginId });
      addMap(candidates, declaration.value, source, needsAuth, issues);
    }
  }

  const connectorNames = stringArray(claudeJson?.claudeAiMcpEverConnected);
  for (const name of connectorNames) {
    const source = makeSource("connector", "Claude.ai");
    const candidate = makeCandidate(name, { type: "connector" }, source, needsAuth);
    candidate.item.transport = "connector";
    candidate.item.endpointLabel = "Claude.ai connector";
    candidate.item.safeDefinition.type = "connector";
    candidate.item.auth = needsAuth.has(name) ? "needs-auth" : "unknown";
    candidate.item.diagnostics = candidate.item.diagnostics.filter((entry) => entry.code !== "unsupported-transport");
    candidate.item.diagnostics.push({ severity: "info", code: "historical-connector", message: "This account has connected this connector before; static configuration does not prove it is currently connected." });
    candidates.push(candidate);
  }

  const managedPath = input.managedMcpPath ?? MANAGED_MCP_PATH;
  const managedFile = readObject(managedPath, issues, "managed-mcp.json");
  if (managedFile) addMap(candidates, managedFile, makeSource("managed", "Managed", { path: managedPath }), needsAuth, issues);
  const managedExclusive = managedFile !== undefined;
  const allowConnectorsWithManaged = input.settingsSources.some((tier) => tier.source === "policySettings" && tier.value.allowAllClaudeAiMcps === true);
  resolveCandidates(candidates, managedExclusive, allowConnectorsWithManaged);
  approvalState(candidates, projectStateObject, input.settingsSources);
  applyRestrictions(candidates, input.settingsSources);
  applyEnablement(candidates, input.projectDir);

  const stalePath = join(input.userDir, "mcp.json");
  if (existsSync(stalePath)) issues.push({ severity: "warning", code: "legacy-mcp-config", message: "A legacy mcp.json exists in the config root but Claude Code no longer loads it.", path: stalePath });

  return {
    servers: candidates.map((candidate) => candidate.item).sort(compareItems),
    issues,
    trust: {
      projectDir: input.projectDir,
      accepted: typeof projectStateObject?.hasTrustDialogAccepted === "boolean" ? projectStateObject.hasTrustDialogAccepted : undefined,
      approvalSources: [...new Set(candidates.flatMap((candidate) => candidate.item.approvalOpinions.map((opinion) => opinion.source)))],
    },
    managedExclusive,
    staleConfigPath: existsSync(stalePath) ? stalePath : undefined,
  };
}
