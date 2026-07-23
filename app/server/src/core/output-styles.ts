import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { basename, join } from "node:path";
import { computeEffectiveKey, type SourcedSettings } from "./effective-config";
import { applyDiff, computeFileDiff } from "./dry-run";
import { frontmatterToJS, parseFrontmatter } from "./frontmatter";
import {
  applySettingsPathOperation,
  planSettingsPathOperation,
  type EditableSettingsScope,
} from "./settings-operations";

const BUILT_INS = [
  {
    name: "Default",
    description: "Claude Code's standard concise, task-oriented response style.",
  },
  {
    name: "Proactive",
    description: "Takes initiative and suggests useful follow-up work.",
  },
  {
    name: "Explanatory",
    description: "Explains implementation choices and codebase patterns.",
  },
  {
    name: "Learning",
    description: "Collaborative teaching style with short learning prompts.",
  },
] as const;

export interface OutputStyleItem {
  id: string;
  name: string;
  fileName?: string;
  description: string;
  path?: string;
  source: "built-in" | "user" | "project";
  sourceLabel: string;
  editable: boolean;
  selected: boolean;
  keepCodingInstructions: boolean;
  forceForPlugin: boolean;
  bytes?: number;
  issues: string[];
}

export interface OutputStyleInventory {
  styles: OutputStyleItem[];
  selectedName: string;
  selectedSource?: string;
  issues: string[];
}

export type OutputStyleMutationOperation =
  | {
      action: "create";
      scope: EditableSettingsScope;
      fileName: string;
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
      action: "select";
      scope: EditableSettingsScope;
      name?: string;
    };

export function listOutputStyles(input: {
  userDir: string;
  projectDir?: string;
  view?: string;
  settingsSources: SourcedSettings[];
}): OutputStyleInventory {
  const selected = computeEffectiveKey(input.settingsSources, "outputStyle");
  const selectedName = typeof selected.value === "string" && selected.value
    ? selected.value
    : "Default";
  const styles: OutputStyleItem[] = [];

  if (input.view === "project" && input.projectDir) {
    styles.push(...scanStyleDirectory(
      join(input.projectDir, ".claude", "output-styles"),
      "project",
      "Project",
      selectedName,
    ));
  } else {
    styles.push(...BUILT_INS.map((style) => ({
      id: `built-in:${style.name}`,
      name: style.name,
      description: style.description,
      source: "built-in" as const,
      sourceLabel: "Built in",
      editable: false,
      selected: selectedName === style.name,
      keepCodingInstructions: style.name === "Default",
      forceForPlugin: false,
      issues: [],
    })));
    styles.push(...scanStyleDirectory(
      join(input.userDir, "output-styles"),
      "user",
      "Global",
      selectedName,
    ));
  }

  const names = new Map<string, number>();
  for (const style of styles) names.set(style.name, (names.get(style.name) ?? 0) + 1);
  for (const style of styles) {
    if ((names.get(style.name) ?? 0) > 1) {
      style.issues.push(`The exact name '${style.name}' is declared more than once.`);
    }
  }
  const issues: string[] = [];
  if (!styles.some((style) => style.name === selectedName)
    && !BUILT_INS.some((style) => style.name === selectedName)) {
    issues.push(`Selected output style '${selectedName}' is not available in this scope. Claude silently falls back.`);
  }
  return {
    styles,
    selectedName,
    selectedSource: selected.winningSource,
    issues,
  };
}

export function readOutputStyleContent(
  input: Parameters<typeof listOutputStyles>[0],
  id: string,
) {
  const item = listOutputStyles(input).styles.find((style) => style.id === id);
  if (!item?.path || !existsSync(item.path)) throw new Error("That output style no longer exists.");
  return { item, content: readFileSync(item.path, "utf8") };
}

export function parseOutputStyleMutationOperation(value: unknown): OutputStyleMutationOperation {
  const raw = record(value) ?? {};
  const action = string(raw?.action);
  if (action === "create") {
    const scope = editableScope(raw?.scope);
    if (!scope || scope === "local" || !string(raw?.fileName) || typeof raw?.content !== "string") {
      throw new Error("Output style scope, file name, and content are required.");
    }
    return {
      action,
      scope,
      fileName: validateFileName(string(raw.fileName)!),
      content: validateStyleContent(raw.content),
    };
  }
  if (action === "update") {
    if (!string(raw?.id) || typeof raw?.content !== "string") {
      throw new Error("Output style id and content are required.");
    }
    return { action, id: string(raw.id)!, content: validateStyleContent(raw.content) };
  }
  if (action === "delete") {
    if (!string(raw?.id)) throw new Error("Output style id is required.");
    return { action, id: string(raw.id)! };
  }
  if (action === "select") {
    const scope = editableScope(raw?.scope);
    if (!scope || scope === "local") throw new Error("Output style scope is required.");
    if (raw?.name !== undefined && !string(raw.name)) throw new Error("Output style name must be a string.");
    return { action, scope, name: optionalString(raw?.name) };
  }
  throw new Error("Unsupported output style action.");
}

