/**
 * Diff / EffectStatus — part of the F5 contract (INTERFACES.md). These types are the shape
 * later units (W1's dry-run/apply engine, the read-path R-units' effect-status chips) build
 * against. F1-F5 is this unit's scope; the ENGINE that produces a Diff or computes an
 * EffectStatus for a live mutation is W1's job, not this one — per the plan, "F1-F5 ONLY".
 * These are the load-bearing shapes, not yet wired to any write path.
 */

/** A single file-level change ccstack proposes. R5: every mutation is dry-run first — this
 * is "the diff [that] is the product" spec §5 describes, before any apply step exists. */
export interface FileDiff {
  path: string;
  /** Byte-exact original content, or undefined if the file does not exist yet (a create). */
  before: string | undefined;
  /** Byte-exact proposed content, or undefined if this diff deletes the file. */
  after: string | undefined;
}

export interface Diff {
  /** Human-readable summary of the whole change (e.g. "Enable skill 'review' at Global scope"). */
  summary: string;
  files: FileDiff[];
}

/**
 * Effect-status vocabulary — DESIGN.md's "effect-status chip": every mutating control must
 * honestly state HOW it takes effect. "instant" / "live" collapse the D4-corrected honesty
 * (hooks and skill edits apply live in 2.1.215, contra spec.md's original assumption);
 * "reload-plugins" and "new-session" are the genuinely deferred cases (workflows,
 * skills-dir-plugin non-skill components, MCP enablement).
 */
export type EffectTiming = "instant" | "live" | "reload-plugins" | "new-session";

export interface EffectStatus {
  timing: EffectTiming;
  /** Human copy for the chip, e.g. "applies live" / "applies on /reload-plugins". */
  label: string;
}
