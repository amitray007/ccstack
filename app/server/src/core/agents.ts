import { lstatSync, readFileSync, readdirSync, realpathSync, statSync } from "node:fs";
import { basename, dirname, extname, join, relative, resolve, sep } from "node:path";
import { frontmatterToJS, parseFrontmatter } from "./frontmatter";
import type { InstalledPluginEntry } from "./skills";
import type { SourcedSettings, ProvenanceSource } from "./effective-config";
import type { ScopeName, Surface } from "./surface";

export type AgentSource =
  | { kind: "personal" }
  | { kind: "project"; label: string }
  | { kind: "plugin"; pluginId: string; pluginName: string; marketplace: string };

export interface AgentFrontmatterView {
  hasFrontmatter: boolean;
  name?: string;
  description?: string;
  model?: string;
  tools?: string[];
  color?: string;
  memory?: "user" | "project" | "local";
  fields: Record<string, unknown>;
  missingRequired: Array<"name" | "description">;
  pluginIgnoredFields: string[];
  effectiveTools?: string[];
}

export interface AgentListItem {
  surface: Surface<"EditableConfig">;
  invocationName: string;
  source: AgentSource;
  frontmatter: AgentFrontmatterView;
  isPluginAgent: boolean;
  disabled: boolean;
  denySources: ProvenanceSource[];
  duplicatePaths: string[];
}

export interface ListAgentsInput {
  userDir: string;
  projectDir?: string;
  projectLabel?: string;
  installedPlugins?: InstalledPluginEntry[];
  settingsSources: SourcedSettings[];
}

