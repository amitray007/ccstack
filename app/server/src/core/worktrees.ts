import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { isAbsolute, join, relative, resolve } from "node:path";
import type { ProvenanceSource, SourcedSettings } from "./effective-config";
import { applyDiff, computeFileDiff, type ApplyResult } from "./dry-run";
import {
  applySettingsPathOperation,
  planSettingsPathOperation,
  type EditableSettingsScope,
} from "./settings-operations";

export type WorktreeView = "user" | "project";
export type WorktreeSettingKey =
  | "baseRef"
  | "bgIsolation"
  | "symlinkDirectories"
  | "sparsePaths";

export interface WorktreeSettingSource {
  source: ProvenanceSource;
  label: string;
  scope?: EditableSettingsScope;
  editable: boolean;
  value: Partial<Record<WorktreeSettingKey, unknown>>;
}

export interface WorktreePattern {
  pattern: string;
  line: number;
  status: "eligible" | "tracked" | "not-ignored" | "unchecked";
  detail: string;
}

export interface RuntimeWorktree {
  path: string;
  head?: string;
  branch?: string;
  bare: boolean;
  detached: boolean;
  prunable?: string;
  standardClaudeDirectory: boolean;
}

export interface WorktreeInventory {
  view: WorktreeView;
  projectDir?: string;
  settings: WorktreeSettingSource[];
  effective: {
    baseRef: "fresh" | "head";
    bgIsolation: "worktree" | "none";
    baseRefSource?: ProvenanceSource;
    bgIsolationSource?: ProvenanceSource;
  };
  include?: {
    path: string;
    exists: boolean;
    content: string;
    patterns: WorktreePattern[];
    bypassedByHook: boolean;
  };
  runtime: RuntimeWorktree[];
  runtimeDirectory?: string;
  runtimeDirectoryIgnored?: boolean;
  hasOrigin?: boolean;
  issues: string[];
  configuredCount: number;
}

export type WorktreeMutationOperation =
  | { action: "set-include"; content: string }
  | { action: "remove-include" }
  | {
    action: "set-setting";
    scope: EditableSettingsScope;
    key: WorktreeSettingKey;
    value: unknown;
  }
  | {
    action: "remove-setting";
    scope: EditableSettingsScope;
    key: WorktreeSettingKey;
  };

export interface WorktreeMutationPlan {
  operation: WorktreeMutationOperation;
  filePath: string;
  diff: ReturnType<typeof computeFileDiff>;
  fingerprint: string;
  warnings: string[];
}

const SOURCE_LABELS: Record<ProvenanceSource, string> = {
  policySettings: "Managed policy",
  flagSettings: "CLI flags",
  localSettings: "Local",
  projectSettings: "Project",
  userSettings: "Global",
};
const SOURCE_SCOPES: Partial<Record<ProvenanceSource, EditableSettingsScope>> = {
  localSettings: "local",
  projectSettings: "project",
  userSettings: "user",
};

