import { createHash } from "node:crypto";
import {
  existsSync,
  readdirSync,
  readFileSync,
  realpathSync,
  statSync,
} from "node:fs";
import { basename, extname, join, relative, resolve, sep } from "node:path";
import type { SourcedSettings } from "./effective-config";
import { listAgents } from "./agents";
import { listChannels } from "./channels";
import { listCommands } from "./commands";
import { frontmatterToJS, parseFrontmatter } from "./frontmatter";
import { listHooks } from "./hooks";
import type { InstalledPluginRecord } from "./installed-plugins";
import { listLspServers } from "./lsp";
import { listMcpServers } from "./mcp";
import { listMonitors } from "./monitors";
import type { PluginComponentSummary, PluginListItem } from "./plugins";
import { listSkills, type InstalledPluginEntry } from "./skills";

/**
 * Canonical plugin component inventory for FS-12.
 *
 * Destination pages remain the authority for component identity. This module asks their
 * readers for the exact plugin-owned rows and carries the reader's selection value forward
 * instead of recreating a second, subtly different component scanner. Plugin themes and
 * output styles are the two deliberate exceptions: their owning pages currently enumerate
 * user/project-owned copies only, so they are discovered here but explicitly have no
 * drill-through destination.
 */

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
  /** Deterministic identity for this exact install record, not merely its scope. */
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
      selection: {
        kind: "id" | "path";
        value: string;
      };
    }
  | {
      status: "unavailable";
      surface: PluginComponentSurface;
      reason: string;
    };