function isDirectory(path: string) {
  try { return statSync(path).isDirectory(); } catch { return false; }
}
function isFile(path: string) {
  try { return statSync(path).isFile(); } catch { return false; }
}
function entries(path: string) {
  try { return readdirSync(path, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name)); }
  catch { return []; }
}
function readJSON(path: string): Record<string, unknown> | undefined {
  try {
    const value = JSON.parse(readFileSync(path, "utf8")) as unknown;
    return typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
  } catch { return undefined; }
}
function safePluginPath(root: string, candidate: string) {
  const resolvedRoot = resolve(root);
  const path = resolve(resolvedRoot, candidate);
  const prefix = resolvedRoot.endsWith(sep) ? resolvedRoot : `${resolvedRoot}${sep}`;
  return path === resolvedRoot || path.startsWith(prefix) ? path : undefined;
}
function listValue(value: unknown): string[] | undefined {
  if (typeof value === "string") return value.split(",").map((item) => item.trim()).filter(Boolean);
  if (Array.isArray(value)) return value.filter((item): item is string => typeof item === "string");
  return undefined;
}
export function parseAgentFrontmatter(raw: string, plugin = false): AgentFrontmatterView {
  const parsed = parseFrontmatter(raw);
  const fields = frontmatterToJS(parsed) ?? {};
  const name = typeof fields.name === "string" ? fields.name : undefined;
  const description = typeof fields.description === "string" ? fields.description : undefined;
  const tools = listValue(fields.tools);
  const memory = fields.memory === "user" || fields.memory === "project" || fields.memory === "local" ? fields.memory : undefined;
  const effectiveTools = tools
    ? [...new Set([...tools, ...(memory ? ["Read", "Write", "Edit"] : [])])]
    : undefined;
  return {
    hasFrontmatter: parsed.hasFrontmatter,
    name,
    description,
    model: typeof fields.model === "string" ? fields.model : undefined,
    tools,
    color: typeof fields.color === "string" ? fields.color : undefined,
    memory,
    fields,
    missingRequired: [!name ? "name" : undefined, !description ? "description" : undefined]
      .filter((field): field is "name" | "description" => field !== undefined),
    pluginIgnoredFields: plugin
      ? ["hooks", "mcpServers", "permissionMode"].filter((field) => fields[field] !== undefined)
      : [],
    effectiveTools,
  };
}
function surfaceFor(path: string, scope: ScopeName, identity: string): Surface<"EditableConfig"> {
  let realPath = path;
  let isSymlink = false;
  try { realPath = realpathSync(path); } catch { /* keep discovered path */ }
  try { isSymlink = lstatSync(path).isSymbolicLink(); } catch { /* false */ }
  return { tier: "EditableConfig", kind: "agent", path, realPath, isSymlink, scope, identity };
}
function buildItem(path: string, scope: ScopeName, source: AgentSource, pluginRoot?: string): AgentListItem {
  const raw = (() => { try { return readFileSync(path, "utf8"); } catch { return ""; } })();
  const frontmatter = parseAgentFrontmatter(raw, source.kind === "plugin");
  const rawName = frontmatter.name ?? basename(path, extname(path));
  const invocationName = source.kind === "plugin"
    ? [source.pluginName, ...(pluginRoot ? relative(pluginRoot, dirname(path)).split(sep).filter(Boolean) : []), rawName].join(":")
    : rawName;
  return {
    surface: surfaceFor(path, scope, invocationName),
    invocationName,
    source,
    frontmatter,
    isPluginAgent: source.kind === "plugin",
    disabled: false,
    denySources: [],
    duplicatePaths: [],
  };
}
function discoverDirectory(dir: string, scope: ScopeName, source: AgentSource, pluginRoot?: string) {
  if (!isDirectory(dir)) return [];
  const items: AgentListItem[] = [];
  const walk = (current: string) => {
    for (const entry of entries(current)) {
      const path = join(current, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (entry.isFile() && extname(entry.name) === ".md") items.push(buildItem(path, scope, source, pluginRoot));
    }
  };
  walk(dir);
  return items;
}
function discoverPluginAgents(entry: InstalledPluginEntry) {
  const [pluginName = entry.pluginId, marketplace = ""] = entry.pluginId.split("@");
  const source: AgentSource = { kind: "plugin", pluginId: entry.pluginId, pluginName, marketplace };
  const defaultRoot = join(entry.installPath, "agents");
  const manifest = readJSON(join(entry.installPath, ".claude-plugin", "plugin.json"));
  const declaration = manifest?.agents;
  if (declaration === undefined) return discoverDirectory(defaultRoot, "plugin", source, defaultRoot);
  const declared = Array.isArray(declaration) ? declaration : [declaration];
  const items: AgentListItem[] = [];
  for (const value of declared) {
    const rawPath = typeof value === "string" ? value : undefined;
    if (!rawPath) continue;
    const path = safePluginPath(entry.installPath, rawPath);
    if (!path) continue;
    if (isFile(path) && extname(path) === ".md") items.push(buildItem(path, "plugin", source, dirname(path)));
    else items.push(...discoverDirectory(path, "plugin", source, path));
  }
  return items;
}
function denySources(settings: SourcedSettings[], invocationName: string): ProvenanceSource[] {
  const rule = `Agent(${invocationName})`;
  return settings.filter((source) => {
    const permissions = source.value.permissions;
    if (typeof permissions !== "object" || permissions === null || Array.isArray(permissions)) return false;
    const deny = (permissions as Record<string, unknown>).deny;
    return Array.isArray(deny) && deny.includes(rule);
  }).map((source) => source.source);
}
function sourceKey(item: AgentListItem) {
  if (item.source.kind === "personal") return "personal";
  if (item.source.kind === "project") return `project:${item.source.label}`;
  return `plugin:${item.source.pluginId}`;
}

export function listAgents(input: ListAgentsInput): AgentListItem[] {
  const items: AgentListItem[] = [
    ...discoverDirectory(join(input.userDir, "agents"), "user", { kind: "personal" }),
    ...(input.projectDir ? discoverDirectory(join(input.projectDir, ".claude", "agents"), "project", {
      kind: "project", label: input.projectLabel ?? basename(input.projectDir),
    }) : []),
    ...(input.installedPlugins ?? []).flatMap(discoverPluginAgents),
  ];
  for (const item of items) {
    item.denySources = item.isPluginAgent ? [] : denySources(input.settingsSources, item.invocationName);
    item.disabled = item.denySources.length > 0;
  }
  const collisions = new Map<string, AgentListItem[]>();
  for (const item of items) {
    if (item.isPluginAgent || !item.frontmatter.name) continue;
    const key = `${sourceKey(item)}\0${item.invocationName}`;
    const matches = collisions.get(key);
    if (matches) matches.push(item); else collisions.set(key, [item]);
  }
  for (const matches of collisions.values()) {
    if (matches.length < 2) continue;
    const paths = matches.map((item) => item.surface.path);
    for (const item of matches) item.duplicatePaths = paths.filter((path) => path !== item.surface.path);
  }
  return items.sort((a, b) => a.invocationName.localeCompare(b.invocationName) || a.surface.path.localeCompare(b.surface.path));
}
