import type { ProvenanceSource, Diff, ApplyResult, SkillOverrideScope } from "./skills-api";

export interface PluginInstallRecord {
  scope: string;
  installPath: string;
  version: string;
  installedAt?: string;
  lastUpdated?: string;
  gitCommitSha?: string;
  projectPath?: string;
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

export interface PluginEnablementTier {
  source: ProvenanceSource;
  state: "enabled" | "disabled";
  isWinner: boolean;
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
  installs: PluginInstallRecord[];
  installed: boolean;
  availableInProject: boolean;
  marketplaceKnown: boolean;
  orphanReason?: "not-installed" | "unknown-marketplace";
  configuredState: "enabled" | "disabled" | "no-opinion";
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

export type PluginComponentKind = keyof PluginComponentSummary;
export type PluginComponentSurface =
  | "skills"
  | "commands"
  | "agents"
  | "hooks"
  | "mcp"
  | "lsp"
  | "monitors"
  | "channels"
  | "theme-keys"
  | "output-styles";

export interface PluginComponentInstallRef {
  key: string;
  scope: string;
  installPath: string;
  projectPath?: string;
  version: string;
}

export type PluginComponentDestination =
  | {
      status: "available";
      surface: PluginComponentSurface;
      selection: { kind: "id" | "path"; value: string };
    }
  | {
      status: "unavailable";
      surface: PluginComponentSurface;
      reason: string;
    };

export interface PluginComponentRef {
  key: string;
  kind: PluginComponentKind;
  label: string;
  pluginId: string;
  install: PluginComponentInstallRef;
  sourcePath?: string;
  destination: PluginComponentDestination;
}

export interface PluginComponentInventory {
  pluginId: string;
  components: PluginComponentRef[];
  counts: PluginComponentSummary;
}

export type PluginWriteState = "enabled" | "disabled" | "inherit";
export type PluginOperationAction = "update" | "uninstall";
export type PluginOperationScope = "user" | "project" | "local" | "managed";
export type PluginInstallScope = "user" | "project" | "local";

export interface CatalogPluginItem {
  id: string;
  name: string;
  marketplace: string;
  marketplaceSource: string;
  marketplaceLastUpdated?: string;
  displayName: string;
  description?: string;
  version?: string;
  category?: string;
  author?: string;
  homepage?: string;
  installedScopes: Array<{ scope: string; projectPath?: string }>;
}

export interface PluginInstallPreview {
  action: "install";
  pluginId: string;
  displayName: string;
  description?: string;
  marketplace: string;
  marketplaceSource: string;
  marketplaceLastUpdated?: string;
  version?: string;
  category?: string;
  installScope: PluginInstallScope;
  projectPath?: string;
  fingerprint: string;
}

export interface PluginOperationPreview {
  action: PluginOperationAction;
  pluginId: string;
  displayName: string;
  installScope: PluginOperationScope;
  installPath: string;
  projectPath?: string;
  version: string;
  shortCommit?: string;
  keepData: boolean;
  fingerprint: string;
  components: PluginComponentSummary;
  risks: string[];
  blockingDependents: string[];
  otherInstallCount: number;
  warnings: string[];
}

export interface PluginOperationResult {
  action: PluginOperationAction;
  pluginId: string;
  output: string;
  changed: boolean;
}

export function pluginOperationKey(
  pluginId: string,
  install: PluginInstallRecord,
  action: PluginOperationAction,
): string {
  return `${pluginId}:${install.scope}:${install.installPath}:${action}`;
}

export interface PluginChangePreview {
  diff: Diff;
  affectedPluginIds: string[];
  warnings: string[];
}

export class PluginChangeBlockedError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly details: { dependents?: string[]; closure?: string[]; missing?: string[] },
  ) {
    super(message);
    this.name = "PluginChangeBlockedError";
  }
}

function withQuery(path: string, params: Record<string, string | undefined>): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) if (value) query.set(key, value);
  const suffix = query.toString();
  return suffix ? `${path}?${suffix}` : path;
}

export async function fetchPlugins(opts: { projectDir?: string } = {}): Promise<PluginListItem[]> {
  const res = await fetch(withQuery("/api/plugins", { projectDir: opts.projectDir }));
  if (!res.ok) throw new Error(`GET /api/plugins failed: ${res.status}`);
  const body = (await res.json()) as { plugins: PluginListItem[] };
  return body.plugins;
}

export async function fetchPluginComponents(
  pluginId: string,
  opts: { projectDir?: string } = {},
): Promise<PluginComponentInventory> {
  const res = await fetch(withQuery(
    `/api/plugins/${encodeURIComponent(pluginId)}/components`,
    { projectDir: opts.projectDir },
  ));
  if (!res.ok) throw new Error(`GET /api/plugins/:id/components failed: ${res.status}`);
  return await res.json() as PluginComponentInventory;
}

