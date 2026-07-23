import { existsSync, readFileSync, readdirSync, realpathSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { computeEffectiveKey, type SourcedSettings } from "./effective-config";
import { frontmatterToJS, parseFrontmatter } from "./frontmatter";
import {
  resolveMemoryImports,
  type MemoryImportDiagnostic,
  type MemoryImportRecord,
} from "./memory-imports";

const MANAGED_MEMORY_PATH = "/Library/Application Support/ClaudeCode/CLAUDE.md";

export type EffectiveMemoryKind =
  | "managed-file"
  | "managed-inline"
  | "user-rule"
  | "user"
  | "ancestor"
  | "project-config"
  | "project-rule"
  | "auto-memory";

export interface EffectiveMemoryBlock {
  id: string;
  kind: EffectiveMemoryKind;
  label: string;
  path?: string;
  content: string;
  bytes: number;
  estimatedTokens: number;
  conditionalPaths: string[];
  imports: MemoryImportRecord[];
  diagnostics: MemoryImportDiagnostic[];
  truncated: boolean;
}

export interface ExternalImportApproval {
  state: "not-applicable" | "not-required" | "approved" | "pending" | "declined" | "unknown";
  approved?: boolean;
  warningShown?: boolean;
  source: "~/.claude.json (read-only)";
}

export interface EffectiveMemoryPreview {
  directory?: string;
  projectRoot?: string;
  startup: EffectiveMemoryBlock[];
  onDemand: EffectiveMemoryBlock[];
  excluded: Array<{ path: string; pattern: string }>;
  approval: ExternalImportApproval;
  totals: { blocks: number; bytes: number; estimatedTokens: number };
  assumptions: string[];
}

interface Candidate {
  kind: EffectiveMemoryKind;
  label: string;
  path?: string;
  inline?: string;
  autoMemory?: boolean;
}

export function buildEffectiveMemory(input: {
  userDir: string;
  projectDir?: string;
  directory?: string;
  settingsSources: SourcedSettings[];
}): EffectiveMemoryPreview {
  const projectDir = input.projectDir ? resolve(input.projectDir) : undefined;
  const directory = resolveTargetDirectory(projectDir, input.directory);
  const projectRoot = directory ? findGitRoot(directory) ?? projectDir : undefined;
  const candidates: Candidate[] = [];

  addFile(candidates, MANAGED_MEMORY_PATH, "managed-file", "Managed instructions");
  const managedInline = input.settingsSources.find((source) => source.source === "policySettings")?.value.claudeMd;
  if (typeof managedInline === "string" && managedInline.trim()) {
    candidates.push({ kind: "managed-inline", label: "Managed inline instructions", inline: managedInline });
  }
  collectRules(join(input.userDir, "rules"), "user-rule", "Global rule", candidates);
  addFile(candidates, join(input.userDir, "CLAUDE.md"), "user", "Global instructions");

  if (directory && projectRoot) {
    for (const ancestor of ancestorsFromRoot(directory)) {
      addFile(
        candidates,
        join(ancestor, "CLAUDE.md"),
        "ancestor",
        ancestor === projectRoot ? "Project instructions" : "Ancestor instructions",
      );
      addFile(candidates, join(ancestor, "CLAUDE.local.md"), "ancestor", "Local ancestor instructions");
    }
    addFile(candidates, join(projectRoot, ".claude", "CLAUDE.md"), "project-config", "Project config instructions");
    collectRules(join(projectRoot, ".claude", "rules"), "project-rule", "Project rule", candidates);
    addFile(
      candidates,
      join(input.userDir, "projects", projectRoot.replaceAll("/", "-"), "memory", "MEMORY.md"),
      "auto-memory",
      "Claude auto memory",
      true,
    );
  }

  const excludesValue = computeEffectiveKey(input.settingsSources, "claudeMdExcludes").value;
  const excludes = Array.isArray(excludesValue)
    ? excludesValue.filter((value): value is string => typeof value === "string")
    : [];
  const excluded: Array<{ path: string; pattern: string }> = [];
  const approvalRecord = projectRoot && directory && projectDir
    ? readApprovalRecord(input.userDir, [directory, projectDir, projectRoot])
    : undefined;
  const startup: EffectiveMemoryBlock[] = [];
  const onDemand: EffectiveMemoryBlock[] = [];
  let externalImportCount = 0;

  for (const candidate of candidates) {
    if (candidate.path) {
      const pattern = excludes.find((entry) => matchesSimpleGlob(candidate.path!, entry));
      if (pattern) {
        excluded.push({ path: candidate.path, pattern });
        continue;
      }
    }
    const source = candidate.inline ?? readFileSync(candidate.path!, "utf8");
    const parsed = parseFrontmatter(source);
    const conditionalPaths = rulePaths(parsed);
    let content = parsed.hasFrontmatter ? parsed.body : source;
    let imports: MemoryImportRecord[] = [];
    let diagnostics: MemoryImportDiagnostic[] = [];
    if (candidate.path && candidate.kind !== "auto-memory") {
      const projectScoped = candidate.kind === "ancestor"
        || candidate.kind === "project-config"
        || candidate.kind === "project-rule";
      const resolution = resolveMemoryImports({
        path: candidate.path,
        homeDir: dirname(input.userDir),
        projectRoot: projectScoped ? projectRoot : undefined,
        externalImportsApproved: projectScoped && projectRoot ? approvalRecord?.approved === true : undefined,
      });
      content = parseFrontmatter(resolution.expanded).body;
      imports = resolution.imports;
      diagnostics = resolution.diagnostics;
      if (projectScoped) externalImportCount += imports.filter((entry) => entry.external).length;
    }
    content = stripBlockComments(content).trim();
    let truncated = false;
    if (candidate.autoMemory) {
      const cut = truncateAutoMemory(content);
      content = cut.content;
      truncated = cut.truncated;
    }
    const bytes = Buffer.byteLength(content);
    const block: EffectiveMemoryBlock = {
      id: `${candidate.kind}:${candidate.path ?? "inline"}`,
      kind: candidate.kind,
      label: candidate.label,
      path: candidate.path,
      content,
      bytes,
      estimatedTokens: Math.ceil(content.length / 4),
      conditionalPaths,
      imports,
      diagnostics,
      truncated,
    };
    (conditionalPaths.length ? onDemand : startup).push(block);
  }

  const approval = approvalState(projectRoot, externalImportCount, approvalRecord);
  const totals = [...startup, ...onDemand].reduce(
    (sum, block) => ({
      blocks: sum.blocks + 1,
      bytes: sum.bytes + block.bytes,
      estimatedTokens: sum.estimatedTokens + block.estimatedTokens,
    }),
    { blocks: 0, bytes: 0, estimatedTokens: 0 },
  );
  return {
    directory,
    projectRoot,
    startup,
    onDemand,
    excluded,
    approval,
    totals,
    assumptions: [
      "Token counts are estimates at roughly four characters per token.",
      "Import depth is evaluated independently for each root memory file.",
      "Managed memory and the ordering of both CLAUDE.md variants are documentation-derived on this machine.",
    ],
  };
}

function resolveTargetDirectory(projectDir: string | undefined, requested: string | undefined) {
  if (!projectDir) return undefined;
  const requestedPath = resolve(projectDir, requested?.trim() || ".");
  if (!isInside(requestedPath, projectDir)) throw new Error("The inspected directory must stay inside the selected project.");
  if (!isDirectory(requestedPath)) throw new Error("The inspected directory does not exist or is not a folder.");
  const directory = realpathSync(requestedPath);
  const realProjectDir = realpathSync(projectDir);
  if (!isInside(directory, realProjectDir)) throw new Error("The inspected directory must stay inside the selected project.");
  return directory;
}

function findGitRoot(start: string) {
  let current = start;
  while (true) {
    if (existsSync(join(current, ".git"))) return current;
    const parent = dirname(current);
    if (parent === current) return undefined;
    current = parent;
  }
}

function ancestorsFromRoot(directory: string) {
  const result: string[] = [];
  let current = directory;
  while (true) {
    result.push(current);
    const parent = dirname(current);
    if (parent === current) break;
    current = parent;
  }
  return result.reverse();
}

function collectRules(
  root: string,
  kind: "user-rule" | "project-rule",
  label: string,
  candidates: Candidate[],
) {
  for (const entry of safeReadDir(root)) {
    const path = join(root, entry.name);
    if (entry.isDirectory()) collectRules(path, kind, label, candidates);
    else if (entry.isFile() && entry.name.endsWith(".md")) candidates.push({ kind, label, path });
  }
}

function addFile(
  candidates: Candidate[],
  path: string,
  kind: EffectiveMemoryKind,
  label: string,
  autoMemory = false,
) {
  if (isFile(path)) candidates.push({ kind, label, path, autoMemory });
}

function rulePaths(parsed: ReturnType<typeof parseFrontmatter>) {
  const value = frontmatterToJS(parsed)?.paths;
  return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : [];
}

function readApprovalRecord(userDir: string, keys: string[]) {
  const paths = [join(dirname(userDir), ".claude.json"), join(userDir, ".claude.json")];
  for (const path of paths) {
    if (!existsSync(path)) continue;
    try {
      const root = JSON.parse(readFileSync(path, "utf8")) as { projects?: Record<string, unknown> };
      for (const key of [...new Set(keys)]) {
        const raw = root.projects?.[key];
        if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
        const record = raw as Record<string, unknown>;
        return {
          approved: typeof record.hasClaudeMdExternalIncludesApproved === "boolean"
            ? record.hasClaudeMdExternalIncludesApproved
            : undefined,
          warningShown: typeof record.hasClaudeMdExternalIncludesWarningShown === "boolean"
            ? record.hasClaudeMdExternalIncludesWarningShown
            : undefined,
        };
      }
    } catch {
      return undefined;
    }
  }
  return undefined;
}

function approvalState(
  projectRoot: string | undefined,
  externalImportCount: number,
  record: { approved?: boolean; warningShown?: boolean } | undefined,
): ExternalImportApproval {
  const source = "~/.claude.json (read-only)" as const;
  if (!projectRoot) return { state: "not-applicable", source };
  if (externalImportCount === 0) return { state: "not-required", ...record, source };
  if (record?.approved === true) return { state: "approved", ...record, source };
  if (record?.approved === false && record.warningShown === true) return { state: "declined", ...record, source };
  if (record?.approved === false && record.warningShown === false) return { state: "pending", ...record, source };
  return { state: "unknown", ...record, source };
}

export function stripBlockComments(content: string) {
  let result = "";
  let inComment = false;
  let fence: { marker: "`" | "~"; length: number } | undefined;
  for (const line of content.match(/.*(?:\n|$)/g) ?? []) {
    if (!line) continue;
    const fenceMatch = /^(?: {0,3})(`{3,}|~{3,})/.exec(line);
    if (fenceMatch) {
      const run = fenceMatch[1]!;
      const marker = run[0] as "`" | "~";
      if (!fence) fence = { marker, length: run.length };
      else if (fence.marker === marker && run.length >= fence.length) fence = undefined;
      result += line;
      continue;
    }
    if (fence) {
      result += line;
      continue;
    }
    let index = 0;
    while (index < line.length) {
      if (inComment) {
        const end = line.indexOf("-->", index);
        if (end === -1) break;
        inComment = false;
        index = end + 3;
      } else {
        const start = line.indexOf("<!--", index);
        if (start === -1) {
          result += line.slice(index);
          break;
        }
        result += line.slice(index, start);
        inComment = true;
        index = start + 4;
      }
    }
  }
  return result;
}

export function truncateAutoMemory(content: string) {
  const lines = content.split(/\r?\n/);
  const lineCut = lines.slice(0, 200).join("\n");
  const lineTruncated = lines.length > 200;
  const buffer = Buffer.from(lineCut);
  const byteTruncated = buffer.length > 25 * 1024;
  const cut = byteTruncated ? buffer.subarray(0, 25 * 1024).toString("utf8") : lineCut;
  return { content: cut, truncated: lineTruncated || byteTruncated };
}

function matchesSimpleGlob(path: string, pattern: string) {
  if (path === pattern) return true;
  const escaped = pattern.replace(/[.+^${}()|[\]\\]/g, "\\$&")
    .replaceAll("**", "\0").replaceAll("*", "[^/]*").replaceAll("\0", ".*").replaceAll("?", ".");
  try { return new RegExp(`^${escaped}$`).test(path); } catch { return false; }
}

function isInside(path: string, root: string) {
  const rel = relative(root, path);
  return rel === "" || (!rel.startsWith("..") && !rel.startsWith("/"));
}
function isFile(path: string) { try { return statSync(path).isFile(); } catch { return false; } }
function isDirectory(path: string) { try { return statSync(path).isDirectory(); } catch { return false; } }
function safeReadDir(path: string) { try { return readdirSync(path, { withFileTypes: true }); } catch { return []; } }
