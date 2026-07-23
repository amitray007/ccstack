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
  approvalOpinions: Array<{ source: string; state: "approved" | "rejected" | "approve-all" }>;
  restrictionOpinions: Array<{ source: string; kind: "denied" | "not-allowed" | "connectors-disabled" }>;
  enablement: {
    enabled: boolean;
    canToggle: boolean;
    mechanism: "project-access" | "settings-deny" | null;
    reason?: string;
  };
  definitionEditability: {
    canEdit: boolean;
    method: "project-file" | "claude-replace" | null;
    reason?: string;
  };
  diagnostics: McpDiagnostic[];
  hardcodedSecretFields: string[];
  missingEnvironmentVariables: string[];
  effectTiming: "new-session" | "reload-plugins";
  safeDefinition: McpSafeDefinition;
}

export interface McpInventory {
  servers: McpServerListItem[];
  issues: Array<McpDiagnostic & { path?: string }>;
  trust: { projectDir?: string; accepted?: boolean; approvalSources: string[] };
  managedExclusive: boolean;
  staleConfigPath?: string;
}

export interface EditableMcpDefinition {
  type: "stdio" | "http" | "sse" | "ws";
  command?: string;
  args?: string[];
  url?: string;
  timeout?: number | null;
  alwaysLoad?: boolean | null;
}

export type McpProjectOperation =
  | { action: "edit"; name: string; definition: EditableMcpDefinition }
  | { action: "create"; name: string; definition: EditableMcpDefinition }
  | { action: "delete"; name: string }
  | { action: "access"; name: string; state: "approved" | "rejected" | "pending" };

export type McpCliScope = "user" | "local";
export type McpCliOperation =
  | { action: "create"; scope: McpCliScope; name: string; definition: EditableMcpDefinition }
  | { action: "replace"; scope: McpCliScope; name: string; definition: EditableMcpDefinition }
  | { action: "delete"; scope: McpCliScope; name: string };

export interface McpOperationPreview {
  fingerprint: string;
  summary: string;
  changes: string[];
  warnings: string[];
  effect: "new-session";
}

export type McpApplyResult = { status: "applied"; changedFiles: string[] } | { status: "no-op" };
export type McpCliApplyResult = { status: "applied"; output: string };
export interface McpEnablementOperation { id: string; enabled: boolean }

function withQuery(path: string, params: Record<string, string | undefined>) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) if (value) query.set(key, value);
  const suffix = query.toString();
  return suffix ? `${path}?${suffix}` : path;
}

export async function fetchMcpInventory(opts: { projectDir?: string; view?: "project" } = {}): Promise<McpInventory> {
  const response = await fetch(withQuery("/api/mcp", opts));
  if (!response.ok) {
    const body = await response.json().catch(() => ({})) as { error?: string };
    throw new Error(body.error ?? `Could not load MCP servers (${response.status}).`);
  }
  return await response.json() as McpInventory;
}

async function operationRequest<T>(
  endpoint: "preview" | "apply",
  projectDir: string,
  body: unknown,
): Promise<T> {
  const response = await fetch(withQuery(`/api/mcp/project/operations/${endpoint}`, { projectDir }), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const result = await response.json().catch(() => ({})) as T & { error?: string };
  if (!response.ok) throw new Error(result.error ?? `Could not ${endpoint} MCP change.`);
  return result;
}

export function previewMcpOperation(projectDir: string, operation: McpProjectOperation): Promise<McpOperationPreview> {
  return operationRequest("preview", projectDir, operation);
}

export function applyMcpOperation(
  projectDir: string,
  operation: McpProjectOperation,
  fingerprint: string,
): Promise<McpApplyResult> {
  return operationRequest("apply", projectDir, { operation, fingerprint });
}

async function enablementRequest<T>(
  endpoint: "preview" | "apply",
  body: unknown,
  projectDir?: string,
): Promise<T> {
  const response = await fetch(withQuery(`/api/mcp/enablement/${endpoint}`, { projectDir }), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const result = await response.json().catch(() => ({})) as T & { error?: string };
  if (!response.ok) throw new Error(result.error ?? `Could not ${endpoint} MCP enablement.`);
  return result;
}

export function previewMcpEnablement(
  operation: McpEnablementOperation,
  projectDir?: string,
): Promise<McpOperationPreview> {
  return enablementRequest("preview", operation, projectDir);
}

export function applyMcpEnablement(
  operation: McpEnablementOperation,
  fingerprint: string,
  projectDir?: string,
): Promise<McpApplyResult> {
  return enablementRequest("apply", { operation, fingerprint }, projectDir);
}

async function cliOperationRequest<T>(
  endpoint: "preview" | "apply",
  body: unknown,
  projectDir?: string,
): Promise<T> {
  const response = await fetch(withQuery(`/api/mcp/cli/operations/${endpoint}`, { projectDir }), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const result = await response.json().catch(() => ({})) as T & { error?: string };
  if (!response.ok) throw new Error(result.error ?? `Could not ${endpoint} MCP change.`);
  return result;
}

export function previewMcpCliOperation(
  operation: McpCliOperation,
  projectDir?: string,
): Promise<McpOperationPreview> {
  return cliOperationRequest("preview", operation, projectDir);
}

export function applyMcpCliOperation(
  operation: McpCliOperation,
  fingerprint: string,
  projectDir?: string,
): Promise<McpCliApplyResult> {
  return cliOperationRequest("apply", { operation, fingerprint }, projectDir);
}
