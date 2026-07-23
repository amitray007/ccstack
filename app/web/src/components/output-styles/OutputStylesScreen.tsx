import { useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  BookOpenText,
  Check,
  Code2,
  FileText,
  Plus,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { scopeProjectDir, scopeWriteTarget, useAppScope } from "../../contexts/ScopeContext";
import { useModalFocus } from "../../hooks/useModalFocus";
import { useOutputStyleContent, useOutputStyles } from "../../hooks/useOutputStyles";
import { shouldFullscreenPanel, shouldOverlayPanel, usePanelWidth } from "../../hooks/usePanelWidth";
import {
  applyOutputStyleOperation,
  previewOutputStyleOperation,
  type OutputStyleItem,
  type OutputStyleMutationOperation,
} from "../../lib/output-styles-api";
import type { SettingsMutationPreview } from "../../lib/settings-operations-api";
import { CompactNav } from "../Nav";
import { ScopeSelector } from "../ScopeSelector";
import { AppearanceReviewModal } from "../appearance/AppearanceReviewModal";
import { RawConfigModal } from "../appearance/RawConfigModal";
import { PanelSash } from "../skills/PanelSash";

export function OutputStylesScreen({ onSelectionChange, panelCollapsed = false, onNavigate }: {
  onSelectionChange: (selected: boolean) => void;
  panelCollapsed?: boolean;
  onNavigate: (label: string) => void;
}) {
  const { scope } = useAppScope();
  const projectDir = scopeProjectDir(scope);
  const writeScope = scopeWriteTarget(scope);
  const queryClient = useQueryClient();
  const styles = useOutputStyles();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [editing, setEditing] = useState<OutputStyleItem | null>(null);
  const [preview, setPreview] = useState<SettingsMutationPreview<OutputStyleMutationOperation> | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const selected = styles.data?.styles.find((item) => item.id === selectedId) ?? null;
  const content = useOutputStyleContent(editing?.id ?? null);
  useEffect(() => onSelectionChange(selected !== null), [onSelectionChange, selected]);

  async function prepare(operation: OutputStyleMutationOperation) {
    setBusy(true); setError(null);
    try { setPreview(await previewOutputStyleOperation(operation, scope.kind, projectDir)); }
    catch (reason) { setError(message(reason, "Could not prepare this output style change.")); }
    finally { setBusy(false); }
  }
  async function applyPreview() {
    if (!preview || busy) return;
    setBusy(true); setError(null);
    try {
      await applyOutputStyleOperation(preview, scope.kind, projectDir);
      await queryClient.invalidateQueries({ queryKey: ["output-styles"] });
      setPreview(null); setEditing(null); setCreateOpen(false); setSelectedId(null);
    } catch (reason) { setError(message(reason, "Could not apply this output style change.")); }
    finally { setBusy(false); }
  }

  return <>
    <main className="skills-main col-start-2 row-start-1 min-w-0 overflow-y-auto px-8 pb-6 pt-5 max-[1100px]:col-start-1 max-[700px]:px-4">
      <div className="skills-page-header mb-1 flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3"><CompactNav activeLabel="Output styles" counts={{ "Output styles": styles.data?.styles.length ?? 0 }} onSelect={onNavigate} />
          <h1 className="shrink-0 text-page font-semibold tracking-tight text-text">Output styles</h1>
          {styles.data ? <span className="mt-0.5 text-ui tabular-nums text-text-faint">{styles.data.styles.length}</span> : null}</div>
        <div className="flex shrink-0 items-center gap-2"><div className="min-[1100px]:hidden"><ScopeSelector compact /></div>
          <button type="button" onClick={() => setCreateOpen(true)}
            className="touch-control flex h-8 items-center gap-1.5 rounded-control bg-primary px-3 text-ui font-medium text-primary-fg active:scale-[0.97]"><Plus size={14} /> New style</button></div>
      </div>
      <p className="mb-4 mt-0.5 text-xs leading-5 text-text-faint">
        Markdown response profiles. Selection uses the exact frontmatter name and applies after <span className="font-mono text-text-muted">/clear</span> or a new session.
      </p>
      <div className="mb-4 flex items-start gap-2.5 rounded-panel border border-border-subtle bg-bg-raised px-3 py-2.5">
        <Sparkles size={14} className="mt-0.5 shrink-0 text-text-faint" />
        <div className="min-w-0"><div className="text-xs font-medium text-text">Selected · {styles.data?.selectedName ?? "Loading…"}</div>
          <div className="mt-0.5 text-[11px] leading-4 text-text-faint">{settingsSourceLabel(styles.data?.selectedSource)} · custom styles replace coding instructions unless they explicitly keep them.</div></div>
      </div>
      {styles.data?.issues.map((issue) => <Issue key={issue}>{issue}</Issue>)}
      {styles.isLoading ? <Message>Loading output styles…</Message> : styles.isError ? <Message danger>Could not load output styles.</Message>
        : styles.data!.styles.length === 0 ? <Empty onCreate={() => setCreateOpen(true)} />
          : <section className="overflow-hidden rounded-panel border border-border-subtle bg-bg-raised">
            <div className="grid min-h-[30px] grid-cols-[28px_minmax(170px,0.8fr)_minmax(220px,1.4fr)_110px] items-center border-b border-border-subtle bg-bg-app/30 px-3 text-xs text-text-faint max-[680px]:grid-cols-[28px_minmax(130px,0.8fr)_minmax(0,1.2fr)]">
              <span /><span>Name</span><span>Description</span><span className="max-[680px]:hidden">Source</span></div>
            {styles.data!.styles.map((item) => <button key={item.id} type="button" onClick={() => setSelectedId((current) => current === item.id ? null : item.id)}
              className={`grid min-h-14 w-full grid-cols-[28px_minmax(170px,0.8fr)_minmax(220px,1.4fr)_110px] items-center border-b border-border-subtle px-3 text-left last:border-b-0 hover:bg-bg-hover active:scale-[0.998] max-[680px]:grid-cols-[28px_minmax(130px,0.8fr)_minmax(0,1.2fr)] ${selectedId === item.id ? "bg-bg-active" : ""}`}>
              <span className={item.selected ? "text-ok" : item.issues.length ? "text-warn" : "text-text-faint"}>
                {item.selected ? <Check size={14} /> : item.source === "built-in" ? <Sparkles size={14} /> : <FileText size={14} />}</span>
              <span className="min-w-0 pr-4"><span className="block truncate text-ui font-medium text-text">{item.name}</span>
                <span className="block truncate font-mono text-[10px] text-text-faint">{item.fileName ?? "built-in"}</span></span>
              <span className="min-w-0 truncate pr-4 text-xs text-text-muted">{item.description || "No description"}</span>
              <span className="text-xs text-text-faint max-[680px]:hidden">{item.sourceLabel}</span>
            </button>)}
          </section>}
    </main>
    {selected && !panelCollapsed ? <OutputStylePanel item={selected} onClose={() => setSelectedId(null)}
      onEdit={() => setEditing(selected)} onSelect={() => void prepare({ action: "select", scope: writeScope, name: selected.name })}
      onDelete={() => void prepare({ action: "delete", id: selected.id })} /> : null}
    <NewOutputStyleModal open={createOpen && !preview} scope={writeScope} onClose={() => setCreateOpen(false)} onReview={(operation) => void prepare(operation)} />
    <RawConfigModal open={Boolean(editing && content.data && !preview)} title={`Edit ${editing?.name ?? "output style"}`}
      description={editing?.path ?? ""} initialValue={content.data?.content ?? ""} mode="body"
      onClose={() => setEditing(null)} onReview={(next) => editing && void prepare({ action: "update", id: editing.id, content: next })} />
    {preview ? <AppearanceReviewModal preview={preview} busy={busy} error={error} onBack={() => { setPreview(null); setError(null); }} onApply={() => void applyPreview()} /> : null}
    {!preview && error ? <ToastError>{error}</ToastError> : null}
  </>;
}

function OutputStylePanel({ item, onClose, onEdit, onSelect, onDelete }: {
  item: OutputStyleItem; onClose: () => void; onEdit: () => void; onSelect: () => void; onDelete: () => void;
}) {
  const panel = usePanelWidth();
  const overlay = shouldOverlayPanel(panel.viewportWidth, panel.width);
  const fullscreen = shouldFullscreenPanel(panel.viewportWidth);
  return <div className={overlay ? "fixed inset-y-0 right-0 z-[var(--z-dialog)] flex min-h-0 max-w-full bg-bg-app" : "col-start-3 row-span-2 row-start-1 flex min-h-0"}
    style={{ width: fullscreen ? "100vw" : panel.width }}>
    {fullscreen ? null : <PanelSash value={panel.width} min={panel.MIN_WIDTH} max={panel.MAX_WIDTH} onPointerDown={panel.startDrag}
      isDragging={panel.isDragging} onDoubleClick={panel.resetWidth} onResizeBy={panel.resizeBy} onResizeTo={panel.setPanelWidth} />}
    <aside className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden border-l border-border-subtle" data-hairline-left>
      <div className="flex min-h-11 items-center gap-2 border-b border-border-subtle px-4"><BookOpenText size={14} className="text-text-faint" />
        <span className="min-w-0 flex-1 truncate font-medium text-text">{item.name}</span>
        <button type="button" onClick={onClose} aria-label="Close" className="touch-icon-target flex h-7 w-7 items-center justify-center rounded-control text-text-faint hover:bg-bg-hover active:scale-[0.97]"><X size={14} /></button></div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <PanelSection title="Response style"><p className="text-xs leading-5 text-text-muted">{item.description || "No description was declared."}</p>
          <div className="mt-3 flex flex-wrap gap-1.5"><Tag>{item.sourceLabel}</Tag>{item.selected ? <Tag>selected</Tag> : null}
            <Tag>{item.keepCodingInstructions ? "keeps coding instructions" : "replaces coding instructions"}</Tag></div></PanelSection>
        {item.path ? <PanelSection title="File"><div className="break-all font-mono text-[11px] leading-5 text-text-faint">{item.path}</div></PanelSection> : null}
        {item.issues.length ? <PanelSection title="Findings">{item.issues.map((issue) => <div key={issue} className="mb-2 flex gap-2 text-xs leading-5 text-warn"><AlertTriangle size={13} className="mt-1 shrink-0" />{issue}</div>)}</PanelSection> : null}
        <PanelSection title="Management"><div className="space-y-2">
          {!item.selected ? <button type="button" onClick={onSelect} className="touch-control flex h-9 w-full items-center justify-center gap-2 rounded-control bg-primary text-xs font-medium text-primary-fg active:scale-[0.97]"><Check size={13} /> Select style</button> : null}
          {item.editable ? <><button type="button" onClick={onEdit} className="touch-control flex h-9 w-full items-center justify-center gap-2 rounded-control border border-border text-xs text-text-muted active:scale-[0.97]"><Code2 size={13} /> Edit Markdown</button>
            <button type="button" onClick={onDelete} className="touch-control flex h-9 w-full items-center justify-center gap-2 rounded-control border border-danger/30 text-xs text-danger active:scale-[0.97]"><Trash2 size={13} /> Delete style</button></> : null}
        </div></PanelSection>
      </div>
    </aside>
  </div>;
}

function NewOutputStyleModal({ open, scope, onClose, onReview }: {
  open: boolean; scope: "user" | "project"; onClose: () => void; onReview: (operation: OutputStyleMutationOperation) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const [slug, setSlug] = useState("");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [keep, setKeep] = useState(true);
  useEffect(() => { if (open) { setSlug(""); setName(""); setDescription(""); setKeep(true); } }, [open]);
  useModalFocus({ open, dialogRef: ref, initialFocusRef: nameRef, onClose });
  if (!open) return null;
  const fileName = slugify(slug || name);
  const content = `---\nname: ${name.trim() || "Untitled"}\ndescription: ${description.trim() || "Describe when Claude should use this response style."}\nkeep-coding-instructions: ${keep}\n---\n\n# ${name.trim() || "Untitled"}\n\nDescribe the voice, structure, and response priorities Claude should follow.\n`;
  return <div className="fixed inset-0 z-[var(--z-dialog)] flex items-center justify-center bg-black/40 p-4" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <div ref={ref} role="dialog" tabIndex={-1} aria-modal="true" className="w-[min(560px,calc(100vw-32px))] overflow-hidden rounded-modal border border-border bg-bg-raised shadow-[var(--shadow-high)]">
      <div className="border-b border-border-subtle px-5 py-4"><h2 className="text-title font-semibold text-text">New output style</h2>
        <p className="mt-1 text-xs leading-5 text-text-faint">Create a {scope === "user" ? "Global" : "Project"} Markdown profile. You can refine the raw file after creation.</p></div>
      <div className="space-y-4 px-5 py-4"><Field label="Exact style name"><input ref={nameRef} value={name} onChange={(event) => setName(event.target.value)}
        placeholder="Review partner" className="touch-control h-9 w-full rounded-control border border-border bg-bg-app px-2.5 text-ui text-text placeholder:text-text-faint focus:outline-none" /></Field>
        <Field label="File slug"><input value={slug} onChange={(event) => setSlug(event.target.value)} placeholder={fileName || "review-partner.md"}
          className="touch-control h-9 w-full rounded-control border border-border bg-bg-app px-2.5 font-mono text-ui text-text placeholder:text-text-faint focus:outline-none" /></Field>
        <Field label="Description"><textarea value={description} onChange={(event) => setDescription(event.target.value)} placeholder="When this response style is useful…"
          className="min-h-20 w-full resize-y rounded-control border border-border bg-bg-app px-2.5 py-2 text-ui leading-5 text-text placeholder:text-text-faint focus:outline-none" /></Field>
        <label className="flex cursor-pointer items-start gap-2.5 rounded-control border border-border-subtle bg-bg-app px-3 py-2.5">
          <input type="checkbox" checked={keep} onChange={(event) => setKeep(event.target.checked)} className="mt-0.5" />
          <span><span className="block text-xs font-medium text-text">Keep coding instructions</span><span className="mt-0.5 block text-[11px] leading-4 text-text-faint">Without this, custom output styles replace Claude’s built-in coding behavior.</span></span></label>
      </div>
      <div className="flex justify-end gap-2 border-t border-border-subtle px-5 py-3"><button type="button" onClick={onClose} className="touch-control h-9 rounded-control border border-border px-3.5 text-ui text-text-muted">Cancel</button>
        <button type="button" disabled={!name.trim() || !description.trim()} onClick={() => onReview({ action: "create", scope, fileName: fileName || "untitled.md", content })}
          className="touch-control h-9 rounded-control bg-primary px-3.5 text-ui font-medium text-primary-fg disabled:cursor-not-allowed disabled:opacity-50">Review style</button></div>
    </div>
  </div>;
}

function slugify(value: string) { const slug = value.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""); return slug ? `${slug}.md` : ""; }
function Field({ label, children }: { label: string; children: ReactNode }) { return <label className="block"><span className="mb-1.5 block text-xs text-text-faint">{label}</span>{children}</label>; }
function PanelSection({ title, children }: { title: string; children: ReactNode }) { return <section className="border-b border-border-subtle px-4 py-4"><h3 className="mb-2.5 text-[11px] font-medium uppercase tracking-[0.12em] text-text-faint">{title}</h3>{children}</section>; }
function Tag({ children }: { children: ReactNode }) { return <span className="rounded border border-border px-1.5 py-0.5 text-[10px] text-text-faint">{children}</span>; }
function Issue({ children }: { children: ReactNode }) { return <div className="mb-3 flex items-start gap-2 rounded-panel border border-warn/30 px-3 py-2 text-xs leading-5 text-warn"><AlertTriangle size={14} className="mt-0.5 shrink-0" />{children}</div>; }
function Message({ children, danger = false }: { children: ReactNode; danger?: boolean }) { return <div className={`rounded-panel border border-border-subtle bg-bg-raised p-8 text-center ${danger ? "text-danger" : "text-text-faint"}`}>{children}</div>; }
function Empty({ onCreate }: { onCreate: () => void }) { return <div className="rounded-panel border border-dashed border-border bg-bg-raised px-6 py-12 text-center"><BookOpenText size={22} className="mx-auto text-text-faint" /><div className="mt-3 text-ui font-medium text-text">No custom styles in this scope</div><p className="mx-auto mt-1 max-w-sm text-xs leading-5 text-text-faint">Create a response profile here; styles from the other scope stay separate.</p><button type="button" onClick={onCreate} className="touch-control mt-4 h-8 rounded-control border border-border px-3 text-xs text-text-muted">Create style</button></div>; }
function ToastError({ children }: { children: ReactNode }) { return <div role="alert" className="fixed bottom-10 left-1/2 z-[var(--z-toast)] -translate-x-1/2 rounded-panel border border-danger/30 bg-bg-raised px-4 py-2.5 text-xs text-danger shadow-[var(--shadow-medium)]">{children}</div>; }
function message(reason: unknown, fallback: string) { return reason instanceof Error ? reason.message : fallback; }
function settingsSourceLabel(source?: string) {
  return source === "userSettings" ? "Global"
    : source === "projectSettings" ? "Project"
      : source === "localSettings" ? "Local"
        : source ?? "Claude default";
}
