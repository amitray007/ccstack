import { lstatSync, readFileSync, readdirSync, realpathSync, statSync } from "node:fs";
import { basename, extname, join, relative, resolve, sep } from "node:path";
import { parse } from "acorn";
import type { InstalledPluginEntry } from "./skills";
import type { ScopeName, Surface } from "./surface";

export const MAX_WORKFLOW_BYTES = 512 * 1024;
const NEAR_MISS_EXTENSIONS = new Set([".mjs", ".cjs", ".ts"]);
const META_KEYS = new Set(["name", "description", "title", "whenToUse", "phases"]);
const RESERVED_KEYS = new Set(["__proto__", "constructor", "prototype"]);

type SyntaxNode = { type: string; [key: string]: unknown };

export type WorkflowSource =
  | { kind: "personal" }
  | { kind: "project"; label: string }
  | { kind: "plugin"; pluginId: string; pluginName: string; marketplace: string };

export interface WorkflowPhase {
  title: string;
  detail?: string;
  model?: string;
}

export interface WorkflowMetaView {
  name?: string;
  description?: string;
  title?: string;
  whenToUse?: string;
  phases: WorkflowPhase[];
  fields: Record<string, unknown>;
  unknownKeys: string[];
}

export type WorkflowLoadStatus = "loaded" | "invalid" | "oversize" | "near-miss" | "nested";
export type WorkflowSeverity = "ok" | "warning" | "error";

export interface WorkflowListItem {
  surface: Surface<"EditableConfig">;
  invocationName: string;
  source: WorkflowSource;
  meta: WorkflowMetaView;
  status: WorkflowLoadStatus;
  severity: WorkflowSeverity;
  diagnostic?: string;
  sizeBytes: number;
  fileName: string;
  nameDiffersFromFile: boolean;
  duplicatePaths: string[];
  isPluginWorkflow: boolean;
  effectTiming: "next-session";
}

export interface ListWorkflowsInput {
  userDir: string;
  projectDir?: string;
  projectLabel?: string;
  installedPlugins?: InstalledPluginEntry[];
}

function isNode(value: unknown): value is SyntaxNode {
  return typeof value === "object" && value !== null && typeof (value as { type?: unknown }).type === "string";
}

function literalValue(node: SyntaxNode): unknown {
  if (node.type === "Literal") {
    const value = node.value;
    if (value === null || typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
      return value;
    }
    throw new Error(`non-literal node type in meta: ${node.type}`);
  }
  if (node.type === "TemplateLiteral") {
    const expressions = Array.isArray(node.expressions) ? node.expressions : [];
    if (expressions.length > 0) throw new Error("template interpolation not allowed in meta");
    const quasis = Array.isArray(node.quasis) ? node.quasis : [];
    return quasis.map((quasi) => {
      if (!isNode(quasi)) return "";
      const value = quasi.value;
      if (typeof value !== "object" || value === null) return "";
      const cooked = (value as { cooked?: unknown }).cooked;
      return typeof cooked === "string" ? cooked : "";
    }).join("");
  }
  if (node.type === "UnaryExpression") {
    if (node.operator !== "-" || !isNode(node.argument) || node.argument.type !== "Literal"
      || typeof node.argument.value !== "number") {
      throw new Error("only negative-number unary allowed in meta");
    }
    return -node.argument.value;
  }
  if (node.type === "ArrayExpression") {
    const elements = Array.isArray(node.elements) ? node.elements : [];
    return elements.map((element) => {
      if (element === null) throw new Error("sparse arrays not allowed");
      if (!isNode(element)) throw new Error("sparse arrays not allowed");
      if (element.type === "SpreadElement") throw new Error("spread not allowed in meta");
      return literalValue(element);
    });
  }
  if (node.type === "ObjectExpression") {
    const result: Record<string, unknown> = {};
    const properties = Array.isArray(node.properties) ? node.properties : [];
    for (const property of properties) {
      if (!isNode(property)) continue;
      if (property.type === "SpreadElement") throw new Error("spread not allowed in meta");
      if (property.type !== "Property") throw new Error(`non-literal node type in meta: ${property.type}`);
      if (property.computed === true) throw new Error("computed keys not allowed in meta");
      if (property.method === true || property.kind === "get" || property.kind === "set") {
        throw new Error("methods/accessors not allowed in meta");
      }
      if (!isNode(property.key) || !isNode(property.value)) {
        throw new Error("non-literal node type in meta: unknown");
      }
      const key = property.key.type === "Identifier"
        ? property.key.name
        : property.key.type === "Literal" ? property.key.value : undefined;
      if (typeof key !== "string") throw new Error("computed keys not allowed in meta");
      if (RESERVED_KEYS.has(key)) throw new Error(`reserved key name not allowed in meta: ${key}`);
      result[key] = literalValue(property.value);
    }
    return result;
  }
  throw new Error(`non-literal node type in meta: ${node.type}`);
}

