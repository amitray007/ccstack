import { AlertTriangle, ArrowLeft, Check } from "lucide-react";
import type { McpOperationPreview } from "../../lib/mcp-api";

export function McpOperationReview({
  preview,
  onBack,
  onApply,
  busy,
  owner = "project",
}: {
  preview: McpOperationPreview;
  onBack: () => void;
  onApply: () => void;
  busy: boolean;
  owner?: "project" | "claude";
}) {
  return <div className="min-h-0 flex-1 overflow-y-auto">
    <div className="border-b border-border-subtle bg-bg-raised px-4 py-3">
      <div className="text-xs font-medium text-text">Review MCP change</div>
      <p className="mt-1 text-xs leading-5 text-text-faint">
        {owner === "project"
          ? "The project file remains unchanged until you apply this reviewed operation."
          : "Claude’s private configuration remains unchanged until you apply this reviewed operation."}
      </p>
    </div>
    <div className="space-y-4 px-4 py-4">
      <div className="rounded-panel border border-border-subtle bg-bg-raised p-3">
        <div className="text-xs font-medium text-text">{preview.summary}</div>
        <div className="mt-3 space-y-2">
          {preview.changes.length ? preview.changes.map((change) => <div key={change} className="flex items-center gap-2 text-xs text-text-muted">
            <span className="flex h-4 w-4 items-center justify-center rounded-full bg-ok/10 text-ok"><Check size={11} /></span>
            {change}
          </div>) : <div className="text-xs text-text-faint">No effective field changes.</div>}
        </div>
      </div>
      {preview.warnings.map((warning) => <div key={warning}
        className="flex items-start gap-2 rounded-control border border-warn/30 bg-warn/5 px-3 py-2 text-xs leading-5 text-warn">
        <AlertTriangle size={14} className="mt-0.5 shrink-0" /><span>{warning}</span>
      </div>)}
      <div className="rounded-control border border-border-subtle px-3 py-2 text-xs leading-5 text-text-faint">
        Takes effect in a <b className="font-medium text-text-muted">new Claude session</b>.
      </div>
    </div>
    <div className="sticky bottom-0 flex items-center justify-between gap-2.5 border-t border-border-subtle bg-bg-app px-5 py-4">
      <button type="button" onClick={onBack} disabled={busy}
        className="touch-control flex h-9 min-w-20 items-center justify-center gap-1.5 rounded-control border border-border px-3.5 text-xs text-text-muted transition-transform duration-150 hover:bg-bg-hover active:scale-[0.97] disabled:opacity-50">
        <ArrowLeft size={13} /> Back
      </button>
      <button type="button" onClick={onApply} disabled={busy || preview.changes.length === 0}
        className="touch-control h-9 min-w-28 rounded-control bg-text px-4 text-xs font-medium text-bg-app transition-transform duration-150 active:scale-[0.97] disabled:opacity-50">
        {busy ? "Applying…" : "Apply change"}
      </button>
    </div>
  </div>;
}
