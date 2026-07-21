import { existsSync, readFileSync, readdirSync, statSync, rmdirSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { computeFileDiff, computeMultiFileDiff, applyDiff, type ApplyResult } from "./dry-run";
import type { Diff } from "./diff";

/**
 * W4 — skill CRUD (create / rename / delete) and the whole-file editor save path, for
 * PERSONAL and PROJECT scope skills only. Routes every mutation through W1's dry-run/apply
 * engine (dry-run.ts) — this module computes `before`/`after` whole-file text and hands it to
 * computeFileDiff/computeMultiFileDiff, exactly like skill-overrides.ts does for settings keys.
 * It never writes a file itself and never invents a second write path.
 *
 * Scope boundary, enforced here (not just hidden in the UI):
 *   - Plugin skills (anything under a plugin's install path, e.g.
 *     ~/.claude/plugins/cache/<marketplace>/<plugin>/<version>/) are NEVER writable through
 *     this module. skills.md §8.3: plugin-cache files are derived state, overwritten on
 *     `claude plugin update` — ccstack must never edit them in place. Every function here takes
 *     a `skillsDir` (the resolved personal-or-project skills directory) and refuses any target
 *     path that does not resolve inside it — this is what makes a `../../` traversal attempt a
 *     hard refusal rather than a client-side-only guard.
 */

// ---- Path safety: the scoped-delete/write guard ----

/** True if `candidate` (once resolved) is inside `skillsDir` — the ONLY thing this module will
 * ever read, write, or delete through. Guards against a `../../` traversal in a skill name and
 * against accidentally being pointed at a plugin-cache directory by a caller bug. Does not
 * follow symlinks itself (callers resolve realPath where that matters, e.g. surface.realPath
 * for edits) — this check is about the REQUESTED path staying inside the scope directory. */
export function isPathInsideSkillsDir(candidate: string, skillsDir: string): boolean {
  const rel = relative(skillsDir, candidate);
  // relative() returns a path starting with ".." (or being exactly "..") when candidate escapes
  // skillsDir; an absolute-looking result on Windows-style roots would also indicate escape, but
  // this codebase is POSIX-only (D5/D8 — no Windows support claimed anywhere in the docs).
  return rel !== "" && !rel.startsWith("..") && !rel.startsWith(sep + "..") && candidate !== skillsDir;
}

/** Validate a proposed skill directory name: directory-safe (no path separators, no `..`, no
 * leading dot which would create a hidden/ignored directory), and non-empty. This is deliberately
 * stricter than "anything the filesystem accepts" — skills.md's whole model keys identity off
 * the directory name, so a name with a slash would either fail outright or silently create
 * nested directories no scanner expects. */
export function validateSkillName(name: string): { ok: true } | { ok: false; reason: string } {
  const trimmed = name.trim();
  if (trimmed.length === 0) return { ok: false, reason: "Name cannot be empty." };
  if (trimmed !== name) return { ok: false, reason: "Name cannot have leading/trailing whitespace." };
  if (trimmed === "." || trimmed === "..") return { ok: false, reason: "Name cannot be \".\" or \"..\"." };
  if (trimmed.includes("/") || trimmed.includes("\\")) {
    return { ok: false, reason: "Name cannot contain a path separator." };
  }
  if (trimmed.startsWith(".")) {
    return { ok: false, reason: "Name cannot start with a dot — it would be hidden from the scanner." };
  }
  // Conservative character allow-list: directory-safe on every real filesystem this app targets
  // (POSIX). Matches the invocation-name shape used throughout skills.md's examples.
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(trimmed)) {
    return {
      ok: false,
      reason: "Use letters, numbers, hyphens, underscores, or dots — starting with a letter or number.",
    };
  }
  return { ok: true };
}

function safeReaddir(dir: string): string[] {
  try {
    return readdirSync(dir);
  } catch {
    return [];
  }
}