export interface PluginComponentRef {
  /** Stable for the lifetime of an unchanged install and independent of enumeration order. */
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

export interface ListPluginComponentsInput {
  userDir: string;
  projectDir?: string;
  projectLabel?: string;
  settingsSources: SourcedSettings[];
  plugin: PluginListItem;
  pathEnv?: string;
}

const COMPONENT_ORDER: PluginComponentKind[] = [
  "skills",
  "commands",
  "agents",
  "hooks",
  "mcpServers",
  "lspServers",
  "monitors",
  "channels",
  "themes",
  "outputStyles",
];

const EMPTY_COUNTS: PluginComponentSummary = {
  skills: 0,
  commands: 0,
  agents: 0,
  hooks: 0,
  mcpServers: 0,
  lspServers: 0,
  monitors: 0,
  channels: 0,
  themes: 0,
  outputStyles: 0,
};

const UNAVAILABLE_THEME =
  "Plugin themes are not represented by the Themes destination reader yet.";
const UNAVAILABLE_OUTPUT_STYLE =
  "Plugin output styles are not represented by the Output styles destination reader yet.";
const UNAVAILABLE_INLINE_COMMAND =
  "Inline plugin commands have no file-backed Commands destination yet.";

export function listPluginComponents(
  input: ListPluginComponentsInput,
): PluginComponentInventory {
  const components: PluginComponentRef[] = [];

  for (const install of input.plugin.installs) {
    const installRef = componentInstallRef(input.plugin.id, install);
    const pluginEntry: InstalledPluginEntry = {
      pluginId: input.plugin.id,
      installPath: install.installPath,
    };
    const singleInstallPlugin: PluginListItem = {
      ...input.plugin,
      installs: [install],
      installPath: install.installPath,
    };

    const add = (component: Omit<PluginComponentRef, "key" | "pluginId" | "install">) => {
      const sourceLocator = component.sourcePath && pathInsideInstall(
        install.installPath,
        component.sourcePath,
      )
        ? relative(resolve(install.installPath), resolve(component.sourcePath))
        : component.destination.status === "available"
          ? `${component.destination.selection.kind}:${component.destination.selection.value}`
          : component.label;
      const key = stableKey(
        input.plugin.id,
        installRef.key,
        component.kind,
        sourceLocator,
        component.label,
      );
      components.push({
        ...component,
        key,
        pluginId: input.plugin.id,
        install: installRef,
      });
    };

    const skills = listSkills({
      userDir: input.userDir,
      projectDir: input.projectDir,
      projectLabel: input.projectLabel,
      installedPlugins: [pluginEntry],
      settingsSources: input.settingsSources,
    });
    for (const item of skills) {
      if (
        item.source.kind !== "plugin" ||
        item.source.pluginId !== input.plugin.id ||
        !pathInsideInstall(install.installPath, item.surface.path)
      ) continue;
      add({
        kind: "skills",
        label: item.invocationName,
        sourcePath: item.surface.path,
        destination: available("skills", "path", item.surface.path),
      });
    }

    const commands = listCommands({
      userDir: input.userDir,
      projectDir: input.projectDir,
      projectLabel: input.projectLabel,
      installedPlugins: [pluginEntry],
      settingsSources: input.settingsSources,
    });
    for (const item of commands) {
      if (
        item.source.kind !== "plugin" ||
        item.source.pluginId !== input.plugin.id ||
        !pathInsideInstall(install.installPath, item.surface.path)
      ) continue;
      add({
        kind: "commands",
        label: item.invocationName,
        sourcePath: item.surface.path,
        destination: available("commands", "path", item.surface.path),
      });
    }
    for (const item of discoverInlineCommands(install.installPath, input.plugin.name)) {
      add({
        kind: "commands",
        label: item.label,
        sourcePath: manifestPath(install.installPath),
        destination: unavailable("commands", UNAVAILABLE_INLINE_COMMAND),
      });
    }

    const agents = listAgents({
      userDir: input.userDir,
      projectDir: input.projectDir,
      projectLabel: input.projectLabel,
      installedPlugins: [pluginEntry],
      settingsSources: input.settingsSources,
    });
    for (const item of agents) {
      if (
        item.source.kind !== "plugin" ||
        item.source.pluginId !== input.plugin.id ||
        !pathInsideInstall(install.installPath, item.surface.path)
      ) continue;
      add({
        kind: "agents",
        label: item.invocationName,
        sourcePath: item.surface.path,
        destination: available("agents", "path", item.surface.path),
      });
    }

    const hooks = listHooks({
      userDir: input.userDir,
      projectDir: input.projectDir,
      settingsSources: input.settingsSources,
      installedPlugins: [pluginEntry],
    }).hooks;
    for (const item of hooks) {
      if (
        item.source.kind !== "plugin" ||
        item.source.pluginId !== input.plugin.id ||
        (item.source.path !== undefined &&
          !pathInsideInstall(install.installPath, item.source.path))
      ) continue;
      add({
        kind: "hooks",
        label: hookLabel(item),
        sourcePath: item.source.path ?? manifestPath(install.installPath),
        destination: available("hooks", "id", item.id),
      });
    }

    const mcp = listMcpServers({
      userDir: input.userDir,
      projectDir: input.projectDir,
      projectLabel: input.projectLabel,
      settingsSources: input.settingsSources,
      plugins: [pluginEntry],
    }).servers;
    for (const item of mcp) {
      if (
        item.source.kind !== "plugin" ||
        item.source.pluginId !== input.plugin.id ||
        (item.source.path !== undefined &&
          !pathInsideInstall(install.installPath, item.source.path))
      ) continue;
      add({
        kind: "mcpServers",
        label: item.name,
        sourcePath: item.source.path ?? manifestPath(install.installPath),
        destination: available("mcp", "id", item.id),
      });
    }

    const lsp = listLspServers({
      userDir: input.userDir,
      projectDir: input.projectDir,
      plugins: [singleInstallPlugin],
      pathEnv: input.pathEnv,
    }).servers;
    for (const item of lsp) {
      if (
        item.pluginId !== input.plugin.id ||
        resolve(item.installPath) !== resolve(install.installPath)
      ) continue;
      // Marketplace-inline definitions legitimately live outside the cache install. File
      // declarations, however, must remain contained in the install root.
      if (
        item.sourceKind === "plugin-file" &&
        !pathInsideInstall(install.installPath, item.sourcePath)
      ) continue;
      add({
        kind: "lspServers",
        label: item.name,
        sourcePath: item.sourcePath,
        destination: available("lsp", "id", item.id),
      });
    }

    const monitors = listMonitors({ plugins: [singleInstallPlugin] }).monitors;
    for (const item of monitors) {
      if (
        item.pluginId !== input.plugin.id ||
        resolve(item.installPath) !== resolve(install.installPath) ||
        !pathInsideInstall(install.installPath, item.sourcePath)
      ) continue;
      add({
        kind: "monitors",
        label: item.name,
        sourcePath: item.sourcePath,
        destination: available("monitors", "id", item.id),
      });
    }

    const channels = listChannels({
      plugins: [singleInstallPlugin],
      settingsSources: input.settingsSources,
    }).channels;
    for (const item of channels) {
      if (
        item.pluginId !== input.plugin.id ||
        resolve(item.installPath) !== resolve(install.installPath) ||
        !pathInsideInstall(install.installPath, item.sourcePath)
      ) continue;
      add({
        kind: "channels",
        label: item.displayName,
        sourcePath: item.sourcePath,
        destination: available("channels", "id", item.id),
      });
    }

    for (const item of discoverUnavailableFileComponents(
      install.installPath,
      "themes",
      ".json",
    )) {
      add({
        kind: "themes",
        label: themeName(item.path),
        sourcePath: item.path,
        destination: unavailable("theme-keys", UNAVAILABLE_THEME),
      });
    }

    for (const item of discoverUnavailableFileComponents(
      install.installPath,
      "outputStyles",
      ".md",
    )) {
      add({
        kind: "outputStyles",
        label: outputStyleName(item.path),
        sourcePath: item.path,
        destination: unavailable("output-styles", UNAVAILABLE_OUTPUT_STYLE),
      });
    }
  }

  const deduped = new Map<string, PluginComponentRef>();
  for (const component of components) deduped.set(component.key, component);
  const ordered = [...deduped.values()].sort(compareComponents);
  const counts = { ...EMPTY_COUNTS };
  for (const component of ordered) counts[component.kind] += 1;
  return { pluginId: input.plugin.id, components: ordered, counts };
}

function componentInstallRef(
  pluginId: string,
  install: InstalledPluginRecord,
): PluginComponentInstallRef {
  return {
    key: stableKey(
      pluginId,
      install.scope,
      install.projectPath ?? "",
      resolve(install.installPath),
    ),
    scope: install.scope,
    installPath: install.installPath,
    projectPath: install.projectPath,
    version: install.version,
  };
}

function available(
  surface: PluginComponentSurface,
  kind: "id" | "path",
  value: string,
): PluginComponentDestination {
  return { status: "available", surface, selection: { kind, value } };
}

function unavailable(
  surface: PluginComponentSurface,
  reason: string,
): PluginComponentDestination {
  return { status: "unavailable", surface, reason };
}

function hookLabel(item: ReturnType<typeof listHooks>["hooks"][number]): string {
  const matcher = item.matcher ? ` · ${item.matcher}` : "";
  return `${item.event}${matcher} · ${item.handler.type}`;
}

function stableKey(...parts: string[]): string {
  return createHash("sha256").update(parts.join("\0")).digest("hex").slice(0, 24);
}

function compareComponents(a: PluginComponentRef, b: PluginComponentRef): number {
  return COMPONENT_ORDER.indexOf(a.kind) - COMPONENT_ORDER.indexOf(b.kind) ||
    a.label.localeCompare(b.label) ||
    a.install.key.localeCompare(b.install.key) ||
    a.key.localeCompare(b.key);
}

function manifestPath(pluginRoot: string): string {
  return join(pluginRoot, ".claude-plugin", "plugin.json");
}

function pathInsideInstall(pluginRoot: string, candidate: string): boolean {
  const lexicalRoot = resolve(pluginRoot);
  const lexicalCandidate = resolve(candidate);
  if (!pathInside(lexicalRoot, lexicalCandidate)) return false;
  try {
    return pathInside(realpathSync(lexicalRoot), realpathSync(lexicalCandidate));
  } catch {
    return false;
  }
}

function pathInside(parent: string, candidate: string): boolean {
  const rel = relative(parent, candidate);
  return rel === "" || (rel !== ".." && !rel.startsWith(`..${sep}`));
}

interface DiscoveredFile {
  path: string;
}

/**
 * Themes use `experimental.themes`; output styles use top-level `outputStyles`. Both replace
 * their default folder when declared. Only files contained by the install root are returned,
 * including after symlink resolution.
 */
function discoverUnavailableFileComponents(
  pluginRoot: string,
  field: "themes" | "outputStyles",
  extension: ".json" | ".md",
): DiscoveredFile[] {
  const manifest = readObject(manifestPath(pluginRoot));
  const experimental = asRecord(manifest?.experimental);
  const declaration = field === "themes" ? experimental?.themes : manifest?.outputStyles;
  const defaultRelative = field === "themes" ? "themes" : "output-styles";
  const rawDeclarations = declaration === undefined
    ? [defaultRelative]
    : Array.isArray(declaration)
      ? declaration
      : [declaration];
  const paths = new Map<string, DiscoveredFile>();

  for (const raw of rawDeclarations) {
    if (typeof raw !== "string") continue;
    const declaredPath = resolve(pluginRoot, raw);
    if (!pathInsideInstall(pluginRoot, declaredPath)) continue;
    for (const path of filesWithExtension(declaredPath, extension)) {
      if (!pathInsideInstall(pluginRoot, path)) continue;
      const real = realpathSync(path);
      paths.set(real, { path });
    }
  }
  return [...paths.values()].sort((a, b) => a.path.localeCompare(b.path));
}

function filesWithExtension(path: string, extension: string): string[] {
  try {
    const stat = statSync(path);
    if (stat.isFile()) return extname(path) === extension ? [path] : [];
    if (!stat.isDirectory()) return [];
  } catch {
    return [];
  }

  const files: string[] = [];
  const walk = (dir: string) => {
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      const child = join(dir, entry.name);
      // Do not recurse through symlinked directories; a contained symlinked file is checked
      // by pathInsideInstall before it becomes a component.
      if (entry.isDirectory()) walk(child);
      else if ((entry.isFile() || entry.isSymbolicLink()) && extname(entry.name) === extension) {
        files.push(child);
      }
    }
  };
  walk(path);
  return files;
}

