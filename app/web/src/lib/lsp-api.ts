import type { ProvenanceSource } from "./skills-api";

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
  configuredState: "enabled" | "disabled" | "no-opinion";
  effectiveEnabled: boolean;
  winningSource?: ProvenanceSource;
  canToggle: boolean;
  toggleReason?: string;
  configuration: {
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
  };
  binary: {
    status: "available" | "missing" | "unknown";
    path?: string;
    reason?: string;
  };
  valid: boolean;
  conflicts: string[];
  diagnostics: LspDiagnostic[];
}

export interface LspInventory {
  servers: LspServerListItem[];
  issues: Array<{
    code: string;
    severity: LspDiagnosticSeverity;
    message: string;
    pluginId?: string;
    path?: string;
  }>;
  recommendation: {
    status: "enabled" | "explicitly-disabled" | "auto-disabled";
    ignoredCount: number;
    neverPlugins: string[];
    readOnly: true;
  };
}

export type CustomLspScope = "user" | "project" | "local";

export interface CustomLspDefinition {
  name: string;
  command: string;
  args: string[];
  extensionToLanguage: Record<string, string>;
  diagnostics?: boolean;
  workspaceFolder?: string;
  startupTimeout?: number;
  shutdownTimeout?: number;
  restartOnCrash?: boolean;
  maxRestarts?: number;
}

export interface CustomLspOperation {
  scope: CustomLspScope;
  projectDir?: string;
  marketplaceName?: string;
  definition: CustomLspDefinition;
}

export interface ReviewedCustomLspOperation extends CustomLspOperation {
  marketplaceName: string;
}

export interface CustomLspPreview {
  operation: ReviewedCustomLspOperation;
  pluginName: string;
  pluginId: string;
  sourceRoot: string;
  pluginRoot: string;
  diff: {
    summary: string;
    files: Array<{ path: string; before?: string; after?: string }>;
  };
  fingerprint: string;
  commands: string[][];
  warnings: string[];
}

function withQuery(path: string, params: Record<string, string | undefined>) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) if (value) query.set(key, value);
  const suffix = query.toString();
  return suffix ? `${path}?${suffix}` : path;
}

export async function fetchLspInventory(opts: {
  projectDir?: string;
  view?: "project";
} = {}): Promise<LspInventory> {
  const response = await fetch(withQuery("/api/lsp", opts));
  if (!response.ok) throw new Error(`GET /api/lsp failed: ${response.status}`);
  return await response.json() as LspInventory;
}

export async function previewCustomLsp(operation: CustomLspOperation): Promise<CustomLspPreview> {
  const response = await fetch("/api/lsp/custom/preview", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ operation }),
  });
  if (!response.ok) throw await customLspError(response, "Could not prepare this custom LSP.");
  return await response.json() as CustomLspPreview;
}

export async function applyCustomLsp(preview: CustomLspPreview): Promise<{
  pluginId: string;
  sourceRoot: string;
  output: string;
  effect: "new-session";
}> {
  const response = await fetch("/api/lsp/custom/apply", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      operation: preview.operation,
      fingerprint: preview.fingerprint,
    }),
  });
  if (!response.ok) throw await customLspError(response, "Could not add this custom LSP.");
  return await response.json() as {
    pluginId: string;
    sourceRoot: string;
    output: string;
    effect: "new-session";
  };
}

async function customLspError(response: Response, fallback: string): Promise<Error> {
  const body = await response.json().catch(() => ({})) as { error?: string };
  return new Error(body.error || fallback);
}
