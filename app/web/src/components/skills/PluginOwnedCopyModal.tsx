import { useEffect, useRef, useState } from "react";
import { CopyPlus, RefreshCcw, Trash2 } from "lucide-react";
import { useModalFocus } from "../../hooks/useModalFocus";
import type {
  PluginOwnedCopyAction,
  PluginOwnedCopyPlan,
} from "../../lib/plugin-owned-copies-api";

export function PluginOwnedCopyModal({
  plan,
  onClose,
  onConfirm,
}: {
  plan: PluginOwnedCopyPlan | null;
  onClose: () => void;
  onConfirm: (plan: PluginOwnedCopyPlan) => Promise<void>;
}) {
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  useEffect(() => setError(null), [plan]);
  useModalFocus({
    open: plan !== null,
    dialogRef,
    initialFocusRef: cancelRef,
    onClose,
    canClose: !submitting,
  });
  if (!plan) return null;

  const copyAction = actionPresentation(plan.action);
  const Icon = copyAction.Icon;
  return (
    <div
      className="fixed inset-0 z-[var(--z-dialog)] flex items-center justify-center bg-black/45 p-4"
      onMouseDown={(event) => {
        if (!submitting && event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role={plan.action === "remove" ? "alertdialog" : "dialog"}
        tabIndex={-1}
        aria-modal="true"
        aria-labelledby="plugin-owned-copy-title"
        className="flex max-h-[min(760px,calc(100vh-32px))] w-[min(620px,calc(100vw-32px))] min-h-0 flex-col overflow-hidden rounded-modal border border-border bg-bg-raised shadow-[var(--shadow-high)]"
      >
        <div className="flex items-start gap-3 border-b border-border-subtle px-5 py-4">
          <span className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${plan.action === "remove" ? "bg-danger/10 text-danger" : "bg-bg-active text-text-muted"}`}>
            <Icon aria-hidden="true" className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <h2 id="plugin-owned-copy-title" className="text-title font-semibold text-text">
              {copyAction.title}
            </h2>
            <p className="mt-1 text-ui leading-5 text-text-muted">{copyAction.description}</p>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          <div className="rounded-control border border-border-subtle bg-bg-app">
            <Detail label="Destination" value={plan.newPath} />
            <Detail label="Owned record" value={plan.recordPath} />
          </div>

          <h3 className="mb-2 mt-4 text-xs font-medium text-text">Reviewed file changes</h3>
          <div className="overflow-hidden rounded-control border border-border-subtle bg-bg-app">
            {plan.changes.map((change) => (
              <div
                key={`${change.area}:${change.path}`}
                className="grid grid-cols-[70px_68px_minmax(0,1fr)] items-start gap-2 border-b border-border-subtle px-3 py-2.5 text-[11px] last:border-b-0"
              >
                <span className="capitalize text-text-faint">{change.area}</span>
                <span className={change.action === "delete" ? "text-danger" : "text-text-muted"}>
                  {change.action}
                </span>
                <span className="min-w-0 break-all font-mono leading-4 text-text-muted">
                  {change.path}
                  {typeof change.bytes === "number" ? (
                    <span className="ml-2 whitespace-nowrap font-sans text-text-faint">
                      {formatBytes(change.bytes)}
                    </span>
                  ) : null}
                </span>
              </div>
            ))}
          </div>

          <p className="mt-3 rounded-control border border-border-subtle bg-bg-app px-3 py-2.5 text-[11px] leading-4 text-text-faint">
            The marketplace cache remains read-only. ccstack writes only the scope-native copy
            and its private upstream baseline used to detect later plugin changes.
          </p>
          {error ? <p role="alert" className="mt-3 text-xs leading-5 text-danger">{error}</p> : null}
        </div>

        <div className="flex flex-none justify-end gap-2 border-t border-border-subtle px-5 py-3">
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
              onConfirm(plan).then(onClose).catch((reason: unknown) => {
                setError(reason instanceof Error ? reason.message : "Could not apply this plugin copy.");
              }).finally(() => setSubmitting(false));
            }}
            className={plan.action === "remove"
              ? "touch-control h-8 rounded-control bg-danger/20 px-3 text-ui font-medium text-danger hover:bg-danger/30 disabled:opacity-60"
              : "touch-control h-8 rounded-control bg-text px-3 text-ui font-medium text-bg-app hover:opacity-90 disabled:opacity-60"}
          >
            {submitting ? "Applying…" : copyAction.confirm}
          </button>
        </div>
      </div>
    </div>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div className="grid min-h-10 grid-cols-[100px_minmax(0,1fr)] gap-3 border-b border-border-subtle px-3 py-2 last:border-b-0">
      <span className="text-xs text-text-faint">{label}</span>
      <span className="min-w-0 break-all text-right font-mono text-[11px] leading-4 text-text-muted">{value}</span>
    </div>
  );
}

function actionPresentation(action: PluginOwnedCopyAction) {
  if (action === "adopt") {
    return {
      Icon: CopyPlus,
      title: "Create an owned copy?",
      description: "Copy this plugin component into the active scope so its content can be edited independently.",
      confirm: "Create owned copy",
    };
  }
  if (action === "reset") {
    return {
      Icon: RefreshCcw,
      title: "Replace with the current plugin version?",
      description: "Review every file that will replace the owned copy, including any local edits.",
      confirm: "Reset from plugin",
    };
  }
  return {
    Icon: Trash2,
    title: "Remove this owned copy?",
    description: "Delete only the ccstack-managed copy and baseline. The plugin installation stays untouched.",
    confirm: "Remove owned copy",
  };
}

function formatBytes(value: number): string {
  if (value < 1024) return `${value} B`;
  return `${(value / 1024).toFixed(value < 10240 ? 1 : 0)} KB`;
}
