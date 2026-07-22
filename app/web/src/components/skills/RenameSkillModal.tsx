import { useEffect, useRef, useState } from "react";
import { useRenameSkill } from "../../hooks/useSkillCrud";
import type { RenameDryRunResult } from "../../lib/skills-api";
import { useModalFocus } from "../../hooks/useModalFocus";

/**
 * W4 — rename: directory rename + frontmatter `name` if present (skill-crud.ts's
 * rewriteFrontmatterName). Warns if the skill has a skillOverrides entry keyed by the OLD
 * name, since that key would be silently orphaned (the unit brief's explicit requirement) —
 * the warning is computed server-side (hasOrphanableOverride) and surfaced here BEFORE the
 * user commits, not after.
 */
export function RenameSkillModal({
  open,
  onClose,
  surfacePath,
  currentName,
}: {
  open: boolean;
  onClose: () => void;
  surfacePath: string | null;
  currentName: string;
}) {
  const [newName, setNewName] = useState(currentName);
  const [dryRunResult, setDryRunResult] = useState<RenameDryRunResult | null>(null);
  const [dryRunError, setDryRunError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const { dryRun, apply, pending, error, clearError } = useRenameSkill();

  useEffect(() => {
    if (open) {
      setNewName(currentName);
      setDryRunResult(null);
      setDryRunError(null);
      clearError();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, currentName]);

  useModalFocus({ open, dialogRef, initialFocusRef: nameRef, onClose, canClose: !pending });

  useEffect(() => {
    if (open) requestAnimationFrame(() => nameRef.current?.select());
  }, [open]);

  if (!open || !surfacePath) return null;

  const trimmed = newName.trim();
  const unchanged = trimmed === currentName;

  async function handleCheck() {
    if (!surfacePath || unchanged || trimmed.length === 0) return;
    setChecking(true);
    setDryRunError(null);
    try {
      const result = await dryRun(surfacePath, trimmed);
      setDryRunResult(result);
    } catch (err) {
      setDryRunError(err instanceof Error ? err.message : "Could not check this name.");
    } finally {
      setChecking(false);
    }
  }

  async function handleConfirm() {
    if (!surfacePath || !dryRunResult) return;
    try {
      await apply(surfacePath, dryRunResult.diff);
      onClose();
    } catch {
      // error surfaced via the hook
    }
  }

  return (
    <div
      className="fixed inset-0 z-[var(--z-dialog)] flex items-center justify-center bg-black/40 p-4"
      onMouseDown={(e) => {
        if (!pending && e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        tabIndex={-1}
        aria-modal="true"
        aria-labelledby="rename-skill-title"
        className="max-h-[calc(100vh-32px)] w-[min(440px,calc(100vw-32px))] overflow-y-auto rounded-modal border border-border bg-bg-raised p-5 shadow-[var(--shadow-high)]"
      >
        <h2 id="rename-skill-title" className="text-title font-semibold text-text">
          Rename &apos;{currentName}&apos;
        </h2>

        <div className="mt-3">
          <label className="mb-1 block text-xs text-text-faint" htmlFor="rename-skill-name">
            New name
          </label>
          <input
            ref={nameRef}
            id="rename-skill-name"
            type="text"
            value={newName}
            onChange={(e) => {
              setNewName(e.target.value);
              setDryRunResult(null);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                if (dryRunResult) void handleConfirm();
                else void handleCheck();
              }
            }}
            className="touch-control h-8 w-full rounded-control border border-border bg-bg-app px-2.5 font-mono text-ui text-text focus:border-border-strong focus:outline-none"
          />
        </div>

        {dryRunResult?.wouldOrphanOverride ? (
          <div className="mt-3 rounded-control border border-border-subtle bg-bg-app px-3 py-2 text-xs text-warn">
            An existing <span className="font-mono">skillOverrides</span> entry is keyed by
            &apos;{currentName}&apos; — renaming will orphan it (it will keep applying to a name
            nothing invokes anymore). You may want to remove or re-set the override afterward.
          </div>
        ) : null}

        {(dryRunError ?? error) ? (
          <div className="mt-3 rounded-control border border-border-subtle bg-bg-app px-3 py-2 text-xs text-danger">
            {dryRunError ?? error}
          </div>
        ) : null}

        <div className="mt-4 flex items-center justify-end gap-2">
          <button
            type="button"
            disabled={pending}
            onClick={onClose}
            className="touch-control h-8 rounded-control border border-border px-3 text-ui text-text-muted hover:border-border-strong hover:text-text active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-60"
          >
            Cancel
          </button>
          {dryRunResult ? (
            <button
              type="button"
              disabled={pending}
              onClick={() => void handleConfirm()}
              className="touch-control h-8 rounded-control bg-primary px-3 text-ui font-medium text-primary-fg active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {pending ? "Renaming…" : "Confirm rename"}
            </button>
          ) : (
            <button
              type="button"
              disabled={unchanged || trimmed.length === 0 || checking}
              onClick={() => void handleCheck()}
              className="touch-control h-8 rounded-control bg-primary px-3 text-ui font-medium text-primary-fg active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {checking ? "Checking…" : "Check"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