export function listWorktrees(input: {
  userDir: string;
  projectDir?: string;
  view: WorktreeView;
  settingsSources: SourcedSettings[];
  gitWorktreeOutput?: string;
}): WorktreeInventory {
  const settings = input.settingsSources
    .filter((source) => {
      if (!asRecord(source.value.worktree)) return false;
      return input.view === "user"
        ? source.source === "policySettings" || source.source === "userSettings"
        : source.source === "localSettings" || source.source === "projectSettings";
    })
    .map((source): WorktreeSettingSource => ({
      source: source.source,
      label: SOURCE_LABELS[source.source],
      scope: SOURCE_SCOPES[source.source],
      editable: source.source !== "policySettings",
      value: asRecord(source.value.worktree) as Partial<Record<WorktreeSettingKey, unknown>>,
    }));
  const effectiveBase = firstWorktreeValue(input.settingsSources, "baseRef");
  const effectiveIsolation = firstWorktreeValue(input.settingsSources, "bgIsolation");
  const effective = {
    baseRef: effectiveBase.value === "head" ? "head" as const : "fresh" as const,
    bgIsolation: effectiveIsolation.value === "none" ? "none" as const : "worktree" as const,
    baseRefSource: effectiveBase.source,
    bgIsolationSource: effectiveIsolation.source,
  };
  const issues: string[] = [];
  let include: WorktreeInventory["include"];
  let runtime: RuntimeWorktree[] = [];
  let runtimeDirectory: string | undefined;
  let runtimeDirectoryIgnored: boolean | undefined;
  let hasOrigin: boolean | undefined;

  if (input.view === "project" && input.projectDir) {
    const includePath = join(input.projectDir, ".worktreeinclude");
    const content = existsSync(includePath) ? readFileSync(includePath, "utf8") : "";
    const bypassedByHook = hasWorktreeCreateHook(input.settingsSources);
    include = {
      path: includePath,
      exists: existsSync(includePath),
      content,
      patterns: lintPatterns(input.projectDir, content),
      bypassedByHook,
    };
    runtimeDirectory = join(input.projectDir, ".claude", "worktrees");
    runtimeDirectoryIgnored = gitCheckIgnored(input.projectDir, ".claude/worktrees/");
    hasOrigin = gitHasOrigin(input.projectDir);
    const output = input.gitWorktreeOutput ?? gitWorktreeList(input.projectDir);
    runtime = parseGitWorktreeList(output, runtimeDirectory);

    if (existsSync(join(input.projectDir, ".claude", ".worktreeinclude"))) {
      issues.push(".worktreeinclude exists inside .claude; Claude reads it only from the repository root.");
    }
    if (bypassedByHook && include.exists) {
      issues.push("A WorktreeCreate hook replaces Claude's git flow, so .worktreeinclude is currently ignored.");
    }
    if (existsSync(runtimeDirectory) && runtimeDirectoryIgnored === false) {
      issues.push(".claude/worktrees/ exists but is not ignored by Git.");
    }
    for (const pattern of include.patterns) {
      if (pattern.status === "tracked" || pattern.status === "not-ignored") {
        issues.push(`Line ${pattern.line}: ${pattern.detail}`);
      }
    }
    if (effective.baseRef === "fresh" && hasOrigin === false) {
      issues.push("baseRef is fresh, but this repository has no origin; Claude falls back to local HEAD.");
    }
  }

  return {
    view: input.view,
    projectDir: input.projectDir,
    settings,
    effective,
    include,
    runtime,
    runtimeDirectory,
    runtimeDirectoryIgnored,
    hasOrigin,
    issues: [...new Set(issues)],
    configuredCount: settings.reduce((count, source) => count + Object.keys(source.value).length, 0)
      + (include?.patterns.length ?? 0),
  };
}

export function parseWorktreeMutationOperation(value: unknown): WorktreeMutationOperation {
  const record = asRecord(value);
  if (!record) throw new Error("A worktree operation is required.");
  const action = record.action;
  if (action === "set-include") {
    if (typeof record.content !== "string") throw new Error("Worktree include content is required.");
    validateIncludeContent(record.content);
    return { action, content: record.content };
  }
  if (action === "remove-include") return { action };
  if (action !== "set-setting" && action !== "remove-setting") {
    throw new Error("Unsupported worktree action.");
  }
  const scope = record.scope;
  const key = record.key;
  if (scope !== "user" && scope !== "project" && scope !== "local") {
    throw new Error("Worktree scope must be user, project, or local.");
  }
  if (key !== "baseRef" && key !== "bgIsolation"
    && key !== "symlinkDirectories" && key !== "sparsePaths") {
    throw new Error("Unsupported worktree setting.");
  }
  if (action === "remove-setting") return { action, scope, key };
  validateSettingValue(key, record.value);
  return { action, scope, key, value: record.value };
}

