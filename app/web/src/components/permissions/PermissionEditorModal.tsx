import { useQueryClient } from "@tanstack/react-query";
import { ChevronDown, ShieldCheck } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { scopeProjectDir, useAppScope } from "../../contexts/ScopeContext";
import { useModalFocus } from "../../hooks/useModalFocus";
import type { EditableSettingsScope } from "../../lib/hooks-api";
import {
  applyPermissionOperation,
  previewPermissionOperation,
  type PermissionBucket,
  type PermissionMutationOperation,
  type PermissionRuleItem,
} from "../../lib/permissions-api";
import type { SettingsMutationPreview } from "../../lib/settings-operations-api";
import { SettingsReview } from "../settings/SettingsReview";

export function PermissionEditorModal({ open, initial, onClose }: {
  open: boolean;
  initial?: PermissionRuleItem;
  onClose: () => void;
}) {
  const { scope } = useAppScope();
  const projectDir = scopeProjectDir(scope);
  const queryClient = useQueryClient();
  const dialogRef = useRef<HTMLDivElement>(null);
  const ruleRef = useRef<HTMLInputElement>(null);
  const [target, setTarget] = useState<EditableSettingsScope>("user");
  const [bucket, setBucket] = useState<PermissionBucket>("allow");
  const [rule, setRule] = useState("");
  const [preview, setPreview] = useState<SettingsMutationPreview<PermissionMutationOperation> | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setTarget(initial?.operationTarget?.scope ?? (scope.kind === "project" ? "project" : "user"));
    setBucket(initial?.bucket ?? "allow");
    setRule(initial?.rule ?? "");
    setPreview(null);
    setError(null);
  }, [initial, open, scope.kind]);
  useModalFocus({ open, dialogRef, initialFocusRef: ruleRef, onClose, canClose: !busy });

  const operation = useMemo<PermissionMutationOperation>(() => initial?.operationTarget
    ? {
        action: "update",
        scope: initial.operationTarget.scope,
        bucket: initial.bucket,
        index: initial.operationTarget.index,
        rule,
      }
    : { action: "create", scope: target, bucket, rule }, [bucket, initial, rule, target]);

  if (!open) return null;
  async function review() {
    if (!rule.trim() || busy) return;
    setBusy(true); setError(null);
    try {
      setPreview(await previewPermissionOperation(operation, projectDir));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not prepare this permission rule.");
    } finally { setBusy(false); }
  }
  async function apply() {
    if (!preview || busy) return;
    setBusy(true); setError(null);
    try {
      await applyPermissionOperation(preview, projectDir);
      await queryClient.invalidateQueries({ queryKey: ["permissions"] });
      onClose();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not apply this permission rule.");
    } finally { setBusy(false); }
  }

  return <div className="fixed inset-0 z-[var(--z-dialog)] flex items-center justify-center bg-black/40 p-4"
    onMouseDown={(event) => { if (!busy && event.target === event.currentTarget) onClose(); }}>
    <div ref={dialogRef} role="dialog" tabIndex={-1} aria-modal="true" aria-labelledby="permission-editor-title"
      className="flex max-h-[min(720px,calc(100vh-32px))] w-[min(620px,calc(100vw-32px))] min-h-0 flex-col overflow-hidden rounded-modal border border-border bg-bg-raised shadow-[var(--shadow-high)]">
      <div className="flex items-start gap-3 border-b border-border-subtle px-5 py-4">
        <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-control bg-bg-active text-text-muted"><ShieldCheck size={16} /></span>
        <div className="min-w-0"><h2 id="permission-editor-title" className="text-title font-semibold text-text">{initial ? "Edit permission rule" : "Add permission rule"}</h2>
          <p className="mt-1 text-xs leading-5 text-text-faint">Rules apply live and merge across scopes. Deny always wins, then Ask, then Allow.</p></div>
      </div>
      {preview ? <SettingsReview preview={preview} busy={busy} error={error}
        onBack={() => { setPreview(null); setError(null); }} onApply={() => void apply()} /> : <>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          {!initial && scope.kind === "project" ? <div className="mb-4 grid grid-cols-2 rounded-control border border-border bg-bg-app p-0.5">
            {(["project", "local"] as const).map((option) => <button key={option} type="button" aria-pressed={target === option}
              onClick={() => setTarget(option)} className={`h-8 rounded-[5px] text-xs font-medium active:scale-[0.98] ${target === option ? "bg-bg-active text-text" : "text-text-faint hover:text-text-muted"}`}>
              {option === "project" ? "Project · shared" : "Local · private"}
            </button>)}
          </div> : null}
          <Field label="Decision" htmlFor="permission-bucket">
            <div className="relative"><ChevronDown size={14} className="pointer-events-none absolute right-3 top-1/2 z-10 -translate-y-1/2 text-text-faint" />
              <select id="permission-bucket" value={bucket} disabled={Boolean(initial)}
                onChange={(event) => setBucket(event.target.value as PermissionBucket)}
                className="touch-control h-9 w-full appearance-none rounded-control border border-border bg-bg-app pl-2.5 pr-9 text-ui text-text focus:border-border-strong focus:outline-none disabled:opacity-60">
                <option value="allow">Allow · run silently</option><option value="ask">Ask · always prompt</option><option value="deny">Deny · always block</option>
              </select></div>
          </Field>
          <Field label="Rule" htmlFor="permission-rule" className="mt-4">
            <input ref={ruleRef} id="permission-rule" value={rule} onChange={(event) => setRule(event.target.value)}
              placeholder="Bash(npm run test:*)"
              className="touch-control h-9 w-full rounded-control border border-border bg-bg-app px-2.5 font-mono text-ui text-text placeholder:text-text-faint focus:border-border-strong focus:outline-none" />
          </Field>
          <div className="mt-3 rounded-control border border-border-subtle bg-bg-app px-3 py-2 text-[11px] leading-5 text-text-faint">
            Keep the original escaping exactly as Claude wrote it. Project rules cannot remove or narrow a Global allow; add a Deny rule when you need a cross-scope boundary.
          </div>
          {bucket === "allow" ? <div className="mt-3 rounded-control border border-warn/30 px-3 py-2 text-[11px] leading-5 text-warn">
            Allow grants capability without a prompt. Broad interpreter and Agent rules are ignored in Auto mode, and protected paths remain protected.
          </div> : null}
          {error ? <p role="alert" className="mt-3 text-xs leading-5 text-danger">{error}</p> : null}
        </div>
        <div className="flex flex-none justify-end gap-2 border-t border-border-subtle px-5 py-3">
          <button type="button" disabled={busy} onClick={onClose}
            className="touch-control h-9 rounded-control border border-border px-3.5 text-ui text-text-muted active:scale-[0.97] disabled:opacity-60">Cancel</button>
          <button type="button" disabled={!rule.trim() || busy} onClick={() => void review()}
            className="touch-control h-9 rounded-control bg-primary px-3.5 text-ui font-medium text-primary-fg active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-60">{busy ? "Preparing…" : "Review change"}</button>
        </div>
      </>}
    </div>
  </div>;
}

function Field({ label, htmlFor, className = "", children }: { label: string; htmlFor: string; className?: string; children: ReactNode }) {
  return <div className={className}><label htmlFor={htmlFor} className="mb-1.5 block text-xs text-text-faint">{label}</label>{children}</div>;
}
