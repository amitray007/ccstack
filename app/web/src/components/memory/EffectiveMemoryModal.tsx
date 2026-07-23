import { AlertTriangle, CheckCircle2, ChevronRight, Layers3, X } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { scopeProjectDir, useAppScope } from "../../contexts/ScopeContext";
import { useEffectiveMemory } from "../../hooks/useMemory";
import type { EffectiveMemoryBlock, EffectiveMemoryPreview } from "../../lib/memory-api";
import { MarkdownPreview } from "../skills/MarkdownPreview";

export function EffectiveMemoryModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { scope } = useAppScope();
  const projectDir = scopeProjectDir(scope);
  const [draftDirectory, setDraftDirectory] = useState(".");
  const [directory, setDirectory] = useState(".");
  const preview = useEffectiveMemory(directory, open);
  useEffect(() => {
    setDraftDirectory(".");
    setDirectory(".");
  }, [projectDir, scope.kind]);
  if (!open) return null;
  const data = preview.data;

  return <div className="fixed inset-0 z-[var(--z-dialog)] flex items-center justify-center bg-black/45 p-4">
    <div role="dialog" aria-modal="true" aria-labelledby="effective-memory-title"
      className="flex min-h-0 w-[min(900px,calc(100vw-32px))] flex-col overflow-hidden rounded-modal border border-border bg-bg-raised shadow-[var(--shadow-high)]"
      style={{ maxHeight: "calc(100vh - 32px)" }}>
      <header className="flex min-h-14 items-center gap-3 border-b border-border-subtle px-4">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-control bg-bg-active text-text-muted"><Layers3 size={16} /></span>
        <div className="min-w-0 flex-1">
          <h2 id="effective-memory-title" className="text-ui font-semibold text-text">Effective memory</h2>
          <p className="mt-0.5 truncate text-[11px] text-text-faint">
            Ordered context Claude is expected to load for {data?.directory ?? (scope.kind === "user" ? "Global scope" : projectDir)}.
          </p>
        </div>
        <button type="button" onClick={onClose} aria-label="Close effective memory"
          className="touch-icon-target flex h-7 w-7 items-center justify-center rounded-control text-text-faint hover:bg-bg-hover"><X size={14} /></button>
      </header>

      {scope.kind === "project" ? <form className="flex items-end gap-2 border-b border-border-subtle px-4 py-3"
        onSubmit={(event) => {
          event.preventDefault();
          if (draftDirectory.trim() === directory) void preview.refetch();
          else setDirectory(draftDirectory.trim() || ".");
        }}>
        <label className="min-w-0 flex-1 text-[11px] text-text-faint">
          Directory inside project
          <input value={draftDirectory} onChange={(event) => setDraftDirectory(event.target.value)}
            placeholder="packages/web"
            className="mt-1 h-8 w-full rounded-control border border-border bg-bg-app px-2.5 font-mono text-xs text-text outline-none focus:border-border-strong" />
        </label>
        <button type="submit" className="touch-control h-8 shrink-0 rounded-control border border-border px-3 text-xs text-text-muted hover:bg-bg-hover">
          Inspect
        </button>
      </form> : null}

      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        {preview.isLoading ? <Empty>Assembling memory provenance…</Empty>
          : preview.isError ? <Empty danger>{preview.error instanceof Error ? preview.error.message : "Could not assemble effective memory."}</Empty>
          : data ? <EffectiveMemoryContent preview={data} /> : null}
      </div>
    </div>
  </div>;
}

function EffectiveMemoryContent({ preview }: { preview: EffectiveMemoryPreview }) {
  return <div className="space-y-4">
    <div className="grid grid-cols-3 gap-2 max-[560px]:grid-cols-1">
      <Metric label="Loaded blocks" value={String(preview.startup.length)} />
      <Metric label="Effective bytes" value={formatBytes(preview.totals.bytes)} />
      <Metric label="Estimated tokens" value={`≈${preview.totals.estimatedTokens.toLocaleString()}`} />
    </div>
    <ApprovalNotice preview={preview} />
    <BlockGroup title="Startup context" description="Loaded broadest to most specific in a new Claude session."
      blocks={preview.startup} />
    {preview.onDemand.length ? <BlockGroup title="On-demand rules"
      description="Loaded only when Claude reads a file matching the rule paths."
      blocks={preview.onDemand} /> : null}
    {preview.excluded.length ? <section className="rounded-panel border border-border-subtle bg-bg-app/40 px-3 py-2.5">
      <div className="text-xs font-medium text-text">Excluded instructions · {preview.excluded.length}</div>
      {preview.excluded.map((item) => <div key={item.path} className="mt-1 truncate font-mono text-[11px] text-text-faint" title={`${item.path}\n${item.pattern}`}>
        {item.path} · {item.pattern}
      </div>)}
    </section> : null}
    <div className="space-y-1 border-t border-border-subtle pt-3 text-[11px] leading-4 text-text-faint">
      {preview.assumptions.map((assumption) => <p key={assumption}>{assumption}</p>)}
    </div>
  </div>;
}

