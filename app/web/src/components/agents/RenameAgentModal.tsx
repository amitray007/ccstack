import { Bot, PencilLine } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useModalFocus } from "../../hooks/useModalFocus";
import { useRenameAgent } from "../../hooks/useAgentCrud";
import type { AgentRenamePreview } from "../../lib/agents-api";
import { SettingsReview } from "../settings/SettingsReview";

export function RenameAgentModal({ open, surfacePath, currentName, onClose }: {
  open: boolean;
  surfacePath: string;
  currentName: string;
  onClose: () => void;
}) {
  const rename = useRenameAgent();
  const dialogRef = useRef<HTMLDivElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const [newName, setNewName] = useState(currentName);
  const [preview, setPreview] = useState<AgentRenamePreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setNewName(currentName);
    setPreview(null);
    setError(null);
  }, [currentName, open]);
  useModalFocus({
    open,
    dialogRef,
    initialFocusRef: nameRef,
    onClose,
    canClose: !busy,
  });
  useEffect(() => {
    if (open && !preview) requestAnimationFrame(() => nameRef.current?.select());
  }, [open, preview]);

  if (!open) return null;
  const normalized = newName.trim();

  async function review() {
    if (!normalized || normalized === currentName || busy) return;
    setBusy(true);
    setError(null);
    try {
      setPreview(await rename.preview(surfacePath, normalized));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not prepare the rename.");
    } finally {
      setBusy(false);
    }
  }

  async function apply() {
    if (!preview || busy) return;
    setBusy(true);
    setError(null);
    try {
      await rename.apply(surfacePath, preview);
      onClose();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not rename the agent.");
    } finally {
      setBusy(false);
    }
  }

  return <div
    className="fixed inset-0 z-[var(--z-dialog)] flex items-center justify-center bg-black/40 p-4"
    onMouseDown={(event) => {
      if (!busy && event.target === event.currentTarget) onClose();
    }}
  >
    <div ref={dialogRef} role="dialog" tabIndex={-1} aria-modal="true"
      aria-labelledby="rename-agent-title"
      className="flex min-h-0 flex-col overflow-hidden rounded-modal border border-border bg-bg-raised shadow-[var(--shadow-high)]"
      style={{
        maxHeight: "min(720px, calc(100vh - 32px))",
        width: "min(620px, calc(100vw - 32px))",
      }}>
      <div className="flex items-start gap-3 border-b border-border-subtle px-5 py-4">
        <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-control bg-bg-active text-text-muted">
          <Bot size={16} />
        </span>
        <div className="min-w-0">
          <h2 id="rename-agent-title" className="text-title font-semibold text-text">Rename agent</h2>
          <p className="mt-1 text-xs leading-5 text-text-faint">
            Changes the frontmatter delegation identity in place. References are reported, never guessed or rewritten.
          </p>
        </div>
      </div>
      {preview ? <SettingsReview
        preview={preview}
        busy={busy}
        error={error}
        onBack={() => { setPreview(null); setError(null); }}
        onApply={() => void apply()}
      /> : <>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          <label htmlFor="rename-agent-name" className="mb-1.5 block text-xs text-text-faint">New delegation name</label>
          <div className="flex h-9 items-center gap-2 rounded-control border border-border bg-bg-app px-3 focus-within:border-border-strong">
            <PencilLine size={13} className="shrink-0 text-text-faint" />
            <input ref={nameRef} id="rename-agent-name" value={newName}
              onChange={(event) => { setNewName(event.target.value); setError(null); }}
              onKeyDown={(event) => {
                if (event.key === "Enter") void review();
              }}
              className="min-w-0 flex-1 bg-transparent font-mono text-ui text-text focus:outline-none" />
          </div>
          <p className="mt-1.5 text-[11px] leading-5 text-text-faint">
            Lowercase letters, numbers, and hyphens only. The file path stays unchanged because the frontmatter name is authoritative.
          </p>
          <div className="mt-4 rounded-control border border-warn/30 px-3 py-2.5 text-xs leading-5 text-warn">
            Permission rules, hooks, commands, CLI flags, runtime memory directories, and prose may still reference
            <span className="mx-1 font-mono">{currentName}</span>. The review reports known references before apply.
          </div>
          {error ? <p role="alert" className="mt-3 text-xs leading-5 text-danger">{error}</p> : null}
        </div>
        <div className="flex flex-none justify-end gap-2 border-t border-border-subtle px-5 py-3">
          <button type="button" disabled={busy} onClick={onClose}
            className="touch-control h-9 rounded-control border border-border px-3.5 text-ui text-text-muted active:scale-[0.97] disabled:opacity-60">
            Cancel
          </button>
          <button type="button" disabled={busy || !normalized || normalized === currentName}
            onClick={() => void review()}
            className="touch-control h-9 rounded-control bg-primary px-3.5 text-ui font-medium text-primary-fg active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50">
            {busy ? "Checking…" : "Review rename"}
          </button>
        </div>
      </>}
    </div>
  </div>;
}
