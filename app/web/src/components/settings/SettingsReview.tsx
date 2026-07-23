import { ArrowLeft, Check, FileDiff } from "lucide-react";
import type { SettingsMutationPreview } from "../../lib/settings-operations-api";

export function SettingsReview<Operation>({ preview, busy, error, onBack, onApply }: {
  preview: SettingsMutationPreview<Operation>;
  busy: boolean;
  error: string | null;
  onBack: () => void;
  onApply: () => void;
}) {
  return <div className="min-h-0 flex flex-1 flex-col">
    <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
      <div className="rounded-panel border border-border-subtle bg-bg-app px-3.5 py-3">
        <div className="flex items-start gap-2.5">
          <FileDiff size={15} className="mt-0.5 shrink-0 text-text-faint" />
          <div className="min-w-0">
            <div className="text-xs font-medium text-text">{preview.diff.summary}</div>
            <div className="mt-1 break-all font-mono text-[11px] leading-4 text-text-faint">{preview.filePath}</div>
          </div>
        </div>
      </div>
      {preview.diff.files.map((file) => <div key={file.path} className="mt-4 overflow-hidden rounded-panel border border-border-subtle">
        <div className="border-b border-border-subtle bg-bg-app px-3 py-2 font-mono text-[11px] text-text-faint">{file.path}</div>
        <div className="grid grid-cols-2 max-[640px]:grid-cols-1">
          <PreviewPane label="Before" value={file.before ?? "File does not exist"} />
          <PreviewPane label="After" value={file.after ?? "File will be removed"} after />
        </div>
      </div>)}
      {error ? <p role="alert" className="mt-3 text-xs leading-5 text-danger">{error}</p> : null}
    </div>
    <div className="flex flex-none items-center justify-between gap-2 border-t border-border-subtle px-5 py-3">
      <button type="button" disabled={busy} onClick={onBack}
        className="touch-control flex h-9 items-center gap-1.5 rounded-control border border-border px-3.5 text-ui text-text-muted hover:border-border-strong hover:text-text active:scale-[0.97] disabled:opacity-60">
        <ArrowLeft size={14} /> Back
      </button>
      <button type="button" disabled={busy} onClick={onApply}
        className="touch-control flex h-9 items-center gap-1.5 rounded-control bg-primary px-3.5 text-ui font-medium text-primary-fg active:scale-[0.97] disabled:opacity-60">
        <Check size={14} /> {busy ? "Applying…" : "Apply change"}
      </button>
    </div>
  </div>;
}

function PreviewPane({ label, value, after = false }: { label: string; value: string; after?: boolean }) {
  return <div className={`min-w-0 ${after ? "border-l border-border-subtle max-[640px]:border-l-0 max-[640px]:border-t" : ""}`}>
    <div className="border-b border-border-subtle px-3 py-1.5 text-[10px] font-medium uppercase tracking-[0.12em] text-text-faint">{label}</div>
    <pre className="max-h-64 overflow-auto whitespace-pre p-3 font-mono text-[11px] leading-5 text-text-muted">{value}</pre>
  </div>;
}
