import { useEffect, useRef, useState } from "react";
import { useModalFocus } from "../../hooks/useModalFocus";

/** Confirmation is reserved for permanent file deletion. Reversible source and skill state
 * changes apply immediately and expose Undo instead of adding a confirmation step. */
export interface CascadeConfirmData {
  kind: "skill-delete" | "command-delete" | "workflow-delete" | "agent-delete";
  itemName: string;
  filePaths: string[];
  onConfirm: () => Promise<void>;
}

export function CascadeConfirmModal({
  data,
  onClose,
}: {
  data: CascadeConfirmData | null;
  onClose: () => void;
}) {
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setSubmitError(null);
  }, [data]);

  useModalFocus({
    open: data !== null,
    dialogRef,
    initialFocusRef: closeButtonRef,
    onClose,
    canClose: !submitting,
  });

  if (!data) return null;

  return (
    <div
      className="fixed inset-0 z-[var(--z-dialog)] flex items-center justify-center bg-black/40 p-4"
      onMouseDown={(event) => {
        if (!submitting && event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="alertdialog"
        tabIndex={-1}
        aria-modal="true"
        aria-labelledby="cascade-confirm-title"
        aria-describedby="cascade-confirm-desc"
        className="max-h-[calc(100vh-32px)] w-[min(440px,calc(100vw-32px))] overflow-y-auto rounded-modal border border-border bg-bg-raised p-5 shadow-[var(--shadow-high)]"
      >
        <h2 id="cascade-confirm-title" className="text-title font-semibold text-text">
          Delete '{data.itemName}'?
        </h2>

        <p id="cascade-confirm-desc" className="mt-2 text-ui text-text-muted">
          This permanently removes {data.filePaths.length} file
          {data.filePaths.length === 1 ? "" : "s"} from disk. This cannot be undone.
        </p>
        <ul className="mt-2 max-h-32 list-inside list-disc overflow-y-auto text-xs text-text-faint">
          {data.filePaths.map((path) => (
            <li key={path} className="truncate font-mono">
              {path}
            </li>
          ))}
        </ul>

        {submitError ? (
          <div className="mt-4 rounded-control border border-border-subtle bg-bg-app px-3 py-2 text-xs text-danger">
            {submitError}
          </div>
        ) : null}

        <div className="mt-4 flex items-center justify-end gap-2">
          <button
            ref={closeButtonRef}
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="touch-control h-8 rounded-control border border-border px-3 text-ui text-text-muted hover:border-border-strong hover:text-text active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-60"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={() => {
              setSubmitError(null);
              setSubmitting(true);
              data
                .onConfirm()
                .then(onClose)
                .catch((error: unknown) => {
                  setSubmitError(error instanceof Error ? error.message : "The change failed.");
                })
                .finally(() => setSubmitting(false));
            }}
            className="touch-control h-8 rounded-control bg-danger/20 px-3 text-ui font-medium text-danger hover:bg-danger/30 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-60"
          >
            {submitting ? "Deleting…" : "Delete"}
          </button>
        </div>
      </div>
    </div>
  );
}
