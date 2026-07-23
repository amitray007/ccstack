import { useQueryClient } from "@tanstack/react-query";
import { BookOpen, ChevronDown } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { scopeProjectDir, useAppScope } from "../../contexts/ScopeContext";
import { useModalFocus } from "../../hooks/useModalFocus";
import type { EditableSettingsScope } from "../../lib/hooks-api";
import {
  applyMemoryOperation,
  previewMemoryOperation,
  type MemoryMutationOperation,
} from "../../lib/memory-api";
import type { SettingsMutationPreview } from "../../lib/settings-operations-api";
import { SettingsReview } from "../settings/SettingsReview";
import { CodeEditor } from "../skills/CodeEditor";

type CreateKind = "claude" | "claude-config" | "local" | "rule";

export function MemoryEditorModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { scope } = useAppScope();
  const projectDir = scopeProjectDir(scope);
  const queryClient = useQueryClient();
  const dialogRef = useRef<HTMLDivElement>(null);
  const kindRef = useRef<HTMLSelectElement>(null);
  const [target, setTarget] = useState<EditableSettingsScope>("user");
  const [kind, setKind] = useState<CreateKind>("claude");
  const [relativePath, setRelativePath] = useState("testing.md");
  const [content, setContent] = useState("# Project Instructions\n\n- Add a focused, verifiable instruction.\n");
  const [preview, setPreview] = useState<SettingsMutationPreview<MemoryMutationOperation> | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setTarget(scope.kind === "project" ? "project" : "user");
    setKind("claude");
    setRelativePath("testing.md");
    setContent("# Project Instructions\n\n- Add a focused, verifiable instruction.\n");
    setPreview(null); setError(null);
  }, [open, scope.kind]);
  useModalFocus({ open, dialogRef, initialFocusRef: kindRef, onClose, canClose: !busy });
  const operation = useMemo<MemoryMutationOperation>(() => ({
    action: "create", scope: target, kind,
    relativePath: kind === "rule" ? relativePath : undefined,
    content,
  }), [content, kind, relativePath, target]);
  if (!open) return null;

  async function review() {
    if (!content.trim() || (kind === "rule" && !relativePath.trim()) || busy) return;
    setBusy(true); setError(null);
    try { setPreview(await previewMemoryOperation(operation, scope.kind, projectDir)); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Could not prepare this memory file."); }
    finally { setBusy(false); }
  }
  async function apply() {
    if (!preview || busy) return;
    setBusy(true); setError(null);
    try {
      await applyMemoryOperation(preview, scope.kind, projectDir);
      await queryClient.invalidateQueries({ queryKey: ["memory"] });
      onClose();
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not create this memory file."); }
    finally { setBusy(false); }
  }

  return <div className="fixed inset-0 z-[var(--z-dialog)] flex items-center justify-center bg-black/40 p-4"
    onMouseDown={(event) => { if (!busy && event.target === event.currentTarget) onClose(); }}>
    <div ref={dialogRef} role="dialog" tabIndex={-1} aria-modal="true" aria-labelledby="memory-editor-title"
      className="flex max-h-[min(820px,calc(100vh-32px))] w-[min(760px,calc(100vw-32px))] min-h-0 flex-col overflow-hidden rounded-modal border border-border bg-bg-raised shadow-[var(--shadow-high)]">
      <div className="flex items-start gap-3 border-b border-border-subtle px-5 py-4">
        <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-control bg-bg-active text-text-muted"><BookOpen size={16} /></span>
        <div className="min-w-0"><h2 id="memory-editor-title" className="text-title font-semibold text-text">Add instruction file</h2>
          <p className="mt-1 text-xs leading-5 text-text-faint">Create human-authored Markdown. Claude-owned auto memory remains display-only.</p></div>
      </div>
      {preview ? <SettingsReview preview={preview} busy={busy} error={error} onBack={() => { setPreview(null); setError(null); }} onApply={() => void apply()} /> : <>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          {scope.kind === "project" ? <div className="mb-4 grid grid-cols-2 rounded-control border border-border bg-bg-app p-0.5">
            {(["project", "local"] as const).map((option) => <button key={option} type="button" aria-pressed={target === option}
              onClick={() => { setTarget(option); if (option === "local") setKind("local"); }}
              className={`h-8 rounded-[5px] text-xs font-medium active:scale-[0.98] ${target === option ? "bg-bg-active text-text" : "text-text-faint hover:text-text-muted"}`}>
              {option === "project" ? "Project · shared" : "Local · private"}
            </button>)}</div> : null}
          <div className="grid grid-cols-2 gap-3 max-[520px]:grid-cols-1">
            <Field label="File type" htmlFor="memory-kind"><div className="relative"><ChevronDown size={14} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-text-faint" />
              <select ref={kindRef} id="memory-kind" value={kind} onChange={(event) => setKind(event.target.value as CreateKind)}
                className="touch-control h-9 w-full appearance-none rounded-control border border-border bg-bg-app pl-2.5 pr-9 text-ui text-text focus:outline-none">
                <option value="claude">CLAUDE.md · root</option>
                {scope.kind === "project" ? <><option value="claude-config">.claude/CLAUDE.md</option><option value="local">CLAUDE.local.md</option></> : null}
                <option value="rule">Rule · .claude/rules</option>
              </select></div></Field>
            {kind === "rule" ? <Field label="Relative rule path" htmlFor="memory-path"><input id="memory-path" value={relativePath}
              onChange={(event) => setRelativePath(event.target.value)} placeholder="frontend/testing.md"
              className="touch-control h-9 w-full rounded-control border border-border bg-bg-app px-2.5 font-mono text-ui text-text focus:outline-none" /></Field> : <div />}
          </div>
          <div className="mt-4 h-[420px] overflow-hidden rounded-panel border border-border bg-bg-app">
            <CodeEditor value={content} onChange={setContent} mode="body" wrapLines aria-label="Memory Markdown editor" />
          </div>
          {error ? <p role="alert" className="mt-3 text-xs leading-5 text-danger">{error}</p> : null}
        </div>
        <div className="flex flex-none justify-end gap-2 border-t border-border-subtle px-5 py-3">
          <button type="button" disabled={busy} onClick={onClose} className="touch-control h-9 rounded-control border border-border px-3.5 text-ui text-text-muted active:scale-[0.97] disabled:opacity-60">Cancel</button>
          <button type="button" disabled={!content.trim() || (kind === "rule" && !relativePath.trim()) || busy} onClick={() => void review()}
            className="touch-control h-9 rounded-control bg-primary px-3.5 text-ui font-medium text-primary-fg active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-60">{busy ? "Preparing…" : "Review file"}</button>
        </div>
      </>}
    </div>
  </div>;
}
function Field({ label, htmlFor, children }: { label: string; htmlFor: string; children: ReactNode }) { return <div><label htmlFor={htmlFor} className="mb-1.5 block text-xs text-text-faint">{label}</label>{children}</div>; }
