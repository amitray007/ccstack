import { useEffect, useRef, useState } from "react";
import { useCreateSkill } from "../../hooks/useSkillCrud";
import { useModalFocus } from "../../hooks/useModalFocus";
import { useAppScope } from "../../contexts/ScopeContext";

/**
 * W4 — the "New skill" flow, replacing the disabled stub (request-scorecard.md #6, the largest
 * genuine gap). Name + description, scaffolds a valid SKILL.md via POST /api/skills, which
 * routes through W1's dry-run/apply engine server-side (skill-crud.ts's computeCreateSkillDiff
 * + applyCreateSkillDiff) — this modal never writes a file itself.
 *
 * Personal/project scope only (plugin skills are never a creation target — there is no such
 * thing as "create a plugin skill" from this screen). The active app scope is the destination,
 * and the modal shows the exact directory before creation.
 */
export function NewSkillModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const { scope } = useAppScope();
  const nameRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const { create, pending, error, clearError } = useCreateSkill();

  useEffect(() => {
    if (open) {
      setName("");
      setDescription("");
      clearError();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useModalFocus({ open, dialogRef, initialFocusRef: nameRef, onClose, canClose: !pending });

  if (!open) return null;

  const trimmedName = name.trim();
  const canSubmit = trimmedName.length > 0 && !pending;

  async function handleSubmit() {
    if (!canSubmit) return;
    try {
      await create(trimmedName, description.trim(), {
        scope: scope.kind,
        projectDir: scope.kind === "project" ? scope.projectDir : undefined,
      });
      onClose();
    } catch {
      // error state is already surfaced via the hook's `error` — stay open so the user can fix
      // the name (e.g. a 409 collision) rather than losing what they typed.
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
        aria-labelledby="new-skill-title"
        className="max-h-[calc(100vh-32px)] w-[min(440px,calc(100vw-32px))] overflow-y-auto rounded-modal border border-border bg-bg-raised p-5 shadow-[var(--shadow-high)]"
      >
        <h2 id="new-skill-title" className="text-title font-semibold text-text">
          New skill
        </h2>

        <div className="mt-3">
          <label className="mb-1 block text-xs text-text-faint" htmlFor="new-skill-name">
            Name — becomes the directory (and invocation name)
          </label>
          <input
            ref={nameRef}
            id="new-skill-name"
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void handleSubmit();
            }}
            placeholder="my-new-skill"
            className="touch-control h-8 w-full rounded-control border border-border bg-bg-app px-2.5 font-mono text-ui text-text placeholder:text-text-faint focus:border-border-strong focus:outline-none"
          />
        </div>

        <div className="mt-3">
          <label className="mb-1 block text-xs text-text-faint" htmlFor="new-skill-description">
            Description — how Claude decides to invoke it
          </label>
          <input
            id="new-skill-description"
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void handleSubmit();
            }}
            placeholder="What this skill does and when to use it"
            className="touch-control h-8 w-full rounded-control border border-border bg-bg-app px-2.5 text-ui text-text placeholder:text-text-faint focus:border-border-strong focus:outline-none"
          />
        </div>

        <div className="mt-3 rounded-control border border-border-subtle bg-bg-app px-3 py-2 text-xs text-text-muted">
          Creating in <b className="font-medium text-text">{scope.kind === "user" ? "Global" : scope.label}</b>
          <span className="mt-0.5 block truncate font-mono text-[11px] text-text-faint">
            {scope.kind === "user"
              ? "~/.claude/skills/"
              : `${scope.projectDir}/.claude/skills/`}
          </span>
        </div>

        {error ? (
          <div className="mt-3 rounded-control border border-border-subtle bg-bg-app px-3 py-2 text-xs text-danger">
            {error}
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
          <button
            type="button"
            disabled={!canSubmit}
            onClick={() => void handleSubmit()}
            className="touch-control h-8 rounded-control bg-primary px-3 text-ui font-medium text-primary-fg active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-60"
          >
            {pending ? "Creating…" : "Create skill"}
          </button>
        </div>
      </div>
    </div>
  );
}
