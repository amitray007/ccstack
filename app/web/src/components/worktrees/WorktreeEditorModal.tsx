import { ChevronDown, GitBranch } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { scopeProjectDir, useAppScope } from "../../contexts/ScopeContext";
import { useModalFocus } from "../../hooks/useModalFocus";
import {
  applyWorktreeMutation,
  previewWorktreeMutation,
  type WorktreeInventory,
  type WorktreeMutationOperation,
  type WorktreeMutationPreview,
  type WorktreeScope,
  type WorktreeSettingKey,
  type WorktreeSettingSource,
} from "../../lib/worktrees-api";
import { SettingsReview } from "../settings/SettingsReview";

export type WorktreeEditorIntent =
  | { mode: "include"; inventory: WorktreeInventory }
  | { mode: "remove-include"; inventory: WorktreeInventory }
  | { mode: "setting"; key?: WorktreeSettingKey; source?: WorktreeSettingSource }
  | { mode: "remove-setting"; key: WorktreeSettingKey; source: WorktreeSettingSource };

const LABELS: Record<WorktreeSettingKey, string> = {
  baseRef: "Starting ref",
  bgIsolation: "Background isolation",
  symlinkDirectories: "Symlinked directories",
  sparsePaths: "Sparse paths",
};

export function WorktreeEditorModal({ intent, onClose }: {
  intent: WorktreeEditorIntent | null;
  onClose: () => void;
}) {
  const { scope } = useAppScope();
  const projectDir = scopeProjectDir(scope);
  const queryClient = useQueryClient();
  const dialogRef = useRef<HTMLDivElement>(null);
  const firstRef = useRef<HTMLTextAreaElement>(null);
  const [target, setTarget] = useState<WorktreeScope>("user");
  const [key, setKey] = useState<WorktreeSettingKey>("baseRef");
  const [draft, setDraft] = useState("");
  const [preview, setPreview] = useState<WorktreeMutationPreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!intent) return;
    const nextTarget = scope.kind === "project"
      ? "source" in intent && intent.source?.scope === "local" ? "local" : "project"
      : "user";
    const nextKey = "key" in intent && intent.key ? intent.key : "baseRef";
    setTarget(nextTarget);
    setKey(nextKey);
    setDraft(initialDraft(intent, nextKey));
    setPreview(null);
    setError(null);
  }, [intent, scope.kind]);
  useModalFocus({
    open: intent !== null,
    dialogRef,
    initialFocusRef: firstRef,
    onClose,
    canClose: !busy,
  });

  const operation = useMemo<WorktreeMutationOperation | null>(() => {
    if (!intent) return null;
    if (intent.mode === "include") return { action: "set-include", content: draft };
    if (intent.mode === "remove-include") return { action: "remove-include" };
    if (intent.mode === "remove-setting") return {
      action: "remove-setting", scope: target, key: intent.key,
    };
    const value = key === "symlinkDirectories" || key === "sparsePaths"
      ? draft.split(/\r?\n/).map((entry) => entry.trim()).filter(Boolean)
      : draft;
    return { action: "set-setting", scope: target, key, value };
  }, [draft, intent, key, target]);

  if (!intent) return null;

  async function review() {
    if (!operation || busy) return;
    setBusy(true);
    setError(null);
    try {
      setPreview(await previewWorktreeMutation(operation, projectDir));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not prepare this worktree change.");
    } finally {
      setBusy(false);
    }
  }
  async function apply() {
    if (!preview || busy) return;
    setBusy(true);
    setError(null);
    try {
      await applyWorktreeMutation(preview, projectDir);
      await queryClient.invalidateQueries();
      onClose();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not apply this worktree change.");
    } finally {
      setBusy(false);
    }
  }

  const destructive = intent.mode === "remove-include" || intent.mode === "remove-setting";
  const title = intent.mode === "include" ? "Edit .worktreeinclude"
    : intent.mode === "remove-include" ? "Remove .worktreeinclude"
      : intent.mode === "remove-setting" ? `Remove ${LABELS[intent.key]}`
        : intent.key ? `Edit ${LABELS[intent.key]}` : "Add worktree setting";

  return <div className="fixed inset-0 z-[var(--z-dialog)] flex items-center justify-center bg-black/40 p-4"
    onMouseDown={(event) => {
      if (!busy && event.target === event.currentTarget) onClose();
    }}>
    <div ref={dialogRef} role="dialog" tabIndex={-1} aria-modal="true"
      aria-labelledby="worktree-editor-title"
      className="flex max-h-[min(760px,calc(100vh-32px))] w-[min(660px,calc(100vw-32px))] min-h-0 flex-col overflow-hidden rounded-modal border border-border bg-bg-raised shadow-[var(--shadow-high)]">
      <div className="flex items-start gap-3 border-b border-border-subtle px-5 py-4">
        <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-control bg-bg-active text-text-muted">
          <GitBranch size={16} />
        </span>
        <div className="min-w-0">
          <h2 id="worktree-editor-title" className="text-title font-semibold text-text">{title}</h2>
          <p className="mt-1 text-xs leading-5 text-text-faint">
            Existing worktrees are never changed. Configuration applies when Claude creates the next worktree or background session.
          </p>
        </div>
      </div>

      {preview ? <SettingsReview preview={preview} busy={busy} error={error}
        onBack={() => { setPreview(null); setError(null); }} onApply={() => void apply()} />
        : <>
          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
            {(intent.mode === "setting" || intent.mode === "remove-setting") && scope.kind === "project"
              ? <ScopeTabs target={target} onChange={setTarget} /> : null}

            {intent.mode === "setting" ? <>
              <Field label="Setting" htmlFor="worktree-setting">
                <div className="relative">
                  <ChevronDown size={14} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-text-faint" />
                  <select id="worktree-setting" value={key} disabled={Boolean(intent.key)}
                    onChange={(event) => {
                      const next = event.target.value as WorktreeSettingKey;
                      setKey(next);
                      setDraft(next === "baseRef" ? "fresh" : next === "bgIsolation" ? "worktree" : "");
                    }}
                    className="touch-control h-9 w-full appearance-none rounded-control border border-border bg-bg-app pl-3 pr-9 text-ui text-text focus:border-border-strong focus:outline-none disabled:opacity-70">
                    {Object.entries(LABELS).map(([value, label]) =>
                      <option key={value} value={value}>{label}</option>)}
                  </select>
                </div>
              </Field>
              <SettingValue keyName={key} draft={draft} setDraft={setDraft} inputRef={firstRef} />
            </> : intent.mode === "include" ? <>
              <Field label="Patterns — one per line" htmlFor="worktree-include">
                <textarea ref={firstRef} id="worktree-include" value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                  spellCheck={false} placeholder={"# Gitignored local files copied into new worktrees\n.env\n.env.local"}
                  className="min-h-56 w-full resize-y rounded-control border border-border bg-bg-app px-3 py-2.5 font-mono text-xs leading-5 text-text focus:border-border-strong focus:outline-none" />
              </Field>
              <p className="mt-2 text-[11px] leading-5 text-text-faint">
                A path is copied only when it matches here and is also gitignored. Tracked files are already present. Negated patterns are intentionally unsupported.
              </p>
            </> : <div className="rounded-panel border border-danger/30 px-3.5 py-3 text-xs leading-5 text-danger">
              This removes only the selected configuration. Inherited worktree defaults remain active.
            </div>}

            {operation?.action === "set-setting" && operation.key === "bgIsolation" && operation.value === "none"
              ? <Warning>Background jobs may edit the main checkout directly.</Warning> : null}
            {operation?.action === "set-setting" && operation.key === "symlinkDirectories"
              ? <Warning>Writes inside symlinked directories are shared across every worktree.</Warning> : null}
            {operation?.action === "set-setting" && operation.key === "sparsePaths"
              ? <Warning>Paths outside this list will not exist in newly created worktrees.</Warning> : null}
            {error ? <p role="alert" className="mt-3 text-xs leading-5 text-danger">{error}</p> : null}
          </div>
          <div className="flex flex-none justify-end gap-2 border-t border-border-subtle px-5 py-3">
            <button type="button" disabled={busy} onClick={onClose}
              className="touch-control h-9 rounded-control border border-border px-3.5 text-ui text-text-muted hover:border-border-strong disabled:opacity-50">Cancel</button>
            <button type="button" disabled={!operation || busy} onClick={() => void review()}
              className={`touch-control h-9 rounded-control px-4 text-ui font-medium active:scale-[0.97] disabled:opacity-50 ${
                destructive ? "bg-danger text-white" : "bg-primary text-primary-fg"
              }`}>Review change</button>
          </div>
        </>}
    </div>
  </div>;
}

