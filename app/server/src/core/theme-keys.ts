import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { computeEffectiveKey, type SourcedSettings } from "./effective-config";
import { applyDiff, computeFileDiff } from "./dry-run";
import { tolerantParseJSON } from "./jsonc-edit";
import {
  applySettingsPathOperation,
  planSettingsPathOperation,
} from "./settings-operations";

const CONTEXTS = new Set([
  "Global", "Chat", "Autocomplete", "Confirmation", "Help", "Transcript", "HistorySearch",
  "Task", "ThemePicker", "Settings", "Tabs", "Attachments", "Footer", "MessageSelector",
  "DiffDialog", "DiffPanel", "ModelPicker", "Select", "Plugin", "Scroll",
]);
const RESERVED = new Set(["ctrl+c", "ctrl+d", "ctrl+m", "enter", "return", "capslock"]);
const TERMINAL_CONFLICTS: Record<string, string> = {
  "ctrl+b": "Common tmux prefix",
  "ctrl+a": "Common GNU screen prefix",
  "ctrl+z": "Terminal suspend signal",
};
const ACTION_PREFIXES = new Set([
  "app", "chat", "history", "select", "confirm", "scroll", "task", "theme", "settings",
  "footer", "transcript", "tabs", "attachment", "messageSelector", "modelPicker", "plugin",
  "diff", "autocomplete", "help", "voice",
]);
const THEME_BASES = new Set([
  "dark", "light", "dark-daltonized", "light-daltonized", "dark-ansi", "light-ansi",
]);

export interface ThemeItem {
  id: string;
  slug: string;
  name: string;
  base?: string;
  path: string;
  editable: boolean;
  selected: boolean;
  overrideCount: number;
  issues: string[];
}

export interface KeybindingIssue {
  severity: "error" | "warning";
  context?: string;
  keystroke?: string;
  message: string;
}

export interface KeybindingsInventory {
  path: string;
  exists: boolean;
  blockCount: number;
  bindingCount: number;
  issues: KeybindingIssue[];
  content: string;
}

export interface ThemeKeysInventory {
  themes: ThemeItem[];
  activeTheme: string;
  activeThemeSource?: string;
  keybindings: KeybindingsInventory;
  globalOnly: true;
  issues: string[];
}

export type ThemeKeysMutationOperation =
  | { action: "create-theme"; slug: string; content: string }
  | { action: "update-theme"; id: string; content: string }
  | { action: "delete-theme"; id: string }
  | { action: "select-theme"; theme?: string }
  | { action: "update-keybindings"; content: string }
  | { action: "delete-keybindings" };

export function listThemeKeys(input: {
  userDir: string;
  settingsSources: SourcedSettings[];
}): ThemeKeysInventory {
  const settingsTheme = computeEffectiveKey(input.settingsSources, "theme");
  const preferenceTheme = readLegacyTheme(input.userDir);
  const activeTheme = typeof settingsTheme.value === "string"
    ? settingsTheme.value
    : preferenceTheme ?? "dark";
  const themes = scanThemes(input.userDir, activeTheme);
  const keybindings = readKeybindings(input.userDir);
  const issues: string[] = [];
  if (activeTheme.startsWith("custom:")) {
    const slug = activeTheme.split(":").at(-1);
    if (!themes.some((theme) => theme.slug === slug)) {
      issues.push(`Selected custom theme '${activeTheme}' is missing. Claude silently falls back.`);
    }
  }
  return {
    themes,
    activeTheme,
    activeThemeSource: settingsTheme.winningSource
      ?? (preferenceTheme ? ".claude.json preference" : "Claude default"),
    keybindings,
    globalOnly: true,
    issues,
  };
}

export function readThemeContent(input: Parameters<typeof listThemeKeys>[0], id: string) {
  const theme = listThemeKeys(input).themes.find((item) => item.id === id);
  if (!theme || !existsSync(theme.path)) throw new Error("That theme no longer exists.");
  return { theme, content: readFileSync(theme.path, "utf8") };
}

export function parseThemeKeysMutationOperation(value: unknown): ThemeKeysMutationOperation {
  const raw = record(value) ?? {};
  const action = raw?.action;
  if (action === "create-theme") {
    if (typeof raw.slug !== "string" || typeof raw.content !== "string") {
      throw new Error("Theme slug and JSON are required.");
    }
    return { action, slug: validateSlug(raw.slug), content: validateThemeContent(raw.content) };
  }
  if (action === "update-theme") {
    if (typeof raw.id !== "string" || typeof raw.content !== "string") {
      throw new Error("Theme id and JSON are required.");
    }
    return { action, id: raw.id, content: validateThemeContent(raw.content) };
  }
  if (action === "delete-theme") {
    if (typeof raw.id !== "string") throw new Error("Theme id is required.");
    return { action, id: raw.id };
  }
  if (action === "select-theme") {
    if (raw.theme !== undefined && (typeof raw.theme !== "string" || !raw.theme.trim())) {
      throw new Error("Theme selection must be a non-empty string.");
    }
    return { action, theme: typeof raw.theme === "string" ? raw.theme.trim() : undefined };
  }
  if (action === "update-keybindings") {
    if (typeof raw.content !== "string") throw new Error("Keybindings JSON is required.");
    validateKeybindingsContent(raw.content);
    return { action, content: raw.content };
  }
  if (action === "delete-keybindings") return { action };
  throw new Error("Unsupported theme or keybinding action.");
}