export function parseWorkflowMeta(raw: string): WorkflowMetaView {
  let program: { body: SyntaxNode[] };
  try {
    program = parse(raw, {
      ecmaVersion: "latest",
      sourceType: "module",
      // Workflow bodies are wrapped by Claude's VM runtime, so a top-level return is valid
      // even though ordinary ESM would reject it before we could inspect the leading meta.
      allowReturnOutsideFunction: true,
    }) as unknown as { body: SyntaxNode[] };
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : "unknown syntax error";
    throw new Error(`JavaScript syntax error: ${message}`, { cause });
  }
  const first = program.body[0];
  const declaration = first?.type === "ExportNamedDeclaration" && isNode(first.declaration)
    ? first.declaration
    : undefined;
  const declarations = declaration?.type === "VariableDeclaration" && declaration.kind === "const"
    && Array.isArray(declaration.declarations) ? declaration.declarations : [];
  const declarator = declarations.length === 1 && isNode(declarations[0]) ? declarations[0] : undefined;
  const isMeta = declarator?.type === "VariableDeclarator" && isNode(declarator.id)
    && declarator.id.type === "Identifier" && declarator.id.name === "meta" && isNode(declarator.init)
    && declarator.init.type === "ObjectExpression";
  if (!isMeta) throw new Error("`export const meta = …` must be the FIRST statement in the script");

  const fields = literalValue(declarator.init as SyntaxNode) as Record<string, unknown>;
  if (typeof fields.name !== "string" || fields.name.trim().length === 0) {
    throw new Error("meta.name must be a non-empty string");
  }
  if (typeof fields.description !== "string" || fields.description.trim().length === 0) {
    throw new Error("meta.description must be a non-empty string");
  }
  const phases = Array.isArray(fields.phases) ? fields.phases.flatMap((phase): WorkflowPhase[] => {
    if (typeof phase !== "object" || phase === null || Array.isArray(phase)) return [];
    const value = phase as Record<string, unknown>;
    if (typeof value.title !== "string") return [];
    return [{
      title: value.title,
      ...(typeof value.detail === "string" ? { detail: value.detail } : {}),
      ...(typeof value.model === "string" ? { model: value.model } : {}),
    }];
  }) : [];
  return {
    name: fields.name,
    description: fields.description,
    title: typeof fields.title === "string" && fields.title.length > 0 ? fields.title : undefined,
    whenToUse: typeof fields.whenToUse === "string" ? fields.whenToUse : undefined,
    phases,
    fields,
    unknownKeys: Object.keys(fields).filter((key) => !META_KEYS.has(key)),
  };
}

