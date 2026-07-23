import type { ProvenanceSource } from "./skills-api";
import type { SettingsMutationPreview } from "./settings-operations-api";
import { applySettingsOperation, previewSettingsOperation } from "./settings-operations-api";

export type MarketplaceView = "user" | "project";
export type MarketplaceScope = "user" | "project" | "local";

export interface MarketplaceDeclaration {
  source: ProvenanceSource;
  scope?: MarketplaceScope;
  label: string;
  value: Record<string, unknown>;
  editable: boolean;
  effective: boolean;
}

export interface MarketplaceItem {
  name: string;
  sourceLabel: string;
  sourceKind: string;
  sourceValue?: string;
  registered: boolean;
  declared: boolean;
  sourceDrift: boolean;
  seedManaged: boolean;
  installLocation?: string;
  lastUpdated?: string;
  catalogPath?: string;
  catalogDescription?: string;
  catalogVersion?: string;
  pluginCount: number;
  installedPluginCount: number;
  blockedPluginCount: number;
  declarations: MarketplaceDeclaration[];
  issues: string[];
}

export interface MarketplaceInventory {
  view: MarketplaceView;
  marketplaces: MarketplaceItem[];
  registeredCount: number;
  declaredCount: number;
  driftCount: number;
  seedDirectory?: string;
  issues: string[];
}

export type MarketplaceMutationOperation =
  | {
    action: "set";
    scope: MarketplaceScope;
    name: string;
    source: Record<string, unknown>;
  }
  | {
    action: "remove";
    scope: MarketplaceScope;
    name: string;
  };

export async function fetchMarketplaces(
  view: MarketplaceView,
  projectDir?: string,
): Promise<MarketplaceInventory> {
  const params = new URLSearchParams({ view });
  if (projectDir) params.set("projectDir", projectDir);
  const response = await fetch(`/api/marketplaces?${params.toString()}`);
  if (!response.ok) throw new Error(`GET /api/marketplaces failed: ${response.status}`);
  return await response.json() as MarketplaceInventory;
}

export function previewMarketplaceMutation(
  operation: MarketplaceMutationOperation,
  projectDir?: string,
): Promise<SettingsMutationPreview<MarketplaceMutationOperation>> {
  return previewSettingsOperation(
    "/api/marketplaces/operations/preview",
    operation,
    projectDir,
  );
}

export function applyMarketplaceMutation(
  preview: SettingsMutationPreview<MarketplaceMutationOperation>,
  projectDir?: string,
) {
  return applySettingsOperation(
    "/api/marketplaces/operations/apply",
    preview,
    projectDir,
  );
}