export function planOutputStyleMutation(
  input: Parameters<typeof listOutputStyles>[0],
  operation: OutputStyleMutationOperation,
) {
  if (operation.action === "select") {
    return planSettingsPathOperation(input.userDir, input.projectDir, {
      scope: operation.scope,
      path: ["outputStyle"],
      value: operation.name,
      remove: operation.name === undefined,
      summary: operation.name
        ? `Select output style '${operation.name}' at ${scopeLabel(operation.scope)} scope`
        : `Use the inherited output style at ${scopeLabel(operation.scope)} scope`,
    });
  }
  let path: string;
  let after: string | undefined;
  let summary: string;
  if (operation.action === "create") {
    path = join(styleDirectory(input.userDir, input.projectDir, operation.scope), operation.fileName);
    if (existsSync(path)) throw new Error("An output style with that file name already exists.");
    after = operation.content;
    summary = `Create output style '${styleName(operation.content)}'`;
  } else {
    const item = requiredEditableStyle(input, operation.id);
    path = item.path!;
    after = operation.action === "update" ? operation.content : undefined;
    summary = operation.action === "update"
      ? `Update output style '${item.name}'`
      : `Delete output style '${item.name}'`;
  }
  const diff = computeFileDiff({ path, after, summary });
  return { operation, filePath: path, diff, fingerprint: fingerprint(operation, diff) };
}

export function applyOutputStyleMutation(
  input: Parameters<typeof listOutputStyles>[0],
  operation: OutputStyleMutationOperation,
  fingerprintValue: string,
) {
  if (operation.action === "select") {
    const plan = planSettingsPathOperation(input.userDir, input.projectDir, {
      scope: operation.scope,
      path: ["outputStyle"],
      value: operation.name,
      remove: operation.name === undefined,
      summary: operation.name
        ? `Select output style '${operation.name}' at ${scopeLabel(operation.scope)} scope`
        : `Use the inherited output style at ${scopeLabel(operation.scope)} scope`,
    });
    return applySettingsPathOperation(
      input.userDir,
      input.projectDir,
      plan.operation,
      fingerprintValue,
    );
  }
  const plan = planOutputStyleMutation(input, operation);
  if (plan.fingerprint !== fingerprintValue) throw new Error("The reviewed output style change is stale.");
  return applyDiff(plan.diff);
}

function scanStyleDirectory(
  dir: string,
  source: "user" | "project",
  sourceLabel: string,
  selectedName: string,
): OutputStyleItem[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".md"))
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((entry) => {
      const path = join(dir, entry.name);
      const bytes = statSync(path).size;
      const content = readFileSync(path, "utf8");
      const parsed = parseFrontmatter(content);
      const metadata = frontmatterToJS(parsed);
      const name = typeof metadata?.name === "string" && metadata.name.trim()
        ? metadata.name.trim()
        : basename(entry.name, ".md");
      const description = typeof metadata?.description === "string"
        ? metadata.description.trim()
        : "";
      const issues: string[] = [];
      if (!parsed.hasFrontmatter) issues.push("Frontmatter is missing or invalid.");
      if (!description) issues.push("Description is missing.");
      if (bytes > 1024 * 1024) issues.push("The file is larger than 1 MiB and Claude skips it.");
      if (basename(entry.name, ".md") !== slugify(name)) {
        issues.push(`File slug and exact selection name differ: '${basename(entry.name, ".md")}' → '${name}'.`);
      }
      return {
        id: idFor(path),
        name,
        fileName: entry.name,
        description,
        path,
        source,
        sourceLabel,
        editable: true,
        selected: selectedName === name,
        keepCodingInstructions: metadata?.["keep-coding-instructions"] === true,
        forceForPlugin: metadata?.["force-for-plugin"] === true,
        bytes,
        issues,
      };
    });
}

function requiredEditableStyle(
  input: Parameters<typeof listOutputStyles>[0],
  id: string,
) {
  const item = listOutputStyles(input).styles.find((style) => style.id === id);
  if (!item?.editable || !item.path) throw new Error("That output style cannot be edited.");
  return item;
}
function styleDirectory(userDir: string, projectDir: string | undefined, scope: EditableSettingsScope) {
  if (scope === "user") return join(userDir, "output-styles");
  if (!projectDir) throw new Error("Project output styles require a selected project.");
  return join(projectDir, ".claude", "output-styles");
}
function validateFileName(value: string) {
  const name = value.trim().endsWith(".md") ? value.trim() : `${value.trim()}.md`;
  if (!/^[a-z0-9][a-z0-9-]*\.md$/.test(name)) {
    throw new Error("Use a lowercase kebab-case Markdown file name.");
  }
  return name;
}
function validateStyleContent(content: string) {
  if (Buffer.byteLength(content) > 1024 * 1024) throw new Error("Output styles must be no larger than 1 MiB.");
  const parsed = parseFrontmatter(content);
  const metadata = frontmatterToJS(parsed);
  if (!parsed.hasFrontmatter || typeof metadata?.name !== "string" || !metadata.name.trim()) {
    throw new Error("Output style frontmatter requires a non-empty name.");
  }
  return content;
}
function styleName(content: string) {
  return String(frontmatterToJS(parseFrontmatter(content))?.name ?? "Untitled");
}
function slugify(value: string) {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}
function idFor(path: string) { return createHash("sha256").update(path).digest("hex").slice(0, 24); }
function fingerprint(operation: unknown, diff: unknown) {
  return createHash("sha256").update(JSON.stringify({ operation, diff })).digest("hex");
}
function scopeLabel(scope: EditableSettingsScope) { return scope === "user" ? "Global" : "Project"; }
function editableScope(value: unknown): EditableSettingsScope | undefined {
  return value === "user" || value === "project" || value === "local" ? value : undefined;
}
function record(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}
function string(value: unknown) { return typeof value === "string" && value.trim() ? value.trim() : undefined; }
function optionalString(value: unknown) { return typeof value === "string" && value.trim() ? value.trim() : undefined; }