function stat(path: string) {
  try { return statSync(path); } catch { return undefined; }
}
function entries(path: string) {
  try { return readdirSync(path, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name)); }
  catch { return []; }
}
function readJSON(path: string): Record<string, unknown> | undefined {
  try {
    const value = JSON.parse(readFileSync(path, "utf8")) as unknown;
    return typeof value === "object" && value !== null && !Array.isArray(value)
      ? value as Record<string, unknown> : undefined;
  } catch { return undefined; }
}
function safePluginPath(root: string, candidate: string): string | undefined {
  const resolvedRoot = resolve(root);
  const path = resolve(resolvedRoot, candidate);
  const prefix = resolvedRoot.endsWith(sep) ? resolvedRoot : `${resolvedRoot}${sep}`;
  return path === resolvedRoot || path.startsWith(prefix) ? path : undefined;
}
function emptyMeta(): WorkflowMetaView {
  return { phases: [], fields: {}, unknownKeys: [] };
}
function surface(path: string, scope: ScopeName, identity: string): Surface<"EditableConfig"> {
  let realPath = path;
  let isSymlink = false;
  try { realPath = realpathSync(path); } catch { /* retain discovered path */ }
  try { isSymlink = lstatSync(path).isSymbolicLink(); } catch { /* false */ }
  return { tier: "EditableConfig", kind: "workflow", path, realPath, isSymlink, scope, identity };
}

function buildItem(path: string, scope: ScopeName, source: WorkflowSource): WorkflowListItem | undefined {
  const info = stat(path);
  if (!info?.isFile()) return undefined;
  const extension = extname(path);
  if (extension !== ".js" && !NEAR_MISS_EXTENSIONS.has(extension)) return undefined;
  const fileName = basename(path);
  const localFallback = basename(path, extension);
  const prefix = source.kind === "plugin" ? `${source.pluginName}:` : "";
  const fallbackName = `${prefix}${localFallback}`;
  const base = {
    source,
    sizeBytes: info.size,
    fileName,
    duplicatePaths: [],
    isPluginWorkflow: source.kind === "plugin",
    effectTiming: "next-session" as const,
  };
  if (extension !== ".js") {
    return {
      ...base,
      surface: surface(path, scope, fallbackName),
      invocationName: fallbackName,
      meta: emptyMeta(),
      status: "near-miss",
      severity: "warning",
      diagnostic: "Not loaded — Claude Code only reads .js files here. Rename this file to .js to load it.",
      nameDiffersFromFile: false,
    };
  }
  if (info.size > MAX_WORKFLOW_BYTES) {
    return {
      ...base,
      surface: surface(path, scope, fallbackName),
      invocationName: fallbackName,
      meta: emptyMeta(),
      status: "oversize",
      severity: "error",
      diagnostic: `Not loaded — this file exceeds the 512 KiB workflow limit (${info.size} bytes).`,
      nameDiffersFromFile: false,
    };
  }
  let meta: WorkflowMetaView;
  try {
    meta = parseWorkflowMeta(readFileSync(path, "utf8"));
  } catch (cause) {
    return {
      ...base,
      surface: surface(path, scope, fallbackName),
      invocationName: fallbackName,
      meta: emptyMeta(),
      status: "invalid",
      severity: "error",
      diagnostic: cause instanceof Error ? cause.message : "Invalid workflow metadata.",
      nameDiffersFromFile: false,
    };
  }
  const invocationName = `${prefix}${meta.name}`;
  return {
    ...base,
    surface: surface(path, scope, invocationName),
    invocationName,
    meta,
    status: "loaded",
    severity: "ok",
    nameDiffersFromFile: meta.name !== localFallback,
  };
}

function discoverDirectory(dir: string, scope: ScopeName, source: WorkflowSource): WorkflowListItem[] {
  if (!stat(dir)?.isDirectory()) return [];
  const direct = entries(dir).flatMap((entry) => {
    const item = buildItem(join(dir, entry.name), scope, source);
    return item ? [item] : [];
  });
  return [...direct, ...discoverNestedDiagnostics(dir, scope, source)];
}

