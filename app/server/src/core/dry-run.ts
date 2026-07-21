import {
  existsSync,
  readFileSync,
  statSync,
  openSync,
  writeSync,
  fsyncSync,
  closeSync,
  renameSync,
  unlinkSync,
  mkdirSync,
} from "node:fs";
import { dirname, join } from "node:path";
import type { Diff, FileDiff } from "./diff";

/**
 * W1 — the dry-run/apply engine. Per plan.md §3 W1 and R5 ("every mutation is dry-run first;
 * the diff is the product, apply is a second explicit act"): this module turns a proposed
 * whole-file content change into a `Diff` (INTERFACES.md's shape, unchanged), and separately
 * applies an approved `Diff` to disk.
 *
 * Deliberately generic over WHOLE FILE CONTENT, not "patch one settings key" — per the owner's
 * scope note during this unit's build: the same apply path must serve both W2's skillOverrides
 * mutation AND a future full-file editor's save action. A settings-key mutation (see
 * skill-overrides.ts) is just ONE caller that computes `before`/`after` text and hands it to
 * this module; this module itself knows nothing about settings.json or skillOverrides.
 *
 * This module never decides WHAT changes — callers compute `after` (e.g. via jsonc-edit.ts's
 * setJSONPath/deleteJSONPath, or a raw editor buffer). This module only knows how to (1) diff
 * two strings into a Diff, and (2) apply a Diff safely: atomic, idempotent, conflict-detecting.
 */

// ---- computeFileDiff — the "dry run" half ----

export interface ComputeFileDiffInput {
  /** Absolute path of the file this diff targets. */
  path: string;
  /** Proposed new content. `undefined` means this diff deletes the file. */
  after: string | undefined;
  /** Human summary for the Diff (e.g. "Enable skill 'review' at Global scope"). */
  summary: string;
}

/**
 * Read the file's CURRENT on-disk content (undefined if it doesn't exist) and pair it with the
 * proposed `after` to build a Diff. This is the only place `before` is read from disk for a
 * dry-run — apply() below re-reads it AGAIN immediately before writing (the concurrency check),
 * deliberately not trusting the `before` captured here to still be current by the time the user
 * approves and applies.
 */
export function computeFileDiff(input: ComputeFileDiffInput): Diff {
  const before = existsSync(input.path) ? readFileSync(input.path, "utf8") : undefined;
  const file: FileDiff = { path: input.path, before, after: input.after };
  return { summary: input.summary, files: [file] };
}

/** Multi-file variant — a single Diff may touch more than one file in later units (e.g. W3's
 * dependency-guard cascades). W2 only ever produces single-file diffs, but the shape supports
 * more without a later widening. */
export function computeMultiFileDiff(
  summary: string,
  proposals: { path: string; after: string | undefined }[],
): Diff {
  const files: FileDiff[] = proposals.map((p) => ({
    path: p.path,
    before: existsSync(p.path) ? readFileSync(p.path, "utf8") : undefined,
    after: p.after,
  }));
  return { summary, files };
}

// ---- apply — the "second, explicit act" ----

export type ApplyResult =
  | { status: "applied"; changedFiles: string[] }
  /** Every file in the diff already matches `after` on disk — applying twice is a no-op, per
   * the idempotency requirement. Not an error; the caller's UI should treat this the same as
   * "applied" (the desired end state holds), just without re-writing anything. */
  | { status: "no-op" }
  /** At least one file changed on disk since the diff was computed (re-read immediately before
   * write does not match the diff's `before`). Refused, not silently overwritten — surfaced as
   * a clear conflict per the unit brief, never a silent clobber. */
  | { status: "conflict"; conflictingFiles: ConflictDetail[] };

export interface ConflictDetail {
  path: string;
  /** What the diff was computed against. */
  expectedBefore: string | undefined;
  /** What is actually on disk right now. */
  actualCurrent: string | undefined;
}