export function planThemeKeysMutation(
  input: Parameters<typeof listThemeKeys>[0],
  operation: ThemeKeysMutationOperation,
) {
  if (operation.action === "select-theme") {
    return planSettingsPathOperation(input.userDir, undefined, {
      scope: "user",
      path: ["theme"],
      value: operation.theme,
      remove: operation.theme === undefined,
      summary: operation.theme
        ? `Select theme '${operation.theme}'`
        : "Use Claude's inherited theme",
    });
  }
  let path: string;
  let after: string | undefined;
  let summary: string;
  if (operation.action === "create-theme") {
    path = join(input.userDir, "themes", `${operation.slug}.json`);
    if (existsSync(path)) throw new Error("A theme with that slug already exists.");
    after = operation.content;
    summary = `Create custom theme '${operation.slug}'`;
  } else if (operation.action === "update-theme" || operation.action === "delete-theme") {
    const theme = requiredTheme(input, operation.id);
    path = theme.path;
    after = operation.action === "update-theme" ? operation.content : undefined;
    summary = `${operation.action === "update-theme" ? "Update" : "Delete"} custom theme '${theme.slug}'`;
  } else {
    path = join(input.userDir, "keybindings.json");
    after = operation.action === "update-keybindings" ? operation.content : undefined;
    summary = operation.action === "update-keybindings"
      ? "Update custom keybindings"
      : "Delete custom keybindings";
  }
  const diff = computeFileDiff({ path, after, summary });
  return { operation, filePath: path, diff, fingerprint: fingerprint(operation, diff) };
}

export function applyThemeKeysMutation(
  input: Parameters<typeof listThemeKeys>[0],
  operation: ThemeKeysMutationOperation,
  fingerprintValue: string,
) {
  if (operation.action === "select-theme") {
    const plan = planSettingsPathOperation(input.userDir, undefined, {
      scope: "user",
      path: ["theme"],
      value: operation.theme,
      remove: operation.theme === undefined,
      summary: operation.theme
        ? `Select theme '${operation.theme}'`
        : "Use Claude's inherited theme",
    });
    return applySettingsPathOperation(input.userDir, undefined, plan.operation, fingerprintValue);
  }
  const plan = planThemeKeysMutation(input, operation);
  if (plan.fingerprint !== fingerprintValue) throw new Error("The reviewed appearance change is stale.");
  return applyDiff(plan.diff);
}

function scanThemes(userDir: string, activeTheme: string): ThemeItem[] {
  const dir = join(userDir, "themes");
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".json"))
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((entry) => {
      const path = join(dir, entry.name);
      const slug = entry.name.slice(0, -5);
      const content = readFileSync(path, "utf8");
      const parsed = tolerantParseJSON(content);
      const value = record(parsed.value);
      const issues: string[] = [];
      if (parsed.errors.length) issues.push("JSON contains syntax errors.");
      if (value?.base !== undefined && !THEME_BASES.has(String(value.base))) {
        issues.push(`Unknown base theme '${String(value.base)}'.`);
      }
      if (value?.overrides !== undefined && !record(value.overrides)) {
        issues.push("Overrides must be an object.");
      }
      return {
        id: idFor(path),
        slug,
        name: typeof value?.name === "string" && value.name.trim() ? value.name.trim() : slug,
        base: typeof value?.base === "string" ? value.base : undefined,
        path,
        editable: true,
        selected: activeTheme === `custom:${slug}`,
        overrideCount: record(value?.overrides)
          ? Object.keys(record(value?.overrides)!).length
          : 0,
        issues,
      };
    });
}

function readKeybindings(userDir: string): KeybindingsInventory {
  const path = join(userDir, "keybindings.json");
  if (!existsSync(path)) {
    return { path, exists: false, blockCount: 0, bindingCount: 0, issues: [], content: defaultKeybindings() };
  }
  const content = readFileSync(path, "utf8");
  const validation = validateKeybindings(content);
  return { path, exists: true, content, ...validation };
}

