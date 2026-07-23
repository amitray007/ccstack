import type { ProvenanceSource } from "./skills-api";

export type MonitorInstallScope = "user" | "project" | "local" | "managed";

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
  configuredState: "enabled" | "disabled" | "no-opinion";
  effectiveEnabled: boolean;
  winningSource?: ProvenanceSource;
  canToggle: boolean;
  toggleReason?: string;
  bareRelativeCommand: boolean;
  valid: boolean;
  diagnostics: Array<{
    code: string;
    severity: "info" | "warning" | "error";
    message: string;
  }>;
}

export interface MonitorInventory {
  monitors: MonitorListItem[];
  issues: Array<{
    code: string;
    severity: "info" | "warning" | "error";
    message: string;
    pluginId?: string;
    path?: string;
  }>;
}

function withQuery(path: string, params: Record<string, string | undefined>) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) if (value) query.set(key, value);
  const suffix = query.toString();
  return suffix ? `${path}?${suffix}` : path;
}

export async function fetchMonitors(opts: {
  projectDir?: string;
  view?: "project";
} = {}): Promise<MonitorInventory> {
  const response = await fetch(withQuery("/api/monitors", opts));
  if (!response.ok) throw new Error(`GET /api/monitors failed: ${response.status}`);
  return await response.json() as MonitorInventory;
}