export function planWorktreeMutation(
  userDir: string,
  projectDir: string | undefined,
  operation: WorktreeMutationOperation,
): WorktreeMutationPlan {
  if (operation.action === "set-include" || operation.action === "remove-include") {
    if (!projectDir) throw new Error(".worktreeinclude requires a selected project.");
    const filePath = join(projectDir, ".worktreeinclude");
    const diff = computeFileDiff({
      path: filePath,
      after: operation.action === "remove-include" ? undefined : normalizeInclude(operation.content),
      summary: operation.action === "remove-include"
        ? "Remove .worktreeinclude"
        : "Update .worktreeinclude",
    });
    return makePlan(operation, filePath, diff, []);
  }
  const settingsPlan = planSettingsPathOperation(userDir, projectDir, {
    scope: operation.scope,
    path: ["worktree", operation.key],
    ...(operation.action === "remove-setting"
      ? { remove: true }
      : { value: operation.value }),
    summary: operation.action === "remove-setting"
      ? `Remove worktree.${operation.key}`
      : `Set worktree.${operation.key}`,
  });
  return makePlan(
    operation,
    settingsPlan.filePath,
    settingsPlan.diff,
    warningsFor(operation),
  );
}

export function applyWorktreeMutation(
  userDir: string,
  projectDir: string | undefined,
  operation: WorktreeMutationOperation,
  fingerprint: string,
): ApplyResult {
  const plan = planWorktreeMutation(userDir, projectDir, operation);
  if (plan.fingerprint !== fingerprint) {
    return {
      status: "conflict",
      conflictingFiles: plan.diff.files.map((file) => ({
        path: file.path,
        expectedBefore: file.before,
        actualCurrent: file.before,
      })),
    };
  }
  if (operation.action === "set-include" || operation.action === "remove-include") {
    return applyDiff(plan.diff);
  }
  return applySettingsPathOperation(
    userDir,
    projectDir,
    planSettingsPathOperation(userDir, projectDir, {
      scope: operation.scope,
      path: ["worktree", operation.key],
      ...(operation.action === "remove-setting" ? { remove: true } : { value: operation.value }),
      summary: plan.diff.summary,
    }).operation,
    createHash("sha256").update(JSON.stringify({
      operation: planSettingsPathOperation(userDir, projectDir, {
        scope: operation.scope,
        path: ["worktree", operation.key],
        ...(operation.action === "remove-setting" ? { remove: true } : { value: operation.value }),
        summary: plan.diff.summary,
      }).operation,
      diff: plan.diff,
    })).digest("hex"),
  );
}

export function parseGitWorktreeList(output: string, runtimeDirectory?: string): RuntimeWorktree[] {
  return output.trim().split(/\n\n+/).flatMap((block) => {
    const lines = block.split("\n");
    const path = lines.find((line) => line.startsWith("worktree "))?.slice(9);
    if (!path) return [];
    return [{
      path,
      head: lines.find((line) => line.startsWith("HEAD "))?.slice(5),
      branch: lines.find((line) => line.startsWith("branch "))?.slice(7).replace("refs/heads/", ""),
      bare: lines.includes("bare"),
      detached: lines.includes("detached"),
      prunable: lines.find((line) => line.startsWith("prunable "))?.slice(9),
      standardClaudeDirectory: Boolean(runtimeDirectory && isInside(runtimeDirectory, path)),
    }];
  });
}

function makePlan(
  operation: WorktreeMutationOperation,
  filePath: string,
  diff: ReturnType<typeof computeFileDiff>,
  warnings: string[],
): WorktreeMutationPlan {
  return {
    operation,
    filePath,
    diff,
    fingerprint: createHash("sha256").update(JSON.stringify({ operation, diff })).digest("hex"),
    warnings,
  };
}

function validateSettingValue(key: WorktreeSettingKey, value: unknown) {
  if (key === "baseRef" && value !== "fresh" && value !== "head") {
    throw new Error("baseRef must be fresh or head.");
  }
  if (key === "bgIsolation" && value !== "worktree" && value !== "none") {
    throw new Error("bgIsolation must be worktree or none.");
  }
  if ((key === "symlinkDirectories" || key === "sparsePaths")
    && (!Array.isArray(value) || value.some((entry) =>
      typeof entry !== "string" || !entry.trim() || entry.startsWith("/") || entry.includes("..")))) {
    throw new Error(`${key} must contain relative project paths.`);
  }
}

