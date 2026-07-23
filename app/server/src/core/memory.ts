import { createHash } from "node:crypto";
import {
  existsSync,
  readFileSync,
  readdirSync,
  statSync,
} from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { computeEffectiveKey, type SourcedSettings } from "./effective-config";
import { applyDiff, computeFileDiff } from "./dry-run";
import { frontmatterToJS, parseFrontmatter } from "./frontmatter";
import {
  planSettingsPathOperation,
  settingsPathFor,
  type EditableSettingsScope,
} from "./settings-operations";
import { resolveMemoryImports } from "./memory-imports";

export type MemoryKind =
  | "claude"
  | "claude-config"
  | "local"
  | "rule"
  | "nested"
  | "auto-index"
  | "auto-topic";

export interface MemoryListItem {
  id: string;
  name: string;
  path: string;
  kind: MemoryKind;
  sourceLabel: string;
  editable: boolean;
  runtimeOwned: boolean;
  enabled: boolean;
  excludedBy?: string;
  conditionalPaths: string[];
  lines: number;
  bytes: number;
  startupLoaded: boolean;
  loadNote: string;
  meter?: { lines: number; maxLines: number; bytes: number; maxBytes: number; truncated: boolean };
}

export interface MemoryInventory {
  files: MemoryListItem[];
  autoMemoryEnabled: boolean;
  autoMemorySource?: string;
  issues: string[];
}

export type MemoryMutationOperation =
  | {
      action: "create";
      scope: EditableSettingsScope;
      kind: "claude" | "claude-config" | "local" | "rule";
      relativePath?: string;
      content: string;
    }
  | {
      action: "update";
      id: string;
      content: string;
    }
  | {
      action: "delete";
      id: string;
    }
  | {
      action: "set-enabled";
      id: string;
      scope: EditableSettingsScope;
      enabled: boolean;
    }
  | {
      action: "set-auto-memory";
      scope: EditableSettingsScope;
      enabled?: boolean;
    };

export interface MemoryMutationPlan {
  operation: MemoryMutationOperation;
  filePath: string;
  diff: ReturnType<typeof computeFileDiff>;
  fingerprint: string;
}

export function listMemory(input: {
  userDir: string;
  projectDir?: string;
  view?: string;
  settingsSources: SourcedSettings[];
}): MemoryInventory {
  const candidates: Array<{
    path: string;
    kind: MemoryKind;
    sourceLabel: string;
    editable: boolean;
    runtimeOwned: boolean;
  }> = [];
  if (input.view === "project" && input.projectDir) {
    addIfFile(candidates, join(input.projectDir, "CLAUDE.md"), "claude", "Project root", true);
    addIfFile(candidates, join(input.projectDir, ".claude", "CLAUDE.md"), "claude-config", "Project config", true);
    addIfFile(candidates, join(input.projectDir, "CLAUDE.local.md"), "local", "Local", true);
    collectMarkdown(join(input.projectDir, ".claude", "rules"), (path) => {
      candidates.push({ path, kind: "rule", sourceLabel: "Project rules", editable: true, runtimeOwned: false });
    });
    collectNestedClaude(input.projectDir, candidates);
    const memoryDir = autoMemoryDir(input.userDir, input.projectDir);
    collectMarkdown(memoryDir, (path) => {
      candidates.push({
        path,
        kind: basename(path) === "MEMORY.md" ? "auto-index" : "auto-topic",
        sourceLabel: "Auto memory",
        editable: false,
        runtimeOwned: true,
      });
    });
  } else {
    addIfFile(candidates, join(input.userDir, "CLAUDE.md"), "claude", "Global", true);
    collectMarkdown(join(input.userDir, "rules"), (path) => {
      candidates.push({ path, kind: "rule", sourceLabel: "Global rules", editable: true, runtimeOwned: false });
    });
  }

  const excludesValue = computeEffectiveKey(input.settingsSources, "claudeMdExcludes");
  const excludes = Array.isArray(excludesValue.value)
    ? excludesValue.value.filter((value): value is string => typeof value === "string")
    : [];
  const files = candidates.map((candidate) => {
    const content = readFileSync(candidate.path, "utf8");
    const conditionalPaths = candidate.kind === "rule"
      ? frontmatterPaths(content)
      : [];
    const excludedBy = candidate.runtimeOwned
      ? undefined
      : excludes.find((pattern) => matchesSimpleGlob(candidate.path, pattern));
    const lines = content.split(/\r?\n/).length;
    const bytes = Buffer.byteLength(content);
    const startupLoaded = candidate.kind === "auto-index"
      || (!excludedBy && candidate.kind !== "auto-topic" && candidate.kind !== "nested" && conditionalPaths.length === 0);
    return {
      id: idFor(candidate.path),
      name: basename(candidate.path),
      path: candidate.path,
      kind: candidate.kind,
      sourceLabel: candidate.sourceLabel,
      editable: candidate.editable,
      runtimeOwned: candidate.runtimeOwned,
      enabled: excludedBy === undefined,
      excludedBy,
      conditionalPaths,
      lines,
      bytes,
      startupLoaded,
      loadNote: loadNote(candidate.kind, conditionalPaths, excludedBy),
      meter: candidate.kind === "auto-index"
        ? {
            lines,
            maxLines: 200,
            bytes,
            maxBytes: 25 * 1024,
            truncated: lines > 200 || bytes > 25 * 1024,
          }
        : undefined,
    } satisfies MemoryListItem;
  });
  const autoMemory = computeEffectiveKey(input.settingsSources, "autoMemoryEnabled");
  return {
    files: files.sort((a, b) => memoryOrder(a.kind) - memoryOrder(b.kind) || a.path.localeCompare(b.path)),
    autoMemoryEnabled: autoMemory.value !== false,
    autoMemorySource: autoMemory.winningSource,
    issues: files.some((file) => file.meter?.truncated)
      ? ["Auto-memory MEMORY.md exceeds its startup load limit; content after the cut is not loaded."]
      : [],
  };
}

