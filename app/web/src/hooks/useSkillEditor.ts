import { useCallback, useEffect, useRef, useState } from "react";
import { dryRunSkillContent, applySkillContent, type Diff } from "../lib/skills-api";
import { dryRunCommandContent, applyCommandContent } from "../lib/commands-api";
import { dryRunAgentContent, applyAgentContent } from "../lib/agents-api";
import { applyWorkflowContent, dryRunWorkflowContent } from "../lib/workflows-api";
import { scopeProjectDir, useAppScope } from "../contexts/ScopeContext";

/**
 * W5's save model (docs/research/sidebar-redesign.md "Save model — no Save button either", and
 * D10's editor brief): no modes, no Save button. Edits debounce -> W1's dry-run -> the diff's
 * line-change count becomes the status line's message -> ⌘S applies -> Esc reverts to disk.
 *
 * State machine, one instance per open skill (keyed by surfacePath from the caller so switching
 * skills gets a fresh instance rather than carrying over stale diff/dirty state):
 *   clean            — content === diskContent, no pending diff
 *   dirty-pending     — content changed, debounce timer running, no diff computed yet
 *   dirty-diffed      — debounce fired, dry-run returned a diff with real changes to apply
 *   dirty-noop        — debounce fired, dry-run returned "no-op" (edits cancelled back to
 *                        original bytes, e.g. type-then-undo) — nothing to apply
 *   saving            — ⌘S pressed, apply in flight
 *   error             — dry-run or apply failed (network, conflict, server refusal)
 */
export type EditorStatus = "clean" | "dirty-pending" | "dirty-diffed" | "dirty-noop" | "saving" | "error";

export interface UseSkillEditorResult {
  content: string;
  setContent: (next: string) => void;
  status: EditorStatus;
  /** Number of changed lines in the pending diff (only meaningful in "dirty-diffed"). Computed
   * from the diff's before/after line counts — see `countChangedLines` below. */
  changedLineCount: number;
  errorMessage: string | null;
  /** ⌘S — apply the pending diff. No-ops (returns immediately) if there's nothing to apply. */
  save: () => Promise<void>;
  /** Esc — revert in-memory content back to the last-known disk content, discarding edits. */
  revert: () => void;
  /** True once the diff for the CURRENT content has round-tripped and applied — used to gate
   * the unsaved-changes guard on close/navigate. */
  isDirty: boolean;
}

const DEBOUNCE_MS = 500;

/** A line-level diff count — good enough for the status line's "N lines changed" without
 * pulling in a diff library: split before/after on newlines and count positions that differ,
 * clamped to the longer side so a pure insert/delete still reports every added/removed line. */
function countChangedLines(before: string | undefined, after: string | undefined): number {
  const b = (before ?? "").split("\n");
  const a = (after ?? "").split("\n");
  const max = Math.max(b.length, a.length);
  let changed = 0;
  for (let i = 0; i < max; i++) {
    if (b[i] !== a[i]) changed++;
  }
  return changed;
}

