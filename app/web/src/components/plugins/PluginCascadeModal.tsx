import { useEffect, useRef, useState } from "react";
import { AlertTriangle } from "lucide-react";
import { useModalFocus } from "../../hooks/useModalFocus";
import type { PluginListItem } from "../../lib/plugins-api";

export interface PluginCascadeData {
  item: PluginListItem;
  closure: string[];
  onConfirm: () => Promise<void>;
}

export function PluginCascadeModal({
  data,
  onClose,
}: {
  data: PluginCascadeData | null;
  onClose: () => void;
}) {
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);

  useEffect(() => setError(null), [data]);
  useModalFocus({
    open: data !== null,
    dialogRef,
    initialFocusRef: cancelRef,
    onClose,
    canClose: !submitting,
  });
  if (!data) return null;

  const dependents = data.closure.filter((id) => id !== data.item.id);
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
        aria-labelledby="plugin-cascade-title"
        aria-describedby="plugin-cascade-description"
        className="w-[min(460px,calc(100vw-32px))] rounded-modal border border-border bg-bg-raised p-5 shadow-[var(--shadow-high)]"
      >
        <div className="flex items-start gap-3">
          <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-warn/10 text-warn">
            <AlertTriangle aria-hidden="true" className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <h2 id="plugin-cascade-title" className="text-title font-semibold text-text">
              Disable dependent plugins too?
            </h2>
            <p id="plugin-cascade-description" className="mt-1 text-ui leading-5 text-text-muted">
              {data.item.displayName} is required by {dependents.length} enabled plugin{dependents.length === 1 ? "" : "s"}.
              Disabling it alone would leave those plugins broken at the next session.
            </p>
          </div>
        </div>

        <ol className="mt-4 overflow-hidden rounded-control border border-border-subtle bg-bg-app">
          {data.closure.map((id, index) => (
            <li key={id} className="flex min-h-9 items-center gap-2 border-b border-border-subtle px-3 last:border-b-0">
              <span className="w-5 shrink-0 text-xs tabular-nums text-text-faint">{index + 1}</span>
              <span className="min-w-0 truncate font-mono text-xs text-text-muted">{id}</span>
            </li>
          ))}
        </ol>
        <p className="mt-2 text-xs leading-5 text-text-faint">
          The order above disables dependents first, then the plugin you selected. One reviewed settings diff covers the complete change.
        </p>

        {error ? <p role="alert" className="mt-3 text-xs text-danger">{error}</p> : null}
        <div className="mt-4 flex justify-end gap-2">
          <button
            ref={cancelRef}
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="touch-control h-8 rounded-control border border-border px-3 text-ui text-text-muted hover:border-border-strong hover:text-text disabled:opacity-60"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={() => {
              setSubmitting(true);
              setError(null);
              data.onConfirm().then(onClose).catch((reason: unknown) => {
                setError(reason instanceof Error ? reason.message : "Could not disable the plugin group.");
              }).finally(() => setSubmitting(false));
            }}
            className="touch-control h-8 rounded-control bg-danger/20 px-3 text-ui font-medium text-danger hover:bg-danger/30 disabled:opacity-60"
          >
            {submitting ? "Disabling…" : `Disable ${data.closure.length} plugins`}
          </button>
        </div>
      </div>
    </div>
  );
}