export function readMemoryContent(
  input: Parameters<typeof listMemory>[0],
  id: string,
  homeDir: string,
) {
  const item = listMemory(input).files.find((candidate) => candidate.id === id);
  if (!item || !existsSync(item.path)) throw new Error("That memory file no longer exists.");
  const content = readFileSync(item.path, "utf8");
  return {
    item,
    content,
    resolution: item.runtimeOwned
      ? undefined
      : resolveMemoryImports({ path: item.path, homeDir }),
  };
}

export function parseMemoryMutationOperation(value: unknown): MemoryMutationOperation {
  const raw = record(value);
  const action = string(raw?.action);
  if (!action) throw new Error("Memory action is required.");
  if (action === "create") {
    const scope = editableScope(raw?.scope);
    const kind = memoryCreateKind(raw?.kind);
    if (!scope || !kind || typeof raw?.content !== "string") throw new Error("Memory scope, kind, and content are required.");
    return { action, scope, kind, relativePath: optionalString(raw.relativePath), content: raw.content };
  }
  if (action === "update") {
    if (!string(raw?.id) || typeof raw?.content !== "string") throw new Error("Memory id and content are required.");
    return { action, id: string(raw.id)!, content: raw.content };
  }
  if (action === "delete") {
    const id = string(raw?.id);
    if (!id) throw new Error("Memory id is required.");
    return { action, id };
  }
  if (action === "set-enabled") {
    const scope = editableScope(raw?.scope);
    if (!scope || !string(raw?.id) || typeof raw?.enabled !== "boolean") throw new Error("Memory id, scope, and enablement are required.");
    return { action, id: string(raw.id)!, scope, enabled: raw.enabled };
  }
  if (action === "set-auto-memory") {
    const scope = editableScope(raw?.scope);
    if (!scope || (raw?.enabled !== undefined && typeof raw.enabled !== "boolean")) throw new Error("Auto-memory scope and state are invalid.");
    return { action, scope, enabled: raw?.enabled as boolean | undefined };
  }
  throw new Error("Unsupported memory action.");
}