export function useCapabilityEditor(
  kind: "skill" | "command" | "agent" | "workflow",
  surfacePath: string,
  diskContent: string | undefined,
): UseSkillEditorResult {
  const { scope } = useAppScope();
  const projectDir = scopeProjectDir(scope);
  const [content, setContentState] = useState(diskContent ?? "");
  const [status, setStatus] = useState<EditorStatus>("clean");
  const [pendingDiff, setPendingDiff] = useState<Diff | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // The generation counter guards against a slow dry-run response landing AFTER a newer edit
  // (or a newer save) has already superseded it — without this, a stale response could flip
  // status back to "dirty-diffed" with an outdated diff after the user has already moved on.
  const generationRef = useRef(0);
  const diskContentRef = useRef(diskContent);

  // Reset editor state whenever the caller hands us a DIFFERENT skill's disk content (or the
  // first successful load of the current one) — never when the same disk content merely
  // re-renders (e.g. a parent re-fetch that returns identical bytes), which would otherwise
  // clobber in-progress edits.
  useEffect(() => {
    if (diskContent === undefined) return;
    if (diskContentRef.current === diskContent && diskContentRef.current !== undefined) return;
    diskContentRef.current = diskContent;
    setContentState(diskContent);
    setStatus("clean");
    setPendingDiff(null);
    setErrorMessage(null);
  }, [diskContent]);

  const runDryRun = useCallback(
    async (next: string, generation: number) => {
      try {
        const diff = kind === "skill"
          ? await dryRunSkillContent(surfacePath, next, { projectDir })
          : kind === "command"
            ? await dryRunCommandContent(surfacePath, next, projectDir)
            : kind === "agent"
              ? await dryRunAgentContent(surfacePath, next, projectDir)
              : await dryRunWorkflowContent(surfacePath, next, projectDir);
        if (generationRef.current !== generation) return; // superseded — drop this response
        const file = diff.files[0];
        const changed = file ? file.before !== file.after : false;
        if (!changed) {
          setPendingDiff(null);
          setStatus("dirty-noop");
        } else {
          setPendingDiff(diff);
          setStatus("dirty-diffed");
        }
      } catch (err) {
        if (generationRef.current !== generation) return;
        setErrorMessage(err instanceof Error ? err.message : "Could not check what would change.");
        setStatus("error");
      }
    },
    [kind, projectDir, surfacePath],
  );

  const setContent = useCallback(
    (next: string) => {
      setContentState(next);
      setErrorMessage(null);
      generationRef.current += 1;
      const generation = generationRef.current;

      if (next === diskContentRef.current) {
        // Typed back to exactly the original bytes — clean, no dry-run needed.
        if (debounceRef.current) clearTimeout(debounceRef.current);
        setPendingDiff(null);
        setStatus("clean");
        return;
      }

      setStatus("dirty-pending");
      if (debounceRef.current) clearTimeout(debounceRef.current);
      debounceRef.current = setTimeout(() => {
        void runDryRun(next, generation);
      }, DEBOUNCE_MS);
    },
    [runDryRun],
  );

  useEffect(() => {
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, []);

  const save = useCallback(async () => {
    if (status !== "dirty-diffed" || !pendingDiff) return;
    if (debounceRef.current) clearTimeout(debounceRef.current);
    generationRef.current += 1;
    setStatus("saving");
    try {
      const result = kind === "skill"
        ? await applySkillContent(surfacePath, pendingDiff, { projectDir })
        : kind === "command"
          ? await applyCommandContent(surfacePath, pendingDiff, projectDir)
          : kind === "agent"
            ? await applyAgentContent(surfacePath, pendingDiff, projectDir)
            : await applyWorkflowContent(surfacePath, pendingDiff, projectDir);
      if (result.status === "conflict") {
        setErrorMessage(
          "This file changed on disk since you started editing — reload before saving to avoid overwriting the other change.",
        );
        setStatus("error");
        return;
      }
      diskContentRef.current = content;
      setPendingDiff(null);
      setStatus("clean");
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Save failed.");
      setStatus("error");
    }
  }, [status, pendingDiff, kind, surfacePath, content, projectDir]);

  const revert = useCallback(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    generationRef.current += 1;
    setContentState(diskContentRef.current ?? "");
    setPendingDiff(null);
    setErrorMessage(null);
    setStatus("clean");
  }, []);

  const changedLineCount = pendingDiff
    ? countChangedLines(pendingDiff.files[0]?.before, pendingDiff.files[0]?.after)
    : 0;

  return {
    content,
    setContent,
    status,
    changedLineCount,
    errorMessage,
    save,
    revert,
    isDirty: status !== "clean",
  };
}

export function useSkillEditor(surfacePath: string, diskContent: string | undefined): UseSkillEditorResult {
  return useCapabilityEditor("skill", surfacePath, diskContent);
}
