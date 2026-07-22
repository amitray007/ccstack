import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { readInstalledPluginsFile } from "./installed-plugins";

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

interface KnownMarketplace {
  source?: Record<string, unknown>;
  installLocation?: unknown;
  lastUpdated?: unknown;
}

export function listCatalogPlugins(userDir: string): CatalogPluginItem[] {
  const known = readJSONObject(join(userDir, "plugins", "known_marketplaces.json"));
  const installed = readInstalledPluginsFile(userDir)?.plugins ?? {};
  if (!known) return [];

  const result: CatalogPluginItem[] = [];
  for (const [marketplace, rawMarketplace] of Object.entries(known)) {
    const marketplaceRecord = asRecord(rawMarketplace) as KnownMarketplace | undefined;
    const installLocation = stringValue(marketplaceRecord?.installLocation);
    if (!installLocation) continue;
    const catalog = readJSONObject(join(installLocation, ".claude-plugin", "marketplace.json"));
    if (!catalog || !Array.isArray(catalog.plugins)) continue;

    const metadata = asRecord(catalog.metadata);
    const marketplaceVersion = stringValue(metadata?.version) ?? stringValue(catalog.version);
    for (const rawPlugin of catalog.plugins) {
      const plugin = asRecord(rawPlugin);
      const name = stringValue(plugin?.name);
      if (!plugin || !name) continue;
      const id = `${name}@${marketplace}`;
      result.push({
        id,
        name,
        marketplace,
        marketplaceSource: marketplaceSourceLabel(marketplaceRecord?.source),
        marketplaceLastUpdated: stringValue(marketplaceRecord?.lastUpdated),
        displayName: stringValue(plugin.displayName) ?? name,
        description: stringValue(plugin.description),
        version: stringValue(plugin.version) ?? marketplaceVersion,
        category: stringValue(plugin.category),
        author: stringValue(asRecord(plugin.author)?.name),
        homepage: stringValue(plugin.homepage),
        installedScopes: (installed[id] ?? []).map((record) => ({
          scope: record.scope,
          projectPath: record.projectPath,
        })),
      });
    }
  }

  return result.sort((a, b) =>
    a.displayName.localeCompare(b.displayName) || a.marketplace.localeCompare(b.marketplace),
  );
}

function marketplaceSourceLabel(source: Record<string, unknown> | undefined): string {
  const kind = stringValue(source?.source);
  const location = stringValue(source?.repo) ?? stringValue(source?.url) ?? stringValue(source?.path);
  if (kind && location) return `${kind}: ${location}`;
  return location ?? kind ?? "Registered marketplace";
}

function readJSONObject(path: string): Record<string, unknown> | undefined {
  if (!existsSync(path)) return undefined;
  try {
    return asRecord(JSON.parse(readFileSync(path, "utf8")));
  } catch {
    return undefined;
  }
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

function stringValue(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}
