import { lstatSync, readFileSync, readdirSync, realpathSync, statSync } from "node:fs";
import { basename, dirname, extname, join, relative, resolve, sep } from "node:path";
import type { ScopeName, Surface } from "./surface";
import {
  computeEffectiveSkillOverride,
  readSkillFrontmatter,
  type EffectiveSkillOverride,
  type InstalledPluginEntry,
  type SkillFrontmatterView,
} from "./skills";
import type { SourcedSettings } from "./effective-config";

/**
 * Commands are legacy-layout skills, but their identity is file-path-derived. This read model
 * deliberately stays separate from skills.ts so recursive `:` names never leak into the skill
 * directory resolver (commands.md §2 / §7).
 */

export type CommandSource =
  | { kind: "personal" }
  | { kind: "project"; label: string }
  | { kind: "plugin"; pluginId: string; pluginName: string; marketplace: string };

export interface CommandFrontmatterView extends SkillFrontmatterView {
  /** A `name:` key is accepted by the shared parser but never controls a command's identity. */
  ignoredName: string | undefined;
}

export interface CommandListItem {
  surface: Surface<"EditableConfig">;
  invocationName: string;
  source: CommandSource;
  frontmatter: CommandFrontmatterView;
  override: EffectiveSkillOverride | undefined;
  isPluginCommand: boolean;
}

export interface ListCommandsInput {
  userDir: string;
  projectDir?: string | undefined;
  projectLabel?: string | undefined;
  installedPlugins?: InstalledPluginEntry[];
  settingsSources: SourcedSettings[];
}

function isDirectory(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

function isFile(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

function safeEntries(path: string) {
  try {
    return readdirSync(path, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
  } catch {
    return [];
  }
}

function readJSON(path: string): Record<string, unknown> | undefined {
  try {
    const value = JSON.parse(readFileSync(path, "utf8")) as unknown;
    return typeof value === "object" && value !== null && !Array.isArray(value)
      ? value as Record<string, unknown>
      : undefined;
  } catch {
    return undefined;
  }
}

function safePluginPath(root: string, candidate: string): string | undefined {
  const resolvedRoot = resolve(root);
  const path = resolve(resolvedRoot, candidate);
  const prefix = resolvedRoot.endsWith(sep) ? resolvedRoot : `${resolvedRoot}${sep}`;
  return path === resolvedRoot || path.startsWith(prefix) ? path : undefined;
}

function commandNameFromPath(commandsDir: string, filePath: string): string {
  const relativePath = relative(commandsDir, filePath);
  const withoutExtension = relativePath.slice(0, -extname(relativePath).length);
  return withoutExtension.split(sep).filter(Boolean).join(":");
}

function readCommandFrontmatter(raw: string, invocationName: string): CommandFrontmatterView {
  const shared = readSkillFrontmatter(raw, invocationName);
  return {
    ...shared,
    // A fence-less command is valid but contributes no description to Claude's listing. The
    // skills reader's body-paragraph fallback is intentionally suppressed for this shape.
    description: shared.hasFrontmatter ? shared.description : undefined,
    nameDivergesFromDirectory: false,
    ignoredName: shared.name,
  };
}

function buildCommandItem(
  filePath: string,
  commandsDir: string,
  scope: ScopeName,
  source: CommandSource,
  pluginName?: string,
): CommandListItem {
  const localName = commandNameFromPath(commandsDir, filePath);
  const invocationName = pluginName ? `${pluginName}:${localName}` : localName;
  const realPath = (() => {
    try {
      return realpathSync(filePath);
    } catch {
      return filePath;
    }
  })();
  const isSymlink = (() => {
    try {
      return lstatSync(filePath).isSymbolicLink();
    } catch {
      return false;
    }
  })();
  const raw = (() => {
    try {
      return readFileSync(realPath, "utf8");
    } catch {
      return "";
    }
  })();

  return {
    surface: {
      tier: "EditableConfig",
      kind: "command",
      path: filePath,
      realPath,
      isSymlink,
      scope,
      identity: invocationName,
    },
    invocationName,
    source,
    frontmatter: readCommandFrontmatter(raw, invocationName),
    override: undefined,
    isPluginCommand: source.kind === "plugin",
  };
}

function discoverCommandDirectory(
  commandsDir: string,
  scope: ScopeName,
  source: CommandSource,
  pluginName?: string,
): CommandListItem[] {
  if (!isDirectory(commandsDir)) return [];
  const items: CommandListItem[] = [];

  function walk(dir: string) {
    for (const entry of safeEntries(dir)) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(path);
      } else if (entry.isFile() && extname(entry.name) === ".md") {
        items.push(buildCommandItem(path, commandsDir, scope, source, pluginName));
      }
    }
  }

  walk(commandsDir);
  return items;
}

function discoverPluginCommands(entry: InstalledPluginEntry): CommandListItem[] {
  const [pluginName = entry.pluginId, marketplace = ""] = entry.pluginId.split("@");
  const source: CommandSource = {
    kind: "plugin",
    pluginId: entry.pluginId,
    pluginName,
    marketplace,
  };
  const manifest = readJSON(join(entry.installPath, ".claude-plugin", "plugin.json"));
  const declaration = manifest?.commands;

  // An explicit declaration suppresses the default commands/ walk. This first file-backed
  // slice supports string paths and object `source` paths; inline `content` has no file and is
  // intentionally not presented as an editable command file.
  if (declaration !== undefined) {
    const declarations = Array.isArray(declaration) ? declaration : [declaration];
    const items: CommandListItem[] = [];
    for (const declared of declarations) {
      const rawPath = typeof declared === "string"
        ? declared
        : typeof declared === "object" && declared !== null && !Array.isArray(declared)
          ? (declared as Record<string, unknown>).source
          : undefined;
      if (typeof rawPath !== "string") continue;
      const path = safePluginPath(entry.installPath, rawPath);
      if (!path) continue;
      if (isFile(path) && extname(path) === ".md") {
        items.push(buildCommandItem(path, dirname(path), "plugin", source, pluginName));
      } else {
        items.push(...discoverCommandDirectory(path, "plugin", source, pluginName));
      }
    }
    return items;
  }

  return discoverCommandDirectory(join(entry.installPath, "commands"), "plugin", source, pluginName);
}

export function listCommands(input: ListCommandsInput): CommandListItem[] {
  const items: CommandListItem[] = [];
  items.push(...discoverCommandDirectory(join(input.userDir, "commands"), "user", { kind: "personal" }));

  if (input.projectDir) {
    items.push(...discoverCommandDirectory(
      join(input.projectDir, ".claude", "commands"),
      "project",
      { kind: "project", label: input.projectLabel ?? basename(input.projectDir) },
    ));
  }

  for (const plugin of input.installedPlugins ?? []) items.push(...discoverPluginCommands(plugin));

  for (const item of items) {
    if (!item.isPluginCommand) {
      item.override = computeEffectiveSkillOverride(input.settingsSources, item.invocationName);
    }
  }

  return items.sort((a, b) => a.invocationName.localeCompare(b.invocationName));
}