function themeName(path: string): string {
  const fallback = basename(path, ".json");
  const value = readObject(path);
  return typeof value?.name === "string" && value.name.trim() ? value.name.trim() : fallback;
}

function outputStyleName(path: string): string {
  const fallback = basename(path, ".md");
  try {
    const metadata = frontmatterToJS(parseFrontmatter(readFileSync(path, "utf8")));
    return typeof metadata?.name === "string" && metadata.name.trim()
      ? metadata.name.trim()
      : fallback;
  } catch {
    return fallback;
  }
}

function discoverInlineCommands(
  pluginRoot: string,
  pluginName: string,
): Array<{ label: string }> {
  const declaration = readObject(manifestPath(pluginRoot))?.commands;
  const entries = Array.isArray(declaration)
    ? declaration
    : declaration === undefined ? [] : [declaration];
  let inlineIndex = 0;
  const result: Array<{ label: string }> = [];
  for (const entry of entries) {
    const value = asRecord(entry);
    if (typeof value?.content !== "string") continue;
    inlineIndex += 1;
    const rawName = typeof value.name === "string" && value.name.trim()
      ? value.name.trim()
      : `inline-command-${inlineIndex}`;
    result.push({ label: `${pluginName}:${rawName}` });
  }
  return result;
}

function readObject(path: string): Record<string, unknown> | undefined {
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