export async function fetchPluginCatalog(): Promise<CatalogPluginItem[]> {
  const res = await fetch("/api/plugin-catalog");
  if (!res.ok) throw new Error(`GET /api/plugin-catalog failed: ${res.status}`);
  const body = (await res.json()) as { plugins: CatalogPluginItem[] };
  return body.plugins;
}

export async function previewPluginInstall(
  pluginId: string,
  installScope: PluginInstallScope,
  opts: { projectDir?: string },
): Promise<PluginInstallPreview> {
  const res = await fetch(
    withQuery(`/api/plugin-catalog/${encodeURIComponent(pluginId)}/install/preview`, {
      projectDir: opts.projectDir,
    }),
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ installScope }),
    },
  );
  if (!res.ok) throw await pluginOperationError(res, "Could not prepare this plugin install.");
  return (await res.json()) as PluginInstallPreview;
}

export async function applyPluginInstall(
  preview: PluginInstallPreview,
  opts: { projectDir?: string },
): Promise<{ action: "install"; pluginId: string; output: string }> {
  const res = await fetch(
    withQuery(`/api/plugin-catalog/${encodeURIComponent(preview.pluginId)}/install/apply`, {
      projectDir: opts.projectDir,
    }),
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        installScope: preview.installScope,
        fingerprint: preview.fingerprint,
      }),
    },
  );
  if (!res.ok) throw await pluginOperationError(res, "Could not install this plugin.");
  return (await res.json()) as { action: "install"; pluginId: string; output: string };
}

export async function dryRunPluginState(
  pluginId: string,
  state: PluginWriteState,
  opts: { scope: SkillOverrideScope; projectDir?: string; cascade?: boolean },
): Promise<PluginChangePreview> {
  const res = await fetch(
    withQuery(`/api/plugins/${encodeURIComponent(pluginId)}/enablement/diff`, {
      projectDir: opts.projectDir,
    }),
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ state, scope: opts.scope, cascade: opts.cascade }),
    },
  );
  if (!res.ok) {
    const body = await res.json().catch(() => ({})) as {
      error?: string;
      code?: string;
      dependents?: string[];
      closure?: string[];
      missing?: string[];
    };
    if (body.code) {
      throw new PluginChangeBlockedError(
        body.error ?? `Plugin change blocked: ${res.status}`,
        body.code,
        { dependents: body.dependents, closure: body.closure, missing: body.missing },
      );
    }
    throw new Error(body.error ?? `Plugin dry-run failed: ${res.status}`);
  }
  return (await res.json()) as PluginChangePreview;
}

export async function applyPluginState(
  pluginId: string,
  diff: Diff,
  opts: { scope: SkillOverrideScope; projectDir?: string },
): Promise<ApplyResult> {
  const res = await fetch(
    withQuery(`/api/plugins/${encodeURIComponent(pluginId)}/enablement/apply`, {
      scope: opts.scope,
      projectDir: opts.projectDir,
    }),
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ diff }),
    },
  );
  if (!res.ok) {
    const body = await res.json().catch(() => ({})) as { error?: string };
    throw new Error(body.error ?? `Plugin apply failed: ${res.status}`);
  }
  return ((await res.json()) as { result: ApplyResult }).result;
}

export async function previewPluginOperation(
  pluginId: string,
  action: PluginOperationAction,
  install: PluginInstallRecord,
  opts: { projectDir?: string; keepData?: boolean },
): Promise<PluginOperationPreview> {
  const res = await fetch(
    withQuery(`/api/plugins/${encodeURIComponent(pluginId)}/operations/preview`, {
      projectDir: opts.projectDir,
    }),
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        action,
        installScope: install.scope,
        installPath: install.installPath,
        keepData: opts.keepData,
      }),
    },
  );
  if (!res.ok) throw await pluginOperationError(res, "Could not prepare this plugin operation.");
  return (await res.json()) as PluginOperationPreview;
}

export async function applyPluginOperation(
  preview: PluginOperationPreview,
  opts: { projectDir?: string; keepData?: boolean },
): Promise<PluginOperationResult> {
  const res = await fetch(
    withQuery(`/api/plugins/${encodeURIComponent(preview.pluginId)}/operations/apply`, {
      projectDir: opts.projectDir,
    }),
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        action: preview.action,
        installScope: preview.installScope,
        installPath: preview.installPath,
        keepData: opts.keepData,
        fingerprint: preview.fingerprint,
      }),
    },
  );
  if (!res.ok) throw await pluginOperationError(res, "Could not complete this plugin operation.");
  return (await res.json()) as PluginOperationResult;
}

async function pluginOperationError(response: Response, fallback: string): Promise<Error> {
  const body = await response.json().catch(() => ({})) as { error?: string };
  return new Error(body.error ?? fallback);
}

export function provenanceLabel(source: ProvenanceSource | undefined): string {
  switch (source) {
    case "policySettings": return "Managed policy";
    case "flagSettings": return "Session flag";
    case "localSettings": return "Local project";
    case "projectSettings": return "Project";
    case "userSettings": return "Global";
    default: return "Default";
  }
}
