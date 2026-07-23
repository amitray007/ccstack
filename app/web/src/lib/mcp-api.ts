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