export function planMemoryMutation(
  userDir: string,
  projectDir: string | undefined,
  view: string | undefined,
  settingsSources: SourcedSettings[],
  operation: MemoryMutationOperation,
): MemoryMutationPlan {
  if (operation.action === "set-auto-memory") {
    const plan = planSettingsPathOperation(userDir, projectDir, {
      scope: operation.scope,
      path: ["autoMemoryEnabled"],
      value: operation.enabled,
      remove: operation.enabled === undefined,
      summary: operation.enabled === undefined
        ? "Use the inherited auto-memory setting"
        : `${operation.enabled ? "Enable" : "Disable"} auto memory`,
    });
    return { operation, filePath: plan.filePath, diff: plan.diff, fingerprint: fingerprint(operation, plan.diff) };
  }
  if (operation.action === "set-enabled") {
    const item = requiredEditableMemory({ userDir, projectDir, view, settingsSources }, operation.id);
    const settingsPath = settingsPathFor(userDir, projectDir, operation.scope);
    const settings = readObject(settingsPath);
    const existing = stringArray(settings?.claudeMdExcludes);
    const next = operation.enabled
      ? existing.filter((entry) => entry !== item.path)
      : existing.includes(item.path)
        ? existing
        : [...existing, item.path];
    const plan = planSettingsPathOperation(userDir, projectDir, {
      scope: operation.scope,
      path: ["claudeMdExcludes"],
      value: next,
      summary: `${operation.enabled ? "Include" : "Exclude"} ${item.name} at ${scopeLabel(operation.scope)} scope`,
    });
    return { operation, filePath: plan.filePath, diff: plan.diff, fingerprint: fingerprint(operation, plan.diff) };
  }
  let filePath: string;
  let after: string | undefined;
  if (operation.action === "create") {
    filePath = createMemoryPath(userDir, projectDir, operation);
    if (existsSync(filePath)) throw new Error("A memory file already exists at that path.");
    after = operation.content;
  } else {
    const item = requiredEditableMemory({ userDir, projectDir, view, settingsSources }, operation.id);
    filePath = item.path;
    after = operation.action === "delete" ? undefined : operation.content;
  }
  const diff = computeFileDiff({
    path: filePath,
    after,
    summary: `${capitalize(operation.action)} ${basename(filePath)}`,
  });
  return { operation, filePath, diff, fingerprint: fingerprint(operation, diff) };
}

export function applyMemoryMutation(
  userDir: string,
  projectDir: string | undefined,
  view: string | undefined,
  settingsSources: SourcedSettings[],
  operation: MemoryMutationOperation,
  expectedFingerprint: string,
) {
  const plan = planMemoryMutation(userDir, projectDir, view, settingsSources, operation);
  if (plan.fingerprint !== expectedFingerprint) {
    return { status: "conflict" as const, conflictingFiles: plan.diff.files };
  }
  return applyDiff(plan.diff);
}

function requiredEditableMemory(input: Parameters<typeof listMemory>[0], id: string) {
  const item = listMemory(input).files.find((candidate) => candidate.id === id);
  if (!item) throw new Error("That memory file no longer exists.");
  if (!item.editable || item.runtimeOwned) throw new Error("Claude-owned auto memory is display-only.");
  return item;
}

function createMemoryPath(
  userDir: string,
  projectDir: string | undefined,
  operation: Extract<MemoryMutationOperation, { action: "create" }>,
) {
  if (operation.scope === "user") {
    if (operation.kind === "claude") return join(userDir, "CLAUDE.md");
    if (operation.kind !== "rule") throw new Error("Global memory supports CLAUDE.md and rules.");
    return safeRulePath(join(userDir, "rules"), operation.relativePath);
  }
  if (!projectDir) throw new Error("Project memory requires a selected project.");
  if (operation.kind === "claude") return join(projectDir, "CLAUDE.md");
  if (operation.kind === "claude-config") return join(projectDir, ".claude", "CLAUDE.md");
  if (operation.kind === "local") return join(projectDir, "CLAUDE.local.md");
  return safeRulePath(join(projectDir, ".claude", "rules"), operation.relativePath);
}

function safeRulePath(root: string, raw: string | undefined) {
  const value = raw?.trim();
  if (!value || !/^[A-Za-z0-9][A-Za-z0-9_/-]*\.md$/.test(value) || value.includes("..")) {
    throw new Error("Rule path must be a safe relative .md path.");
  }
  const path = resolve(root, value);
  if (!path.startsWith(`${resolve(root)}/`)) throw new Error("Rule path leaves the rules directory.");
  return path;
}