function validateIncludeContent(content: string) {
  for (const line of content.split(/\r?\n/)) {
    const pattern = line.trim();
    if (!pattern || pattern.startsWith("#")) continue;
    if (pattern.startsWith("!")) {
      throw new Error("Negated .worktreeinclude patterns are not supported yet.");
    }
    if (pattern.startsWith("/") || pattern.split("/").includes("..")) {
      throw new Error(".worktreeinclude patterns must stay inside the project.");
    }
  }
}

function normalizeInclude(content: string) {
  if (!content) return "";
  return `${content.replaceAll("\r\n", "\n").replace(/\n+$/, "")}\n`;
}

function warningsFor(operation: WorktreeMutationOperation) {
  if (operation.action !== "set-setting") return [];
  if (operation.key === "bgIsolation" && operation.value === "none") {
    return ["Background sessions may edit the main checkout directly."];
  }
  if (operation.key === "symlinkDirectories") {
    return ["Changes inside a symlinked directory are shared by every worktree and the main checkout."];
  }
  if (operation.key === "sparsePaths") {
    return ["Paths outside this list will not exist in newly created worktrees."];
  }
  return [];
}

function firstWorktreeValue(
  sources: SourcedSettings[],
  key: WorktreeSettingKey,
): { value?: unknown; source?: ProvenanceSource } {
  for (const source of sources) {
    const value = asRecord(source.value.worktree)?.[key];
    if (value !== undefined) return { value, source: source.source };
  }
  return {};
}

function hasWorktreeCreateHook(sources: SourcedSettings[]) {
  return sources.some((source) => {
    const hooks = asRecord(source.value.hooks);
    const handlers = hooks?.WorktreeCreate;
    return Array.isArray(handlers) && handlers.length > 0;
  });
}

function lintPatterns(projectDir: string, content: string): WorktreePattern[] {
  const result: WorktreePattern[] = [];
  content.split(/\r?\n/).forEach((line, index) => {
    const pattern = line.trim();
    if (!pattern || pattern.startsWith("#")) return;
    const literal = !/[*?[\]]/.test(pattern);
    if (!literal) {
      result.push({ pattern, line: index + 1, status: "unchecked", detail: "Pattern is checked by Claude when the next worktree is created." });
      return;
    }
    if (gitTracked(projectDir, pattern)) {
      result.push({ pattern, line: index + 1, status: "tracked", detail: `${pattern} is tracked, so it will not be copied.` });
      return;
    }
    if (!gitCheckIgnored(projectDir, pattern)) {
      result.push({ pattern, line: index + 1, status: "not-ignored", detail: `${pattern} is not gitignored, so it will not be copied.` });
      return;
    }
    result.push({ pattern, line: index + 1, status: "eligible", detail: "Matches an ignored path and is eligible to copy." });
  });
  return result;
}

function gitWorktreeList(projectDir: string) {
  return runGit(projectDir, ["worktree", "list", "--porcelain"]).stdout;
}
function gitCheckIgnored(projectDir: string, path: string) {
  return runGit(projectDir, ["check-ignore", "-q", "--", path]).exitCode === 0;
}
function gitTracked(projectDir: string, path: string) {
  return runGit(projectDir, ["ls-files", "--error-unmatch", "--", path]).exitCode === 0;
}
function gitHasOrigin(projectDir: string) {
  return runGit(projectDir, ["remote", "get-url", "origin"]).exitCode === 0;
}
function runGit(projectDir: string, args: string[]) {
  try {
    const result = Bun.spawnSync(["git", ...args], {
      cwd: projectDir,
      stdout: "pipe",
      stderr: "pipe",
      env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" },
    });
    return { exitCode: result.exitCode, stdout: result.stdout.toString() };
  } catch {
    return { exitCode: 1, stdout: "" };
  }
}
function isInside(parent: string, child: string) {
  const path = relative(resolve(parent), resolve(child));
  return path === "" || (!path.startsWith("..") && !isAbsolute(path));
}
function asRecord(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}