function validateKeybindings(content: string): Omit<KeybindingsInventory, "path" | "exists" | "content"> {
  const parsed = tolerantParseJSON(content);
  const root = record(parsed.value);
  const issues: KeybindingIssue[] = parsed.errors.map(() => ({
    severity: "error",
    message: "Keybindings JSON contains syntax errors.",
  }));
  const blocks = Array.isArray(root?.bindings) ? root.bindings : [];
  if (!Array.isArray(root?.bindings)) {
    issues.push({ severity: "error", message: "Top-level bindings must be an array." });
  }
  let bindingCount = 0;
  const chordPrefixes = new Map<string, string[]>();
  for (const block of blocks) {
    const item = record(block);
    const context = typeof item?.context === "string" ? item.context : undefined;
    const bindings = record(item?.bindings);
    if (!context || !CONTEXTS.has(context)) {
      issues.push({ severity: "error", context, message: `Unknown keybinding context '${context ?? ""}'.` });
    }
    if (!bindings) {
      issues.push({ severity: "error", context, message: "Bindings must be an object." });
      continue;
    }
    for (const [keystroke, action] of Object.entries(bindings)) {
      bindingCount += 1;
      const normalized = keystroke.toLowerCase().trim();
      if (!validKeystroke(normalized)) {
        issues.push({ severity: "error", context, keystroke, message: "Keystroke syntax is not recognized." });
      }
      if (RESERVED.has(normalized)) {
        issues.push({ severity: "error", context, keystroke, message: "This key is reserved and cannot be rebound." });
      }
      if (TERMINAL_CONFLICTS[normalized]) {
        issues.push({ severity: "warning", context, keystroke, message: TERMINAL_CONFLICTS[normalized]! });
      }
      if (normalized.includes("cmd+") || normalized.includes("command+") || normalized.includes("super+")) {
        issues.push({ severity: "warning", context, keystroke, message: "Most terminals do not deliver the Super/Cmd modifier." });
      }
      if (typeof action === "string" && !validAction(action)) {
        issues.push({ severity: "error", context, keystroke, message: `Unknown action '${action}'.` });
      } else if (action !== null && typeof action !== "string") {
        issues.push({ severity: "error", context, keystroke, message: "Binding must be an action string or null." });
      }
      const parts = normalized.split(/\s+/);
      if (parts.length > 1) {
        const family = chordPrefixes.get(parts[0]!) ?? [];
        family.push(`${context}:${keystroke}`);
        chordPrefixes.set(parts[0]!, family);
      }
    }
  }
  for (const [prefix, family] of chordPrefixes) {
    if (family.length > 1) {
      issues.push({
        severity: "warning",
        keystroke: prefix,
        message: `Chord prefix is reserved across ${family.length} bindings and contexts.`,
      });
    }
  }
  return { blockCount: blocks.length, bindingCount, issues };
}

function validateThemeContent(content: string) {
  const parsed = tolerantParseJSON(content);
  const value = record(parsed.value);
  if (parsed.errors.length || !value) throw new Error("Theme must be valid JSON.");
  if (value.base !== undefined && !THEME_BASES.has(String(value.base))) {
    throw new Error("Theme base must be one of Claude's supported base themes.");
  }
  if (value.overrides !== undefined && !record(value.overrides)) {
    throw new Error("Theme overrides must be an object.");
  }
  return content;
}
function validateKeybindingsContent(content: string) {
  const result = validateKeybindings(content);
  const errors = result.issues.filter((issue) => issue.severity === "error");
  if (errors.length) throw new Error(errors[0]!.message);
}
function requiredTheme(input: Parameters<typeof listThemeKeys>[0], id: string) {
  const theme = listThemeKeys(input).themes.find((item) => item.id === id);
  if (!theme?.editable) throw new Error("That theme cannot be edited.");
  return theme;
}
function readLegacyTheme(userDir: string) {
  const path = join(dirname(userDir), ".claude.json");
  if (!existsSync(path)) return undefined;
  const value = record(tolerantParseJSON(readFileSync(path, "utf8")).value);
  return typeof value?.theme === "string" ? value.theme : undefined;
}
function validAction(value: string) {
  if (/^command:[a-zA-Z0-9:_-]+$/.test(value)) return true;
  const [prefix, name, ...rest] = value.split(":");
  return Boolean(prefix && name && rest.length === 0 && ACTION_PREFIXES.has(prefix));
}
function validKeystroke(value: string) {
  return value.split(/\s+/).every((part) =>
    /^(?:(?:ctrl|control|shift|alt|opt|option|meta|cmd|command|super|win)\+)*(?:[a-z0-9_\-[\]\\;=',./`]|escape|esc|enter|return|tab|space|up|down|left|right|backspace|delete|pageup|pagedown|home|end|wheelup|wheeldown)$/.test(part),
  );
}
function defaultKeybindings() {
  return '{\n  "$schema": "https://json.schemastore.org/claude-code-keybindings.json",\n  "bindings": []\n}\n';
}
function validateSlug(value: string) {
  const slug = value.trim();
  if (!/^[a-z0-9][a-z0-9-]*$/.test(slug)) throw new Error("Use a lowercase kebab-case theme slug.");
  return slug;
}
function idFor(path: string) { return createHash("sha256").update(path).digest("hex").slice(0, 24); }
function fingerprint(operation: unknown, diff: unknown) {
  return createHash("sha256").update(JSON.stringify({ operation, diff })).digest("hex");
}
function record(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}
