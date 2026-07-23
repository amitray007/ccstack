import { ArrowLeft, Check, FileDiff } from "lucide-react";
import { buildLineDiff, type DiffLine } from "../../lib/line-diff";
import type { SettingsMutationPreview } from "../../lib/settings-operations-api";

export function SettingsReview<Operation>({ preview, busy, error, onBack, onApply }: {
  preview: SettingsMutationPreview<Operation> & { warnings?: string[] };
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
      {preview.warnings?.map((warning) => <div key={warning}
        className="mt-3 rounded-control border border-warn/30 px-3 py-2.5 text-xs leading-5 text-warn">
        {warning}
      </div>)}
      {preview.diff.files.map((file) => <div key={file.path} className="mt-4 overflow-hidden rounded-panel border border-border-subtle">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 border-b border-border-subtle bg-bg-app px-3 py-2">
          <div className="min-w-0 break-all font-mono text-[11px] text-text-faint">{file.path}</div>
          <div className="flex shrink-0 items-center gap-3 font-mono text-[10px]" aria-label="Diff legend">
            <span className="text-danger">− removed</span>
            <span className="text-ok">+ added</span>
          </div>
        </div>
        <DiffPreview before={file.before} after={file.after} path={file.path} />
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

function DiffPreview({ before, after, path }: { before?: string; after?: string; path: string }) {
  const lines = buildLineDiff(before, after);

  return <div className="max-h-72 overflow-auto" aria-label={`${path} changes`}>
    <div className="min-w-max py-1 font-mono text-[11px] leading-5">
      {lines.map((line, index) => <DiffRow key={`${line.kind}-${index}`} line={line} />)}
    </div>
  </div>;
}

function DiffRow({ line }: { line: DiffLine }) {
  if (line.kind === "separator") {
    return <div className="grid min-w-full grid-cols-[2.5rem_2.5rem_1.5rem_minmax(18rem,1fr)] bg-bg-app text-text-faint">
      <span />
      <span />
      <span className="select-none text-center">·</span>
      <span className="select-none">{line.text}</span>
    </div>;
  }

  const style = line.kind === "removed"
    ? "bg-danger/10 text-danger"
    : line.kind === "added"
      ? "bg-ok/10 text-ok"
      : "text-text-muted";
  const marker = line.kind === "removed" ? "−" : line.kind === "added" ? "+" : " ";

  return <div className={`grid min-w-full grid-cols-[2.5rem_2.5rem_1.5rem_minmax(18rem,1fr)] ${style}`}>
    <span className="select-none border-r border-border-subtle px-2 text-right text-text-faint">
      {line.oldLine ?? ""}
    </span>
    <span className="select-none border-r border-border-subtle px-2 text-right text-text-faint">
      {line.newLine ?? ""}
    </span>
    <span className="select-none text-center" aria-hidden="true">{marker}</span>
    <code className="whitespace-pre pr-3">{line.text || " "}</code>
  </div>;
}