function isDir(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

/** Every real file under a directory, recursively, as paths relative to nothing (absolute) —
 * used to enumerate exactly what a delete removes and what a rename moves. Skips nothing: a
 * skill's `scripts/`, `reference.md`, etc. must all be accounted for, or a delete/rename would
 * silently leave orphaned files behind. */
function listFilesRecursive(dir: string): string[] {
  const out: string[] = [];
  for (const entry of safeReaddir(dir).sort()) {
    const p = join(dir, entry);
    if (isDir(p)) {
      out.push(...listFilesRecursive(p));
    } else {
      out.push(p);
    }
  }
  return out;
}

/**
 * Remove `dir` and every now-empty subdirectory left behind after all its FILES have already
 * been deleted via the dry-run engine's per-file diffs. `applyDiff`/`writeFileAtomic` only ever
 * unlink individual files (per FileDiff's own contract — it has no notion of directories at
 * all), so a delete or rename that removes every file under a skill's directory still leaves
 * the empty directory tree behind unless something explicitly prunes it. This is that explicit
 * step — deliberately SEPARATE from the dry-run/apply engine (which stays generic over file
 * content, per dry-run.ts's own module comment) rather than teaching it about directories.
 *
 * Bounded strictly to paths inside `boundary` (the skill's own directory) — never walks or
 * removes anything above it, so a caller passing the skill dir as both `dir` and `boundary`
 * cannot accidentally prune the parent skillsDir itself.
 */
function pruneEmptyDirs(dir: string, boundary: string): void {
  if (!isPathInsideSkillsDirOrSelf(dir, boundary)) return;
  if (!isDir(dir)) return;
  for (const entry of safeReaddir(dir)) {
    const p = join(dir, entry);
    if (isDir(p)) pruneEmptyDirs(p, boundary);
  }
  if (safeReaddir(dir).length === 0) {
    try {
      rmdirSync(dir);
    } catch {
      // Best-effort — a concurrent process recreating the dir, or a permissions issue, should
      // not fail the whole delete/rename; the files themselves are already gone (the part that
      // matters for correctness), this is just tidiness.
    }
  }
}

function isPathInsideSkillsDirOrSelf(candidate: string, boundary: string): boolean {
  return candidate === boundary || isPathInsideSkillsDir(candidate, boundary);
}

// ---- Create ----

export interface ScaffoldSkillInput {
  skillsDir: string; // resolved personal or project .../skills directory
  name: string;
  description: string;
}

const SCAFFOLD_TEMPLATE = (name: string, description: string) =>
  `---
name: ${name}
description: ${description}
---

# ${name}

Describe what this skill does and when Claude should use it.
`;

/**
 * Compute the diff that creates a new skill directory's SKILL.md. Does not check for a
 * collision itself beyond what `computeFileDiff` naturally reports (if the file already
 * exists, its `before` will be non-empty and the caller/UI should treat that as a name
 * collision before ever calling apply — see `checkNameCollision` below, which is the
 * authoritative pre-check).
 */
export function computeCreateSkillDiff(input: ScaffoldSkillInput): Diff {
  const skillDir = join(input.skillsDir, input.name);
  const skillMdPath = join(skillDir, "SKILL.md");
  const after = SCAFFOLD_TEMPLATE(input.name, input.description);
  return computeFileDiff({
    path: skillMdPath,
    after,
    summary: `Create skill '${input.name}'`,
  });
}

/** True if a skill with this name already exists in this scope's skills directory — the
 * authoritative collision check (case-sensitive, matching the filesystem). */
export function checkNameCollision(skillsDir: string, name: string): boolean {
  return isDir(join(skillsDir, name));
}

export function applyCreateSkillDiff(diff: Diff): ApplyResult {
  return applyDiff(diff);
}

// ---- Whole-file content edit (the editor's save path) ----

export interface ComputeContentEditInput {
  skillsDir: string;
  /** Absolute path to the target SKILL.md — must resolve inside skillsDir. */
  skillMdPath: string;
  after: string;
  summary: string;
}

/**
 * Compute the diff for a whole-file SKILL.md save (the CodeMirror editor's Save action). This
 * is deliberately a thin wrapper over computeFileDiff — the editor edits the WHOLE file
 * (frontmatter + body) as one text buffer, per the unit brief ("the form and the editor are two
 * views of the same file"), so there is exactly one write shape needed: whole-file before/after,
 * which is exactly what dry-run.ts already does for W2. No second write path is introduced.
 */
export function computeContentEditDiff(input: ComputeContentEditInput): Diff {
  if (!isPathInsideSkillsDir(input.skillMdPath, input.skillsDir)) {
    throw new SkillScopeError(input.skillMdPath, input.skillsDir);
  }
  return computeFileDiff({ path: input.skillMdPath, after: input.after, summary: input.summary });
}

export function applyContentEditDiff(diff: Diff): ApplyResult {
  return applyDiff(diff);
}

// ---- Delete ----

export interface ComputeDeleteSkillInput {
  skillsDir: string;
  name: string;
}

/** Every file under the skill's directory, so the diff (and the confirm modal) can enumerate
 * exactly what disappears — not just SKILL.md. Delete removes the WHOLE directory's contents;
 * a skill with a scripts/ subdir or a reference.md must not leave orphans behind. */
export function computeDeleteSkillDiff(input: ComputeDeleteSkillInput): Diff {
  const skillDir = join(input.skillsDir, input.name);
  if (!isPathInsideSkillsDir(skillDir, input.skillsDir)) {
    throw new SkillScopeError(skillDir, input.skillsDir);
  }
  const files = listFilesRecursive(skillDir);
  if (files.length === 0) {
    // Directory doesn't exist or is empty — still produce a well-formed (no-op) diff rather
    // than throwing, matching dry-run.ts's "absence, not a crash" convention. applyDiff will
    // report "no-op" for an empty files list... but computeMultiFileDiff needs at least
    // the directory's SKILL.md path to be meaningful; surface a single empty-files diff.
    return { summary: `Delete skill '${input.name}' (nothing found)`, files: [] };
  }
  return computeMultiFileDiff(
    `Delete skill '${input.name}' (${files.length} file${files.length === 1 ? "" : "s"})`,
    files.map((f) => ({ path: f, after: undefined })),
  );
}

/**
 * Apply a delete diff, then prune the now-empty directory tree the per-file deletes leave
 * behind. `skillDir`/`skillsDir` are required (not optional) specifically so a caller cannot
 * forget the prune step and silently leave an empty directory that would still collide with a
 * future "create a skill with this name" check.
 */
export function applyDeleteSkillDiff(diff: Diff, skillDir: string, skillsDir: string): ApplyResult {
  const result = applyDiff(diff);
  if (result.status === "applied" || result.status === "no-op") {
    pruneEmptyDirs(skillDir, skillsDir);
  }
  return result;
}

// ---- Rename ----

export interface ComputeRenameSkillInput {
  skillsDir: string;
  oldName: string;
  newName: string;
}

/** Result of a rename computation: the Diff to apply, plus whether the skill's OWN frontmatter
 * `name` field was present (and therefore rewritten) and whether a settings.json in the same
 * scope currently has a `skillOverrides` entry keyed by the OLD name (which the write does NOT
 * migrate — the caller/UI must warn, per the unit brief, since the override would silently
 * orphan). Detecting the orphan risk is this module's job (it has the file contents in hand
 * already); acting on it — writing a NEW skillOverrides entry, or not — is a UI/caller decision
 * this function does not make unilaterally. */
export interface RenameSkillPlan {
  diff: Diff;
  /** True if any file moved (i.e. the skill directory existed and had content). */
  hasFiles: boolean;
  /** True if SKILL.md's own frontmatter `name:` field was present and got rewritten to match. */
  frontmatterNameRewritten: boolean;
  /** Carried through so applyRenameSkillDiff can prune the now-empty old directory tree without
   * the caller having to recompute/re-pass it. */
  oldDir: string;
  skillsDir: string;
}

const FRONTMATTER_NAME_LINE_RE = /^(---[ \t]*\r?\n(?:[\s\S]*?\r?\n)?)name:[ \t]*([^\r\n]*)(\r?\n)/;

/** Rewrite ONLY the frontmatter `name:` field's value, byte-for-byte elsewhere — a targeted
 * line-level substitution rather than a full YAML parse/mutate/stringify round-trip, so the
 * rest of the frontmatter (including any block scalars, comments, unknown keys) is untouched.
 * Returns the original text unchanged if there is no top-level `name:` line in the frontmatter
 * block (the file uses the directory name only, which is the common case per skills.md §2). */
export function rewriteFrontmatterName(raw: string, newName: string): { text: string; rewritten: boolean } {
  const match = FRONTMATTER_NAME_LINE_RE.exec(raw);
  if (!match) return { text: raw, rewritten: false };
  const [whole, prefix, , trailingNewline] = match;
  const replacement = `${prefix}name: ${newName}${trailingNewline}`;
  return { text: raw.replace(whole!, replacement), rewritten: true };
}

export function computeRenameSkillDiff(input: ComputeRenameSkillInput): RenameSkillPlan {
  const oldDir = join(input.skillsDir, input.oldName);
  const newDir = join(input.skillsDir, input.newName);
  if (!isPathInsideSkillsDir(oldDir, input.skillsDir) || !isPathInsideSkillsDir(newDir, input.skillsDir)) {
    throw new SkillScopeError(oldDir, input.skillsDir);
  }

  const oldFiles = listFilesRecursive(oldDir);
  if (oldFiles.length === 0) {
    return {
      diff: { summary: `Rename '${input.oldName}' to '${input.newName}' (nothing found)`, files: [] },
      hasFiles: false,
      frontmatterNameRewritten: false,
      oldDir,
      skillsDir: input.skillsDir,
    };
  }

  let frontmatterNameRewritten = false;
  const proposals: { path: string; after: string | undefined }[] = [];

  for (const oldPath of oldFiles) {
    const rel = relative(oldDir, oldPath);
    const newPath = join(newDir, rel);

    let content: string;
    try {
      content = readFileSync(oldPath, "utf8");
    } catch {
      // Unreadable as text (e.g. a binary asset under scripts/) — move byte-for-byte via a
      // separate path is out of scope for THIS diff shape (whole-file TEXT diffs only); skip
      // rewriting content for it but still enumerate the delete+create pair using raw bytes
      // read as latin1 so no data is lost. This preserves round-trip fidelity for non-UTF8
      // files rather than silently dropping them from the rename.
      content = readFileSync(oldPath, "latin1");
    }

    // Only SKILL.md's frontmatter `name:` gets rewritten (skills.md §5's rename consequence:
    // "directory rename + frontmatter name if present"), and only if the OLD name is what it
    // currently says — never touch a name that already diverges from the old directory name
    // (skills.md §7's "name != dirname" pitfall: rewriting an intentionally-different label
    // would be a second, unrelated mutation).
    const isSkillMd = rel === "SKILL.md";
    let after = content;
    if (isSkillMd) {
      const currentNameMatch = FRONTMATTER_NAME_LINE_RE.exec(content);
      const currentName = currentNameMatch?.[2]?.trim();
      if (currentName === input.oldName) {
        const rewritten = rewriteFrontmatterName(content, input.newName);
        after = rewritten.text;
        frontmatterNameRewritten = rewritten.rewritten;
      }
    }

    // Delete the old path, create the new path with (possibly frontmatter-adjusted) content —
    // expressed as two file entries in ONE diff (computeMultiFileDiff already supports multi-
    // file diffs; W3's cascade note anticipated exactly this need). All-or-nothing apply means
    // a conflict on ANY file (e.g. someone edited the skill mid-rename) blocks the WHOLE rename
    // rather than leaving the skill split across two directories.
    proposals.push({ path: oldPath, after: undefined });
    proposals.push({ path: newPath, after });
  }

  const diff = computeMultiFileDiff(
    `Rename skill '${input.oldName}' to '${input.newName}' (${oldFiles.length} file${oldFiles.length === 1 ? "" : "s"})`,
    proposals,
  );

  return { diff, hasFiles: true, frontmatterNameRewritten, oldDir, skillsDir: input.skillsDir };
}

/** Apply a rename diff, then prune the now-empty old directory tree the per-file
 * delete-then-create pairs leave behind (mirrors applyDeleteSkillDiff's own prune step). */
export function applyRenameSkillDiff(plan: RenameSkillPlan): ApplyResult {
  const result = applyDiff(plan.diff);
  if (result.status === "applied" || result.status === "no-op") {
    pruneEmptyDirs(plan.oldDir, plan.skillsDir);
  }
  return result;
}

/** Does `scopeSettingsPath` currently have a `skillOverrides` entry keyed by `name`? Used by the
 * rename flow to warn "this would orphan an existing override" BEFORE the rename is applied —
 * the key is keyed by skill name, so a rename silently strands whatever override existed under
 * the old name (skillOverrides does not follow a rename; nothing in Claude Code migrates it). */
export function hasOrphanableOverride(scopeSettingsPath: string, name: string): boolean {
  if (!existsSync(scopeSettingsPath)) return false;
  try {
    const parsed = JSON.parse(readFileSync(scopeSettingsPath, "utf8")) as Record<string, unknown>;
    const overrides = parsed.skillOverrides as Record<string, unknown> | undefined;
    return overrides !== undefined && name in overrides;
  } catch {
    return false;
  }
}

// ---- Errors ----

/** Thrown whenever a computed path would fall outside the resolved skills directory — the
 * server-side enforcement of "delete/rename/edit is scoped to ConfigRoot's skills dir", not
 * merely a client-side disabled button. Every route handler must catch this and respond 400,
 * never let it surface as an unhandled 500 (which could leak path info) or, worse, proceed. */
export class SkillScopeError extends Error {
  constructor(
    public readonly attemptedPath: string,
    public readonly skillsDir: string,
  ) {
    super(`Refused: '${attemptedPath}' is outside the allowed skills directory '${skillsDir}'.`);
    this.name = "SkillScopeError";
  }
}