function collectNestedClaude(projectDir: string, items: Array<{
  path: string; kind: MemoryKind; sourceLabel: string; editable: boolean; runtimeOwned: boolean;
}>) {
  const skip = new Set([".git", ".claude", ".ccstack", ".fixture-claude", "node_modules"]);
  function walk(dir: string, depth: number) {
    if (depth > 6) return;
    for (const entry of safeReadDir(dir)) {
      if (skip.has(entry.name)) continue;
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path, depth + 1);
      else if ((entry.name === "CLAUDE.md" || entry.name === "CLAUDE.local.md") && dirname(path) !== projectDir) {
        items.push({ path, kind: "nested", sourceLabel: "Nested · on demand", editable: true, runtimeOwned: false });
      }
    }
  }
  walk(projectDir, 0);
}

function collectMarkdown(root: string, onFile: (path: string) => void) {
  function walk(dir: string) {
    for (const entry of safeReadDir(dir)) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (entry.isFile() && entry.name.endsWith(".md")) onFile(path);
    }
  }
  if (existsSync(root)) walk(root);
}

function addIfFile(
  items: Array<{ path: string; kind: MemoryKind; sourceLabel: string; editable: boolean; runtimeOwned: boolean }>,
  path: string,
  kind: MemoryKind,
  sourceLabel: string,
  editable: boolean,
) {
  if (isFile(path)) items.push({ path, kind, sourceLabel, editable, runtimeOwned: false });
}

function isFile(path: string) {
  try { return statSync(path).isFile(); } catch { return false; }
}
function safeReadDir(path: string) {
  try { return readdirSync(path, { withFileTypes: true }); } catch { return []; }
}
function frontmatterPaths(content: string) {
  const value = frontmatterToJS(parseFrontmatter(content))?.paths;
  return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : [];
}
function matchesSimpleGlob(path: string, pattern: string) {
  if (path === pattern) return true;
  const escaped = pattern.replace(/[.+^${}()|[\]\\]/g, "\\$&")
    .replaceAll("**", "\0").replaceAll("*", "[^/]*").replaceAll("\0", ".*").replaceAll("?", ".");
  try { return new RegExp(`^${escaped}$`).test(path); } catch { return false; }
}
function autoMemoryDir(userDir: string, projectDir: string) {
  return join(userDir, "projects", projectDir.replaceAll("/", "-"), "memory");
}
function idFor(path: string) {
  return createHash("sha256").update(path).digest("hex");
}
function memoryOrder(kind: MemoryKind) {
  return ["claude", "claude-config", "local", "rule", "nested", "auto-index", "auto-topic"].indexOf(kind);
}
function loadNote(kind: MemoryKind, conditional: string[], excluded?: string) {
  if (excluded) return `Excluded by ${excluded}`;
  if (kind === "auto-topic") return "Loaded on demand by Claude";
  if (kind === "nested") return "Loaded when Claude reads this subdirectory";
  if (conditional.length) return `Loaded when files match ${conditional.join(", ")}`;
  if (kind === "auto-index") return "First 200 lines or 25 KB load at session start";
  return "Loaded at session start";
}
function readObject(path: string) {
  if (!existsSync(path)) return undefined;
  try { return record(JSON.parse(readFileSync(path, "utf8"))); } catch { return undefined; }
}
function fingerprint(operation: MemoryMutationOperation, diff: ReturnType<typeof computeFileDiff>) {
  return createHash("sha256").update(JSON.stringify({ operation, diff })).digest("hex");
}
function record(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}
function string(value: unknown) { return typeof value === "string" && value.trim() ? value.trim() : undefined; }
function optionalString(value: unknown) { return typeof value === "string" ? value : undefined; }
function stringArray(value: unknown) { return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : []; }
function editableScope(value: unknown): EditableSettingsScope | undefined { return value === "user" || value === "project" || value === "local" ? value : undefined; }
function memoryCreateKind(value: unknown): Extract<MemoryKind, "claude" | "claude-config" | "local" | "rule"> | undefined {
  return value === "claude" || value === "claude-config" || value === "local" || value === "rule" ? value : undefined;
}
function scopeLabel(scope: EditableSettingsScope) { return scope === "user" ? "Global" : scope === "project" ? "Project" : "Local"; }
function capitalize(value: string) { return value.charAt(0).toUpperCase() + value.slice(1); }