function ApprovalNotice({ preview }: { preview: EffectiveMemoryPreview }) {
  const { approval } = preview;
  const blocked = approval.state === "declined" || approval.state === "pending" || approval.state === "unknown";
  const label = approval.state === "approved" ? "External imports approved"
    : approval.state === "declined" ? "External imports declined"
      : approval.state === "pending" ? "External imports await approval"
        : approval.state === "unknown" ? "External import approval is unknown"
          : approval.state === "not-required" ? "No external imports found"
            : "External-import approval applies to projects";
  return <div className={`flex items-start gap-2 rounded-panel border px-3 py-2.5 ${blocked ? "border-warn/35 bg-warn/[0.04]" : "border-border-subtle bg-bg-app/40"}`}>
    {blocked ? <AlertTriangle size={14} className="mt-0.5 shrink-0 text-warn" /> : <CheckCircle2 size={14} className="mt-0.5 shrink-0 text-success" />}
    <div className="min-w-0">
      <div className={`text-xs font-medium ${blocked ? "text-warn" : "text-text"}`}>{label}</div>
      <p className="mt-0.5 text-[11px] leading-4 text-text-faint">
        {blocked
          ? "External @imports stay visible as references but are not included in this effective preview."
          : "Approval is read from Claude project state and is never changed by ccstack."}
        {" "}{approval.source}.
      </p>
    </div>
  </div>;
}

function BlockGroup({ title, description, blocks }: {
  title: string; description: string; blocks: EffectiveMemoryBlock[];
}) {
  return <section>
    <div className="mb-2">
      <h3 className="text-xs font-semibold text-text">{title} · {blocks.length}</h3>
      <p className="mt-0.5 text-[11px] text-text-faint">{description}</p>
    </div>
    {blocks.length ? <div className="overflow-hidden rounded-panel border border-border-subtle">
      {blocks.map((block, index) => <details key={block.id} className="group border-b border-border-subtle bg-bg-app/30 last:border-b-0">
        <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 px-3 hover:bg-bg-hover">
          <span className="w-5 shrink-0 text-right text-[10px] tabular-nums text-text-faint">{index + 1}</span>
          <ChevronRight size={13} className="shrink-0 text-text-faint transition-transform group-open:rotate-90" />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-xs font-medium text-text">{block.label}</span>
            <span className="block truncate font-mono text-[10px] text-text-faint" title={block.path}>{block.path ?? "managed-settings.json · claudeMd"}</span>
          </span>
          <span className="shrink-0 text-[10px] tabular-nums text-text-faint">{formatBytes(block.bytes)} · ≈{block.estimatedTokens} tok</span>
        </summary>
        <div className="border-t border-border-subtle bg-bg-raised">
          {block.conditionalPaths.length ? <div className="border-b border-border-subtle px-4 py-2 text-[11px] text-text-faint">
            Paths: {block.conditionalPaths.join(", ")}
          </div> : null}
          {block.diagnostics.map((diagnostic) => <div key={`${diagnostic.sourcePath}:${diagnostic.raw}:${diagnostic.depth}`}
            className="flex items-start gap-2 border-b border-warn/20 px-4 py-2 text-[11px] leading-4 text-warn">
            <AlertTriangle size={12} className="mt-0.5 shrink-0" />{diagnostic.message}
          </div>)}
          {block.truncated ? <div className="border-b border-warn/20 px-4 py-2 text-[11px] text-warn">
            Auto memory is cut at Claude’s 200-line / 25 KB startup limit.
          </div> : null}
          <MarkdownPreview content={block.content || "_No effective content after processing._"} documentName={block.path ?? block.label} />
        </div>
      </details>)}
    </div> : <Empty>No blocks contribute to this group.</Empty>}
  </section>;
}

function Metric({ label, value }: { label: string; value: string }) {
  return <div className="rounded-panel border border-border-subtle bg-bg-app/40 px-3 py-2">
    <div className="text-[10px] uppercase tracking-[0.09em] text-text-faint">{label}</div>
    <div className="mt-1 text-sm font-medium tabular-nums text-text">{value}</div>
  </div>;
}

function Empty({ children, danger = false }: { children: ReactNode; danger?: boolean }) {
  return <div className={`rounded-panel border border-border-subtle p-8 text-center text-xs ${danger ? "text-danger" : "text-text-faint"}`}>{children}</div>;
}
function formatBytes(bytes: number) {
  return bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`;
}
