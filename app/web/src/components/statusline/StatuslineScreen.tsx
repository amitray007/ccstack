import { useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, ChevronDown, Gauge, Pencil, Terminal, Trash2 } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { scopeProjectDir, useAppScope } from "../../contexts/ScopeContext";
import { useModalFocus } from "../../hooks/useModalFocus";
import { useStatusline } from "../../hooks/useStatusline";
import {
  applyStatuslineOperation,
  previewStatuslineOperation,
  type StatuslineItem,
  type StatuslineMutationOperation,
} from "../../lib/statusline-api";
import type { SettingsMutationPreview } from "../../lib/settings-operations-api";
import { CompactNav } from "../Nav";
import { ScopeSelector } from "../ScopeSelector";
import { AppearanceReviewModal } from "../appearance/AppearanceReviewModal";

export function StatuslineScreen({ onSelectionChange, onNavigate }: {
  onSelectionChange: (selected: boolean) => void;
  panelCollapsed?: boolean;
  onNavigate: (label: string) => void;
}) {
  const { scope } = useAppScope();
  const projectDir = scopeProjectDir(scope);
  const queryClient = useQueryClient();
  const statusline = useStatusline();
  const [editing, setEditing] = useState<StatuslineItem | null>(null);
  const [preview, setPreview] = useState<SettingsMutationPreview<StatuslineMutationOperation> | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => onSelectionChange(false), [onSelectionChange]);

  async function prepare(operation: StatuslineMutationOperation) {
    setBusy(true); setError(null);
    try { setPreview(await previewStatuslineOperation(operation, projectDir)); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Could not prepare this statusline change."); }
    finally { setBusy(false); }
  }
  async function applyPreview() {
    if (!preview || busy) return;
    setBusy(true); setError(null);
    try {
      await applyStatuslineOperation(preview, projectDir);
      await queryClient.invalidateQueries({ queryKey: ["statusline"] });
      setPreview(null); setEditing(null);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not apply this statusline change."); }
    finally { setBusy(false); }
  }
  return <>
    <main className="skills-main col-start-2 row-start-1 min-w-0 overflow-y-auto px-8 pb-6 pt-5 max-[1100px]:col-start-1 max-[700px]:px-4">
      <div className="skills-page-header mb-1 flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3"><CompactNav activeLabel="Statusline" counts={{}} onSelect={onNavigate} />
          <h1 className="shrink-0 text-page font-semibold tracking-tight text-text">Statusline</h1></div>
        <div className="min-[1100px]:hidden"><ScopeSelector compact /></div>
      </div>
      <p className="mb-4 mt-0.5 text-xs leading-5 text-text-faint">Command-rendered context below Claude. Commands run frequently and changes apply on the next status update.</p>
      {statusline.data?.issues.map((issue) => <Issue key={issue}>{issue}</Issue>)}
      <div className="mb-4 flex items-start gap-2.5 rounded-panel border border-border-subtle bg-bg-raised px-3 py-2.5">
        <Terminal size={14} className="mt-0.5 shrink-0 text-text-faint" />
        <div><div className="text-xs font-medium text-text">Executable configuration</div><p className="mt-0.5 text-[11px] leading-4 text-text-faint">Review the exact command before applying it. Claude suppresses the entire row when the process exits unsuccessfully.</p></div>
      </div>
      {statusline.isLoading ? <Message>Loading statusline settings…</Message> : statusline.isError ? <Message danger>Could not load statusline settings.</Message>
        : <div className="grid gap-4 min-[760px]:grid-cols-2">{statusline.data!.items.map((item) => <section key={item.key} className="flex min-h-52 flex-col rounded-panel border border-border-subtle bg-bg-raised">
          <div className="flex items-start gap-3 border-b border-border-subtle px-4 py-3.5"><span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-control bg-bg-active text-text-muted"><Gauge size={15} /></span>
            <div className="min-w-0 flex-1"><h2 className="text-ui font-medium text-text">{item.label}</h2><p className="mt-0.5 font-mono text-[10px] text-text-faint">{item.key}</p></div>
            <span className={`rounded border px-1.5 py-0.5 text-[10px] ${item.configured ? "border-ok/30 text-ok" : "border-border text-text-faint"}`}>{item.configured ? "configured" : "default"}</span></div>
          <div className="min-h-0 flex-1 px-4 py-3.5">
            {item.command ? <pre className="max-h-24 overflow-auto whitespace-pre-wrap break-all rounded-control border border-border-subtle bg-bg-app px-3 py-2 font-mono text-xs leading-5 text-text">{item.command}</pre>
              : <div className="rounded-control border border-dashed border-border px-3 py-5 text-center text-xs text-text-faint">No command configured in the effective settings chain.</div>}
            <div className="mt-3 flex flex-wrap gap-1.5"><Tag>{settingsSourceLabel(item.winningSource)}</Tag>
              {item.refreshInterval ? <Tag>{item.refreshInterval}s refresh</Tag> : null}
              {item.padding !== undefined ? <Tag>{item.padding}px padding</Tag> : null}</div>
            {item.issues.map((issue) => <div key={issue} className="mt-3 flex gap-2 text-[11px] leading-4 text-warn"><AlertTriangle size={12} className="mt-0.5 shrink-0" />{issue}</div>)}
          </div>
          <div className="flex gap-2 border-t border-border-subtle px-4 py-3">
            <button type="button" onClick={() => setEditing(item)} className="touch-control flex h-9 flex-1 items-center justify-center gap-2 rounded-control border border-border text-xs text-text-muted active:scale-[0.97]"><Pencil size={13} /> {item.configured ? "Edit configuration" : "Configure"}</button>
            {item.configured ? <button type="button" title="Use inherited setting" onClick={() => void prepare({ action: "remove", scope: scope.kind, key: item.key })}
              className="touch-icon-target flex h-9 w-9 items-center justify-center rounded-control border border-danger/30 text-danger active:scale-[0.97]"><Trash2 size={13} /></button> : null}
          </div>
        </section>)}</div>}
    </main>
    <StatuslineEditor open={Boolean(editing) && !preview} item={editing ?? undefined} onClose={() => setEditing(null)} onReview={(operation) => void prepare(operation)} />
    {preview ? <AppearanceReviewModal preview={preview} busy={busy} error={error} onBack={() => { setPreview(null); setError(null); }} onApply={() => void applyPreview()} /> : null}
    {!preview && error ? <div role="alert" className="fixed bottom-10 left-1/2 z-[var(--z-toast)] -translate-x-1/2 rounded-panel border border-danger/30 bg-bg-raised px-4 py-2.5 text-xs text-danger shadow-[var(--shadow-medium)]">{error}</div> : null}
  </>;
}

function StatuslineEditor({ open, item, onClose, onReview }: {
  open: boolean; item?: StatuslineItem; onClose: () => void; onReview: (operation: StatuslineMutationOperation) => void;
}) {
  const { scope } = useAppScope();
  const dialogRef = useRef<HTMLDivElement>(null);
  const commandRef = useRef<HTMLTextAreaElement>(null);
  const [target, setTarget] = useState<"user" | "project" | "local">("user");
  const [command, setCommand] = useState("");
  const [padding, setPadding] = useState("");
  const [refresh, setRefresh] = useState("");
  const [hideVim, setHideVim] = useState(false);
  useEffect(() => {
    if (!open || !item) return;
    const winning = item.sources.find((source) => source.winner)?.scope;
    const initialTarget = scope.kind === "project"
      ? winning === "local" || winning === "project" ? winning : "project"
      : "user";
    const direct = item.sources.find((source) => source.scope === initialTarget)?.value;
    const value = typeof direct === "object" && direct ? direct as Record<string, unknown> : undefined;
    setTarget(initialTarget);
    setCommand(typeof value?.command === "string" ? value.command : item.command ?? "");
    setPadding(typeof value?.padding === "number" ? String(value.padding) : "");
    setRefresh(typeof value?.refreshInterval === "number" ? String(value.refreshInterval) : "");
    setHideVim(value?.hideVimModeIndicator === true);
  }, [item, open, scope.kind]);
  useModalFocus({ open, dialogRef, initialFocusRef: commandRef, onClose });
  if (!open || !item) return null;
  const value = {
    type: "command" as const,
    command: command.trim(),
    ...(item.key === "statusLine" && padding ? { padding: Number(padding) } : {}),
    ...(item.key === "statusLine" && refresh ? { refreshInterval: Number(refresh) } : {}),
    ...(item.key === "statusLine" ? { hideVimModeIndicator: hideVim } : {}),
  };
  return <div className="fixed inset-0 z-[var(--z-dialog)] flex items-center justify-center bg-black/40 p-4" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <div ref={dialogRef} role="dialog" tabIndex={-1} aria-modal="true" className="w-[min(620px,calc(100vw-32px))] overflow-hidden rounded-modal border border-border bg-bg-raised shadow-[var(--shadow-high)]">
      <div className="border-b border-border-subtle px-5 py-4"><h2 className="text-title font-semibold text-text">Configure {item.label.toLowerCase()}</h2>
        <p className="mt-1 text-xs leading-5 text-text-faint">Claude passes session JSON on stdin. The command must print one display row to stdout.</p></div>
      <div className="space-y-4 px-5 py-4">
        {scope.kind === "project" ? <div className="relative"><ChevronDown size={14} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-text-faint" /><select value={target} onChange={(event) => setTarget(event.target.value as "project" | "local")}
          className="touch-control h-9 w-full appearance-none rounded-control border border-border bg-bg-app pl-2.5 pr-9 text-ui text-text focus:outline-none"><option value="project">Project · shared</option><option value="local">Local · private</option></select></div> : null}
        <Field label="Command"><textarea ref={commandRef} value={command} onChange={(event) => setCommand(event.target.value)}
          placeholder="node ~/.claude/statusline.js" className="min-h-24 w-full resize-y rounded-control border border-border bg-bg-app px-2.5 py-2 font-mono text-ui leading-5 text-text placeholder:text-text-faint focus:outline-none" /></Field>
        {item.key === "statusLine" ? <><div className="grid gap-3 sm:grid-cols-2"><Field label="Padding · optional"><input type="number" min={0} value={padding} onChange={(event) => setPadding(event.target.value)}
          className="touch-control h-9 w-full rounded-control border border-border bg-bg-app px-2.5 text-ui text-text focus:outline-none" /></Field>
          <Field label="Refresh seconds · optional"><input type="number" min={1} value={refresh} onChange={(event) => setRefresh(event.target.value)}
            className="touch-control h-9 w-full rounded-control border border-border bg-bg-app px-2.5 text-ui text-text focus:outline-none" /></Field></div>
          <label className="flex cursor-pointer items-center gap-2.5 rounded-control border border-border-subtle bg-bg-app px-3 py-2.5 text-xs text-text-muted"><input type="checkbox" checked={hideVim} onChange={(event) => setHideVim(event.target.checked)} /> Hide Claude’s Vim mode indicator</label></> : null}
        <div className="rounded-control border border-warn/30 px-3 py-2 text-[11px] leading-5 text-warn">This command executes frequently with your user permissions. Review paths, quoting, and any network or filesystem work before applying.</div>
      </div>
      <div className="flex justify-end gap-2 border-t border-border-subtle px-5 py-3"><button type="button" onClick={onClose} className="touch-control h-9 rounded-control border border-border px-3.5 text-ui text-text-muted">Cancel</button>
        <button type="button" disabled={!command.trim()} onClick={() => onReview({ action: "set", scope: target, key: item.key, value })}
          className="touch-control h-9 rounded-control bg-primary px-3.5 text-ui font-medium text-primary-fg disabled:cursor-not-allowed disabled:opacity-50">Review configuration</button></div>
    </div>
  </div>;
}
function Field({ label, children }: { label: string; children: ReactNode }) { return <label className="block"><span className="mb-1.5 block text-xs text-text-faint">{label}</span>{children}</label>; }
function Tag({ children }: { children: ReactNode }) { return <span className="rounded border border-border px-1.5 py-0.5 text-[10px] text-text-faint">{children}</span>; }
function Issue({ children }: { children: ReactNode }) { return <div className="mb-3 flex items-start gap-2 rounded-panel border border-warn/30 px-3 py-2 text-xs leading-5 text-warn"><AlertTriangle size={14} className="mt-0.5 shrink-0" />{children}</div>; }
function Message({ children, danger = false }: { children: ReactNode; danger?: boolean }) { return <div className={`rounded-panel border border-border-subtle bg-bg-raised p-8 text-center ${danger ? "text-danger" : "text-text-faint"}`}>{children}</div>; }
function settingsSourceLabel(source?: string) {
  return source === "userSettings" ? "Global"
    : source === "projectSettings" ? "Project"
      : source === "localSettings" ? "Local"
        : source ?? "Claude default";
}