function SettingValue({ keyName, draft, setDraft, inputRef }: {
  keyName: WorktreeSettingKey;
  draft: string;
  setDraft: (value: string) => void;
  inputRef: RefObject<HTMLTextAreaElement | null>;
}) {
  if (keyName === "baseRef" || keyName === "bgIsolation") {
    const options = keyName === "baseRef"
      ? [["fresh", "Fresh · remote default branch"], ["head", "Head · current local commit"]]
      : [["worktree", "Worktree · isolated"], ["none", "None · main checkout"]];
    return <Field label="Value" htmlFor="worktree-value" className="mt-4">
      <div className="relative">
        <ChevronDown size={14} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-text-faint" />
        <select id="worktree-value" value={draft} onChange={(event) => setDraft(event.target.value)}
          className="touch-control h-9 w-full appearance-none rounded-control border border-border bg-bg-app pl-3 pr-9 text-ui text-text focus:border-border-strong focus:outline-none">
          {options.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </div>
    </Field>;
  }
  return <Field label="Paths — one per line" htmlFor="worktree-value" className="mt-4">
    <textarea ref={inputRef} id="worktree-value" value={draft}
      onChange={(event) => setDraft(event.target.value)}
      spellCheck={false} placeholder={keyName === "symlinkDirectories" ? "node_modules\n.cache" : "app\npackages/core"}
      className="min-h-40 w-full resize-y rounded-control border border-border bg-bg-app px-3 py-2.5 font-mono text-xs leading-5 text-text focus:border-border-strong focus:outline-none" />
  </Field>;
}
function ScopeTabs({ target, onChange }: { target: WorktreeScope; onChange: (scope: WorktreeScope) => void }) {
  return <div className="mb-4 grid grid-cols-2 rounded-control border border-border-subtle bg-bg-app p-1">
    {(["project", "local"] as const).map((value) => <button key={value} type="button"
      onClick={() => onChange(value)}
      className={`touch-control h-8 rounded-control text-xs ${
        target === value ? "bg-bg-active font-medium text-text" : "text-text-faint hover:text-text-muted"
      }`}>{value === "project" ? "Project · shared" : "Local · private"}</button>)}
  </div>;
}
function Field({ label, htmlFor, className = "", children }: {
  label: string; htmlFor: string; className?: string; children: ReactNode;
}) {
  return <div className={className}><label htmlFor={htmlFor}
    className="mb-1.5 block text-xs text-text-faint">{label}</label>{children}</div>;
}
function Warning({ children }: { children: ReactNode }) {
  return <div className="mt-3 rounded-control border border-warn/30 px-3 py-2.5 text-xs leading-5 text-warn">{children}</div>;
}
function initialDraft(intent: WorktreeEditorIntent, key: WorktreeSettingKey) {
  if (intent.mode === "include") return intent.inventory.include?.content ?? "";
  if (intent.mode === "setting" && intent.source) {
    const value = intent.source.value[key];
    return Array.isArray(value) ? value.join("\n") : typeof value === "string" ? value : "";
  }
  return key === "baseRef" ? "fresh" : key === "bgIsolation" ? "worktree" : "";
}
