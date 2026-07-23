import type { ProvenanceSource } from "./skills-api";

export type ChannelInstallScope = "user" | "project" | "local" | "managed";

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
  configuredState: "enabled" | "disabled" | "no-opinion";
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
  configFields: Array<{
    key: string;
    type: string;
    title?: string;
    description?: string;
    required: boolean;
    sensitive: boolean;
    multiple: boolean;
  }>;
  sensitiveConfigKeys: string[];
  valid: boolean;
  diagnostics: Array<{
    code: string;
    severity: "info" | "warning" | "error";
    message: string;
  }>;
}

export interface ChannelInventory {
  channels: ChannelListItem[];
  policy: {
    channelsEnabled?: boolean;
    channelsEnabledSource?: ProvenanceSource;
    allowedChannelPlugins?: Array<{ marketplace: string; plugin: string }>;
    allowedChannelPluginsSource?: ProvenanceSource;
    readOnly: true;
  };
  issues: Array<{
    code: string;
    severity: "info" | "warning" | "error";
    message: string;
    pluginId?: string;
    path?: string;
  }>;
  researchPreview: true;
}

function withQuery(path: string, params: Record<string, string | undefined>) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) if (value) query.set(key, value);
  const suffix = query.toString();
  return suffix ? `${path}?${suffix}` : path;
}

export async function fetchChannels(opts: {
  projectDir?: string;
  view?: "project";
} = {}): Promise<ChannelInventory> {
  const response = await fetch(withQuery("/api/channels", opts));
  if (!response.ok) throw new Error(`GET /api/channels failed: ${response.status}`);
  return await response.json() as ChannelInventory;
}
