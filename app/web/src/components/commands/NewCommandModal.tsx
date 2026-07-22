import { useEffect, useMemo, useRef, useState } from "react";
import { useAppScope } from "../../contexts/ScopeContext";
import { useCreateCommand } from "../../hooks/useCommandCrud";
import { useModalFocus } from "../../hooks/useModalFocus";

export function NewCommandModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { scope } = useAppScope();
  const { create, pending, error, clearError } = useCreateCommand();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [argumentHint, setArgumentHint] = useState("");
  const nameRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    setName("");
    setDescription("");
    setArgumentHint("");
    clearError();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  useModalFocus({ open, dialogRef, initialFocusRef: nameRef, onClose, canClose: !pending });

  const trimmedName = name.trim();
  const relativePath = useMemo(
    () => trimmedName ? `${trimmedName.split(":").join("/")}.md` : "command.md",
    [trimmedName],
  );
  if (!open) return null;

  async function submit() {
    if (!trimmedName || pending) return;
    try {
      await create(
        { name: trimmedName, description: description.trim(), argumentHint: argumentHint.trim() },
        { scope: scope.kind, projectDir: scope.kind === "project" ? scope.projectDir : undefined },
      );
      onClose();
    } catch {
      // Keep the user's input in place; the hook renders the actionable server error below.
    }
  }

  return <div className="fixed inset-0 z-[var(--z-dialog)] flex items-center justify-center bg-black/40 p-4"
    onMouseDown={(event) => { if (!pending && event.target === event.currentTarget) onClose(); }}>
    <div ref={dialogRef} role="dialog" tabIndex={-1} aria-modal="true" aria-labelledby="new-command-title"
      className="max-h-[calc(100vh-32px)] w-[min(460px,calc(100vw-32px))] overflow-y-auto rounded-modal border border-border bg-bg-raised p-5 shadow-[var(--shadow-high)]">
      <h2 id="new-command-title" className="text-title font-semibold text-text">New command</h2>
      <p className="mt-1 text-xs text-text-faint">Create a legacy-layout slash command in the active scope.</p>

      <label className="mb-1 mt-4 block text-xs text-text-faint" htmlFor="new-command-name">
        Invocation name
      </label>
      <div className="flex h-8 items-center rounded-control border border-border bg-bg-app focus-within:border-border-strong">
        <span className="pl-2.5 font-mono text-ui text-text-faint">/</span>
        <input ref={nameRef} id="new-command-name" value={name} onChange={(event) => setName(event.target.value)}
          onKeyDown={(event) => { if (event.key === "Enter") void submit(); }} placeholder="deploy or dev:review"
          className="min-w-0 flex-1 bg-transparent px-1.5 pr-2.5 font-mono text-ui text-text placeholder:text-text-faint focus:outline-none" />
      </div>
      <p className="mt-1 text-[11px] text-text-faint">Use colons for namespaces; <span className="font-mono">dev:review</span> creates <span className="font-mono">dev/review.md</span>.</p>

      <label className="mb-1 mt-3 block text-xs text-text-faint" htmlFor="new-command-description">
        Description <span className="text-text-faint">— how Claude decides when to use it</span>
      </label>
      <input id="new-command-description" value={description} onChange={(event) => setDescription(event.target.value)}
        placeholder="What the command does and when to invoke it"
        className="touch-control h-8 w-full rounded-control border border-border bg-bg-app px-2.5 text-ui text-text placeholder:text-text-faint focus:border-border-strong focus:outline-none" />

      <label className="mb-1 mt-3 block text-xs text-text-faint" htmlFor="new-command-argument-hint">
        Argument hint <span className="text-text-faint">— optional</span>
      </label>
      <input id="new-command-argument-hint" value={argumentHint} onChange={(event) => setArgumentHint(event.target.value)}
        onKeyDown={(event) => { if (event.key === "Enter") void submit(); }} placeholder="[environment] [--dry-run]"
        className="touch-control h-8 w-full rounded-control border border-border bg-bg-app px-2.5 font-mono text-ui text-text placeholder:text-text-faint focus:border-border-strong focus:outline-none" />

      <div className="mt-3 rounded-control border border-border-subtle bg-bg-app px-3 py-2 text-xs text-text-muted">
        Creating in <b className="font-medium text-text">{scope.kind === "user" ? "Global" : scope.label}</b>
        <span className="mt-0.5 block truncate font-mono text-[11px] text-text-faint">
          {scope.kind === "user" ? `~/.claude/commands/${relativePath}` : `${scope.projectDir}/.claude/commands/${relativePath}`}
        </span>
      </div>
      {error ? <div className="mt-3 rounded-control border border-border-subtle bg-bg-app px-3 py-2 text-xs text-danger">{error}</div> : null}

      <div className="mt-4 flex justify-end gap-2">
        <button type="button" disabled={pending} onClick={onClose}
          className="touch-control h-8 rounded-control border border-border px-3 text-ui text-text-muted hover:border-border-strong hover:text-text active:scale-[0.97] disabled:opacity-60">Cancel</button>
        <button type="button" disabled={!trimmedName || pending} onClick={() => void submit()}
          className="touch-control h-8 rounded-control bg-primary px-3 text-ui font-medium text-primary-fg active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-60">
          {pending ? "Creating…" : "Create command"}
        </button>
      </div>
    </div>
  </div>;
}