function discoverNestedDiagnostics(root: string, scope: ScopeName, source: WorkflowSource): WorkflowListItem[] {
  const found: WorkflowListItem[] = [];
  const visit = (dir: string) => {
    for (const entry of entries(dir)) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) {
        visit(path);
        continue;
      }
      const item = buildItem(path, scope, source);
      if (!item) continue;
      const nestedPath = relative(root, path);
      const secondary = item.status === "loaded" ? "" : ` It also has this issue: ${item.diagnostic}`;
      found.push({
        ...item,
        status: "nested",
        severity: item.severity === "error" ? "error" : "warning",
        diagnostic: `Not loaded — Claude Code does not recurse into workflow folders. Move ${nestedPath} directly into the configured workflow directory.${secondary}`,
      });
    }
  };
  for (const entry of entries(root)) {
    if (entry.isDirectory()) visit(join(root, entry.name));
  }
  return found;
}

function discoverPluginWorkflows(plugin: InstalledPluginEntry): WorkflowListItem[] {
  const [pluginName = plugin.pluginId, marketplace = ""] = plugin.pluginId.split("@");
  const source: WorkflowSource = { kind: "plugin", pluginId: plugin.pluginId, pluginName, marketplace };
  const candidates = new Set<string>();
  const manifest = readJSON(join(plugin.installPath, ".claude-plugin", "plugin.json"));
  const configured = manifest?.workflows;
  if (typeof configured === "string" || Array.isArray(configured)) {
    for (const value of typeof configured === "string" ? [configured] : configured) {
      if (typeof value !== "string") continue;
      const path = safePluginPath(plugin.installPath, value);
      if (path) candidates.add(path);
    }
  } else {
    candidates.add(join(plugin.installPath, "workflows"));
    // Keep accepting the older internal-field spellings for installations created by earlier
    // Claude Code builds. Current plugin manifests use `workflows` and suppress the default path.
    const legacy = [manifest?.workflowsPath, ...(Array.isArray(manifest?.workflowsPaths) ? manifest.workflowsPaths : [])];
    for (const value of legacy) {
      if (typeof value !== "string") continue;
      const path = safePluginPath(plugin.installPath, value);
      if (path) candidates.add(path);
    }
  }
  const items = new Map<string, WorkflowListItem>();
  for (const candidate of candidates) {
    const info = stat(candidate);
    if (info?.isDirectory()) {
      for (const item of discoverDirectory(candidate, "plugin", source)) items.set(item.surface.realPath, item);
    } else {
      const item = buildItem(candidate, "plugin", source);
      if (item) items.set(item.surface.realPath, item);
    }
  }
  return [...items.values()];
}

function sourceKey(item: WorkflowListItem): string {
  if (item.source.kind === "personal") return "personal";
  if (item.source.kind === "project") return `project:${item.source.label}`;
  return `plugin:${item.source.pluginId}`;
}

export function listWorkflows(input: ListWorkflowsInput): WorkflowListItem[] {
  const items = [
    ...discoverDirectory(join(input.userDir, "workflows"), "user", { kind: "personal" } as const),
    ...(input.projectDir ? discoverDirectory(join(input.projectDir, ".claude", "workflows"), "project", {
      kind: "project", label: input.projectLabel ?? basename(input.projectDir),
    }) : []),
    ...(input.installedPlugins ?? []).flatMap(discoverPluginWorkflows),
  ];
  const collisions = new Map<string, WorkflowListItem[]>();
  for (const item of items) {
    if (item.status !== "loaded") continue;
    const key = `${sourceKey(item)}\0${item.invocationName}`;
    const matches = collisions.get(key);
    if (matches) matches.push(item); else collisions.set(key, [item]);
  }
  for (const matches of collisions.values()) {
    if (matches.length < 2) continue;
    const paths = matches.map((item) => item.surface.path);
    for (const item of matches) {
      item.duplicatePaths = paths.filter((path) => path !== item.surface.path);
      item.severity = "warning";
    }
  }
  return items.sort((a, b) => a.invocationName.localeCompare(b.invocationName) || a.surface.path.localeCompare(b.surface.path));
}