/**
 * Apply a Diff. For EVERY file in the diff:
 *   1. Re-read the file's current content right now (not trusting the Diff's captured
 *      `before`) and compare to `diff.before` for that file. Mismatch => conflict.
 *   2. If current content already equals `after`, this file needs no write (idempotent no-op).
 *   3. Otherwise, atomic write: temp file in the SAME DIRECTORY (guarantees same filesystem, so
 *      rename() is atomic — never a /tmp-then-mv, which is a copy across filesystems), fsync
 *      the temp file's fd before rename, then rename() over the target. A crash between the
 *      temp-file write and the rename leaves the ORIGINAL file completely untouched (rename is
 *      the only step that touches the target path).
 *
 * The whole-diff result is "conflict" if ANY file conflicts (all-or-nothing — we do not
 * partially apply a multi-file diff when part of it is stale), "no-op" if EVERY file already
 * matches `after`, and "applied" otherwise (writing only the files that actually differ).
 */
export function applyDiff(diff: Diff): ApplyResult {
  const conflicts: ConflictDetail[] = [];
  const toWrite: FileDiff[] = [];

  for (const file of diff.files) {
    const actualCurrent = existsSync(file.path) ? readFileSync(file.path, "utf8") : undefined;

    if (actualCurrent === file.after) {
      // Already in the desired end state — nothing to write for this file. Checked BEFORE the
      // conflict comparison on purpose: re-applying an already-applied diff finds
      // actualCurrent === file.after (not === file.before, since the first apply moved disk
      // content from before to after) and must read as idempotent no-op, not as a conflict.
      // This is what makes "apply the same Diff object twice" safe to do naively.
      continue;
    }

    if (actualCurrent !== file.before) {
      conflicts.push({ path: file.path, expectedBefore: file.before, actualCurrent });
      continue;
    }

    toWrite.push(file);
  }

  if (conflicts.length > 0) {
    return { status: "conflict", conflictingFiles: conflicts };
  }

  if (toWrite.length === 0) {
    return { status: "no-op" };
  }

  const changedFiles: string[] = [];
  for (const file of toWrite) {
    writeFileAtomic(file.path, file.after);
    changedFiles.push(file.path);
  }

  return { status: "applied", changedFiles };
}

/**
 * Atomic write (or delete) of a single file. `content === undefined` deletes the file (mirrors
 * FileDiff's own "after: undefined => delete" convention). Same-directory temp file + fsync +
 * rename — never a cross-device /tmp staging file, which would make "rename" a copy+delete and
 * lose the atomicity guarantee entirely.
 */
function writeFileAtomic(path: string, content: string | undefined): void {
  if (content === undefined) {
    // Delete. Best-effort — a concurrent external delete between our existsSync check (in
    // applyDiff) and here would throw ENOENT; treat that as already-deleted (idempotent).
    try {
      unlinkSync(path);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== "ENOENT") throw err;
    }
    return;
  }

  const dir = dirname(path);
  // Create-if-missing (W1/W2 requirement): the target directory (e.g. a scope's .claude/ dir
  // that has never had a settings.json) may not exist yet.
  mkdirSync(dir, { recursive: true });

  const tmpPath = join(dir, `.${basenameOf(path)}.ccstack-tmp-${process.pid}-${Date.now()}`);
  const fd = openSync(tmpPath, "w");
  try {
    writeSync(fd, content);
    fsyncSync(fd); // flush to disk BEFORE rename, so a crash after this point still has a
    // complete, valid temp file on disk — rename() is the only remaining step, and rename is
    // atomic on the same filesystem (never observed as a partial file by a concurrent reader).
  } finally {
    closeSync(fd);
  }

  renameSync(tmpPath, path); // atomic on the same filesystem — the target either has the
  // fully-old or fully-new content at every instant, never a partial write.

  // Best-effort fsync of the containing directory, so the rename's directory-entry update is
  // itself durable across a power loss (not just the file's own data). Not all platforms
  // support this (macOS in particular is inconsistent about directory fsync); failure here is
  // not a correctness issue for the atomicity guarantee itself — rename() already made the
  // content change atomic — only a durability-under-power-loss nicety, so swallow errors.
  try {
    const dirFd = openSync(dir, "r");
    try {
      fsyncSync(dirFd);
    } finally {
      closeSync(dirFd);
    }
  } catch {
    // Not fatal — see comment above.
  }
}

function basenameOf(path: string): string {
  const parts = path.split("/");
  return parts[parts.length - 1] ?? "tmp";
}

/** Exposed for tests that need to assert file mode/stat behaviour without duplicating the
 * atomic-write internals. */
export function statOrUndefined(path: string): ReturnType<typeof statSync> | undefined {
  try {
    return statSync(path);
  } catch {
    return undefined;
  }
}
