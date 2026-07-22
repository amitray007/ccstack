import { useEffect, useRef, useState, type ReactNode } from "react";
import { AlertTriangle, Download, PackageX } from "lucide-react";
import { useModalFocus } from "../../hooks/useModalFocus";
import type { PluginOperationPreview } from "../../lib/plugins-api";
import { Chip } from "../skills/Chip";

export interface PluginOperationModalData {
  preview: PluginOperationPreview;
  onConfirm: (keepData: boolean) => Promise<void>;
}

export function PluginOperationModal({
  data,
  onClose,
}: {
  data: PluginOperationModalData | null;
  onClose: () => void;
}) {
  const [keepData, setKeepData] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    setKeepData(data?.preview.keepData ?? true);
    setError(null);
  }, [data]);
  useModalFocus({
    open: data !== null,
    dialogRef,
    initialFocusRef: cancelRef,
    onClose,
    canClose: !submitting,
  });
  if (!data) return null;

  const { preview } = data;
  const uninstalling = preview.action === "uninstall";
  const Icon = uninstalling ? PackageX : Download;
  const title = uninstalling
    ? `Uninstall '${preview.displayName}'?`
    : `Check and update '${preview.displayName}'?`;

  return (
    <div
      className="fixed inset-0 z-[var(--z-dialog)] flex items-center justify-center bg-black/40 p-4"
      onMouseDown={(event) => {
        if (!submitting && event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role={uninstalling ? "alertdialog" : "dialog"}
        tabIndex={-1}
        aria-modal="true"
        aria-labelledby="plugin-operation-title"
        aria-describedby="plugin-operation-description"
        className="max-h-[calc(100vh-32px)] w-[min(480px,calc(100vw-32px))] overflow-y-auto rounded-modal border border-border bg-bg-raised p-5 shadow-[var(--shadow-high)]"
      >
        <div className="flex items-start gap-3">
          <span className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${uninstalling ? "bg-danger/10 text-danger" : "bg-bg-active text-text-muted"}`}>
            <Icon aria-hidden="true" className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <h2 id="plugin-operation-title" className="text-title font-semibold text-text">{title}</h2>
            <p id="plugin-operation-description" className="mt-1 text-ui leading-5 text-text-muted">
              {uninstalling
                ? "Claude will remove this exact installation. This cannot be undone from ccstack."
                : "Claude will check the current marketplace catalog and install a newer release when available."}
            </p>
          </div>
        </div>

        <div className="mt-4 overflow-hidden rounded-control border border-border-subtle bg-bg-app">
          <DetailRow label="Scope"><Chip>{preview.installScope}</Chip></DetailRow>
          <DetailRow label="Current version">
            <span className="font-mono text-[11px] text-text-muted">{preview.version}</span>
          </DetailRow>
          {preview.projectPath ? (
            <DetailRow label="Project">
              <span className="max-w-[280px] break-all text-right font-mono text-[11px] text-text-muted">{preview.projectPath}</span>
            </DetailRow>
          ) : null}
          <DetailRow label="Other installs">
            <span className="text-xs text-text-muted">{preview.otherInstallCount}</span>
          </DetailRow>
        </div>

        {uninstalling ? (
          <label className="mt-3 flex cursor-pointer items-start gap-2.5 rounded-control border border-border-subtle bg-bg-app px-3 py-2.5">
            <input
              type="checkbox"
              checked={keepData}
              disabled={submitting}
              onChange={(event) => setKeepData(event.target.checked)}
              className="mt-0.5 h-3.5 w-3.5 accent-current"
            />
            <span className="min-w-0">
              <span className="block text-xs font-medium text-text">Keep plugin data</span>
              <span className="mt-0.5 block text-[11px] leading-4 text-text-faint">
                {keepData
                  ? "Preserves the plugin's persistent data for a future reinstall."
                  : "Persistent data may be deleted when this is the plugin's final installation."}
              </span>
            </span>
          </label>
        ) : null}

        <div className="mt-3 flex gap-2 rounded-control border border-warn/20 bg-warn/5 px-3 py-2.5">
          <AlertTriangle aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warn" />
          <p className="text-[11px] leading-4 text-text-muted">
            {uninstalling
              ? "Dependencies are not pruned automatically. Running sessions keep their loaded plugin until they end."
              : "Claude has no update preview, so the target version is unknown until this runs. Reload plugins afterward; monitors require a new session."}
          </p>
        </div>

        {error ? <p role="alert" className="mt-3 text-xs leading-5 text-danger">{error}</p> : null}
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
              data.onConfirm(keepData).then(onClose).catch((reason: unknown) => {
                setError(reason instanceof Error ? reason.message : `Could not ${preview.action} this plugin.`);
              }).finally(() => setSubmitting(false));
            }}
            className={uninstalling
              ? "touch-control h-8 rounded-control bg-danger/20 px-3 text-ui font-medium text-danger hover:bg-danger/30 disabled:opacity-60"
              : "touch-control h-8 rounded-control bg-text px-3 text-ui font-medium text-bg-app hover:opacity-90 disabled:opacity-60"}
          >
            {submitting
              ? uninstalling ? "Uninstalling…" : "Checking…"
              : uninstalling ? "Uninstall" : "Check and update"}
          </button>
        </div>
      </div>
    </div>
  );
}

function DetailRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-h-9 items-center justify-between gap-3 border-b border-border-subtle px-3 last:border-b-0">
      <span className="text-xs text-text-faint">{label}</span>
      {children}
    </div>
  );
}
