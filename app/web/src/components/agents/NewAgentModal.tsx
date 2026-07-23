import { Bot, Plus } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { scopeProjectDir, useAppScope } from "../../contexts/ScopeContext";
import { useCreateAgent } from "../../hooks/useAgentCrud";
import { useModalFocus } from "../../hooks/useModalFocus";
import type { AgentCreatePreview } from "../../lib/agents-api";
import { SettingsReview } from "../settings/SettingsReview";

export function NewAgentModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { scope } = useAppScope();
  const projectDir = scopeProjectDir(scope);
  const create = useCreateAgent();
  const dialogRef = useRef<HTMLDivElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [review, setReview] = useState<AgentCreatePreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setName("");
    setDescription("");
    setReview(null);
    setError(null);
  }, [open, projectDir, scope.kind]);
  useModalFocus({ open, dialogRef, initialFocusRef: nameRef, onClose, canClose: !busy });
  if (!open) return null;

  async function prepare() {
    if (!name.trim() || !description.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      setReview(await create.preview({ name: name.trim(), description: description.trim() }));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not prepare this agent.");
    } finally {
      setBusy(false);
    }
  }

  async function apply() {
    if (!review || busy) return;
    setBusy(true);
    setError(null);
    try {
      await create.apply(review);
      onClose();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not create this agent.");
    } finally {
      setBusy(false);
    }
  }

  return <div className="fixed inset-0 z-[var(--z-dialog)] flex items-center justify-center bg-black/40 p-4"
    onMouseDown={(event) => { if (!busy && event.target === event.currentTarget) onClose(); }}>
    <div ref={dialogRef} role="dialog" tabIndex={-1} aria-modal="true" aria-labelledby="new-agent-title"
      className="flex max-h-[min(760px,calc(100vh-32px))] w-[min(680px,calc(100vw-32px))] min-h-0 flex-col overflow-hidden rounded-modal border border-border bg-bg-raised shadow-[var(--shadow-high)]">
      <div className="flex items-start gap-3 border-b border-border-subtle px-5 py-4">
        <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-control bg-bg-active text-text-muted">
          <Bot size={16} />
        </span>
        <div className="min-w-0">
          <h2 id="new-agent-title" className="text-title font-semibold text-text">New agent</h2>
          <p className="mt-1 text-xs leading-5 text-text-faint">Create a scoped subagent definition, then review the exact Markdown file before applying.</p>
        </div>
      </div>

      {review ? <SettingsReview preview={review} busy={busy} error={error}
        onBack={() => { setReview(null); setError(null); }} onApply={() => void apply()} /> : <>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          <label className="mb-1.5 block text-xs text-text-faint" htmlFor="new-agent-name">Agent name</label>
          <input ref={nameRef} id="new-agent-name" value={name} onChange={(event) => setName(event.target.value)}
            placeholder="release-reviewer"
            className="touch-control h-9 w-full rounded-control border border-border bg-bg-app px-3 font-mono text-ui text-text placeholder:text-text-faint focus:border-border-strong focus:outline-none" />
          <p className="mt-1.5 text-[11px] leading-4 text-text-faint">Use lowercase letters, numbers, and hyphens. This frontmatter name is the delegation identity.</p>

          <label className="mb-1.5 mt-4 block text-xs text-text-faint" htmlFor="new-agent-description">Description</label>
          <textarea id="new-agent-description" value={description} onChange={(event) => setDescription(event.target.value)}
            placeholder="When Claude should delegate to this agent and what it is responsible for."
            className="min-h-24 w-full resize-y rounded-control border border-border bg-bg-app px-3 py-2.5 text-ui leading-5 text-text placeholder:text-text-faint focus:border-border-strong focus:outline-none" />
          <p className="mt-1.5 text-[11px] leading-4 text-text-faint">The scaffold inherits the current model and tools. You can refine every supported field in the editor after creation.</p>

          <div className="mt-4 rounded-control border border-border-subtle bg-bg-app px-3.5 py-3 text-xs text-text-muted">
            Creating in <b className="font-medium text-text">{scope.kind === "user" ? "Global" : scope.label}</b>
            <span className="mt-1 block truncate font-mono text-[11px] text-text-faint">
              {scope.kind === "user" ? `~/.claude/agents/${name.trim() || "name"}.md`
                : `${projectDir}/.claude/agents/${name.trim() || "name"}.md`}
            </span>
          </div>
          {error ? <p role="alert" className="mt-3 text-xs leading-5 text-danger">{error}</p> : null}
        </div>
        <div className="flex flex-none justify-end gap-2 border-t border-border-subtle px-5 py-3">
          <button type="button" disabled={busy} onClick={onClose}
            className="touch-control h-9 rounded-control border border-border px-3.5 text-ui text-text-muted hover:border-border-strong hover:text-text active:scale-[0.97] disabled:opacity-60">Cancel</button>
          <button type="button" disabled={!name.trim() || !description.trim() || busy} onClick={() => void prepare()}
            className="touch-control flex h-9 items-center gap-1.5 rounded-control bg-primary px-3.5 text-ui font-medium text-primary-fg active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-60">
            <Plus size={14} />{busy ? "Preparing…" : "Review agent"}
          </button>
        </div>
      </>}
    </div>
  </div>;
}
