export type PluginOwnedCopyAction = "adopt" | "reset" | "remove";
export type PluginOwnedCopyState =
  | "unadopted"
  | "clean"
  | "owned-modified"
  | "upstream-changed"
  | "diverged"
  | "owned-missing"
  | "upstream-missing";

export interface PluginOwnedCopySelector {
  pluginId: string;
  kind: "skills" | "commands";
  label: string;
  componentKey?: string;
}

export interface PluginOwnedCopyRecord {
  componentKey: string;
  pluginId: string;
  kind: "skills" | "commands";
  label: string;
  scope: "user" | "project";
  newPath: string;
  recordPath: string;
  inspection: {
    adopted: boolean;
    state: PluginOwnedCopyState;
    newPath: string;
    recordPath: string;
    upstream: "unchanged" | "changed" | "missing";
    owned: "unchanged" | "modified" | "missing";
  };
}

export interface PluginOwnedCopyPlan {
  action: PluginOwnedCopyAction;
  componentKey: string;
  newPath: string;
  recordPath: string;
  summary: string;
  fingerprint: string;
  changes: Array<{
    area: "owned" | "baseline" | "metadata";
    action: "create" | "replace" | "delete";
    path: string;
    bytes?: number;
    sha256?: string;
  }>;
}

export type PluginOwnedCopyApplyResult =
  | { status: "applied"; newPath: string; changedFiles: string[] }
  | { status: "no-op"; newPath: string };

interface ScopeOptions {
  projectDir?: string;
  view: "user" | "project";
}

export async function fetchPluginOwnedCopies(
  options: ScopeOptions,
): Promise<PluginOwnedCopyRecord[]> {
  const response = await fetch(withScope("/api/plugin-owned-copies", options));
  if (!response.ok) throw new Error(await errorMessage(response, "Could not inspect plugin copies."));
  const body = await response.json() as { records: PluginOwnedCopyRecord[] };
  return body.records;
}

export async function previewPluginOwnedCopy(
  options: ScopeOptions,
  action: PluginOwnedCopyAction,
  component: PluginOwnedCopySelector,
): Promise<PluginOwnedCopyPlan> {
  const response = await fetch(
    withScope("/api/plugin-owned-copies/operations/preview", options),
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action, component }),
    },
  );
  if (!response.ok) throw new Error(await errorMessage(response, "Could not review this plugin copy."));
  return await response.json() as PluginOwnedCopyPlan;
}

export async function applyPluginOwnedCopy(
  options: ScopeOptions,
  action: PluginOwnedCopyAction,
  component: PluginOwnedCopySelector,
  fingerprint: string,
): Promise<PluginOwnedCopyApplyResult> {
  const response = await fetch(
    withScope("/api/plugin-owned-copies/operations/apply", options),
    {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action, component, fingerprint }),
    },
  );
  if (!response.ok) throw new Error(await errorMessage(response, "Could not apply this plugin copy."));
  return await response.json() as PluginOwnedCopyApplyResult;
}

function withScope(path: string, options: ScopeOptions): string {
  const query = new URLSearchParams({ view: options.view });
  if (options.projectDir) query.set("projectDir", options.projectDir);
  return `${path}?${query.toString()}`;
}

async function errorMessage(response: Response, fallback: string): Promise<string> {
  try {
    const body = await response.json() as { error?: string };
    return body.error ?? fallback;
  } catch {
    return fallback;
  }
}
