import { useQueryClient } from "@tanstack/react-query";
import { ChevronDown, Cpu } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { scopeProjectDir, useAppScope } from "../../contexts/ScopeContext";
import { useModalFocus } from "../../hooks/useModalFocus";
import type { EditableSettingsScope } from "../../lib/hooks-api";
import {
  applyModelOperation,
  previewModelOperation,
  type ModelKey,
  type ModelMutationOperation,
  type ModelSettingItem,
} from "../../lib/model-api";
import type { SettingsMutationPreview } from "../../lib/settings-operations-api";
import { SettingsReview } from "../settings/SettingsReview";

export function ModelEditorModal({ open, item, onClose }: { open: boolean; item?: ModelSettingItem; onClose: () => void }) {
  const { scope } = useAppScope();
  const projectDir = scopeProjectDir(scope);
  const queryClient = useQueryClient();
  const dialogRef = useRef<HTMLDivElement>(null);
  const valueRef = useRef<HTMLInputElement>(null);
  const [target, setTarget] = useState<EditableSettingsScope>("user");
  const [value, setValue] = useState("");
  const [booleanState, setBooleanState] = useState<"default" | "true" | "false">("default");
  const [preview, setPreview] = useState<SettingsMutationPreview<ModelMutationOperation> | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !item) return;
    const winningScope = item.sources.find((source) => source.winner)?.scope;
    const initialTarget = scope.kind === "project"
      ? winningScope === "local" || winningScope === "project" ? winningScope : "project"
      : "user";
    setTarget(initialTarget);
    setEditorValue(item, initialTarget, setValue, setBooleanState);
    setPreview(null); setError(null);
  }, [item, open, scope.kind]);
  useModalFocus({ open, dialogRef, initialFocusRef: valueRef, onClose, canClose: !busy });

  const operation = useMemo<ModelMutationOperation | null>(() => {
    if (!item) return null;
    if (item.key === "alwaysThinkingEnabled" || item.key === "fastMode") {
      return booleanState === "default"
        ? { action: "remove", scope: target, key: item.key }
        : { action: "set", scope: target, key: item.key, value: booleanState === "true" };
    }
    const parsed = parseEditValue(item.key, value);
    return parsed.remove
      ? { action: "remove", scope: target, key: item.key }
      : { action: "set", scope: target, key: item.key, value: parsed.value };
  }, [booleanState, item, target, value]);
  if (!open || !item || !operation) return null;

  async function review() {
    if (busy) return;
    setBusy(true); setError(null);
    try { setPreview(await previewModelOperation(operation!, projectDir)); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Could not prepare this model change."); }
    finally { setBusy(false); }
  }
  async function apply() {
    if (!preview || busy) return;
    setBusy(true); setError(null);
    try {
      await applyModelOperation(preview, projectDir);
      await queryClient.invalidateQueries({ queryKey: ["model"] });
      onClose();
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not apply this model change."); }
    finally { setBusy(false); }
  }
  const canReview = operation.action === "remove" || value.trim() || isBooleanKey(item.key);

  return <div className="fixed inset-0 z-[var(--z-dialog)] flex items-center justify-center bg-black/40 p-4"
    onMouseDown={(event) => { if (!busy && event.target === event.currentTarget) onClose(); }}>
    <div ref={dialogRef} role="dialog" tabIndex={-1} aria-modal="true" aria-labelledby="model-editor-title"
      className="flex max-h-[min(720px,calc(100vh-32px))] w-[min(620px,calc(100vw-32px))] min-h-0 flex-col overflow-hidden rounded-modal border border-border bg-bg-raised shadow-[var(--shadow-high)]">
      <div className="flex items-start gap-3 border-b border-border-subtle px-5 py-4"><span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-control bg-bg-active text-text-muted"><Cpu size={16} /></span>
        <div><h2 id="model-editor-title" className="text-title font-semibold text-text">Edit {labelFor(item.key)}</h2><p className="mt-1 text-xs leading-5 text-text-faint">{item.note}</p></div></div>
      {preview ? <SettingsReview preview={preview} busy={busy} error={error} onBack={() => { setPreview(null); setError(null); }} onApply={() => void apply()} /> : <>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          {scope.kind === "project" ? <div className="mb-4 grid grid-cols-2 rounded-control border border-border bg-bg-app p-0.5">
            {(["project", "local"] as const).map((option) => <button key={option} type="button" aria-pressed={target === option}
              onClick={() => {
                setTarget(option);
                setEditorValue(item, option, setValue, setBooleanState);
              }} className={`h-8 rounded-[5px] text-xs font-medium active:scale-[0.98] ${target === option ? "bg-bg-active text-text" : "text-text-faint hover:text-text-muted"}`}>
              {option === "project" ? "Project · shared" : "Local · private"}
            </button>)}</div> : null}
          {isBooleanKey(item.key) ? <Field label="Configured value" htmlFor="model-boolean"><div className="relative"><ChevronDown size={14} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-text-faint" />
            <select id="model-boolean" value={booleanState} onChange={(event) => setBooleanState(event.target.value as "default" | "true" | "false")}
              className="touch-control h-9 w-full appearance-none rounded-control border border-border bg-bg-app pl-2.5 pr-9 text-ui text-text focus:outline-none">
              <option value="default">Inherited default{item.key === "alwaysThinkingEnabled" ? " · enabled" : ""}</option>
              <option value="true">Enabled</option><option value="false">Disabled</option>
            </select></div></Field>
          : item.key === "effortLevel" ? <Field label="Persisted effort" htmlFor="model-effort"><div className="relative"><ChevronDown size={14} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-text-faint" />
            <select id="model-effort" value={value || "high"} onChange={(event) => setValue(event.target.value)}
              className="touch-control h-9 w-full appearance-none rounded-control border border-border bg-bg-app pl-2.5 pr-9 text-ui text-text focus:outline-none">
              <option value="low">low</option><option value="medium">medium</option><option value="high">high</option><option value="xhigh">xhigh</option>
            </select></div></Field>
          : <Field label={inputLabel(item.key)} htmlFor="model-value">
            {isMultiline(item.key) ? <textarea id="model-value" value={value} onChange={(event) => setValue(event.target.value)}
              placeholder={placeholder(item.key)} className="min-h-36 w-full resize-y rounded-control border border-border bg-bg-app px-2.5 py-2 font-mono text-ui leading-5 text-text placeholder:text-text-faint focus:outline-none" />
            : <input ref={valueRef} id="model-value" value={value} onChange={(event) => setValue(event.target.value)}
              placeholder={placeholder(item.key)} className="touch-control h-9 w-full rounded-control border border-border bg-bg-app px-2.5 font-mono text-ui text-text placeholder:text-text-faint focus:outline-none" />}</Field>}
          {item.key === "fallbackModel" ? <div className="mt-3 rounded-control border border-warn/30 px-3 py-2 text-[11px] leading-5 text-warn">This list does not merge. A Project or Local value replaces the complete lower-scope fallback chain.</div> : null}
          {item.key === "model" ? <div className="mt-3 rounded-control border border-border-subtle bg-bg-app px-3 py-2 text-[11px] leading-5 text-text-faint">Aliases such as <span className="font-mono">sonnet</span> float with new releases. Full <span className="font-mono">claude-*</span> ids pin a model version.</div> : null}
          {error ? <p role="alert" className="mt-3 text-xs leading-5 text-danger">{error}</p> : null}
        </div>
        <div className="flex flex-none justify-end gap-2 border-t border-border-subtle px-5 py-3">
          <button type="button" disabled={busy} onClick={onClose} className="touch-control h-9 rounded-control border border-border px-3.5 text-ui text-text-muted active:scale-[0.97] disabled:opacity-60">Cancel</button>
          <button type="button" disabled={!canReview || busy} onClick={() => void review()}
            className="touch-control h-9 rounded-control bg-primary px-3.5 text-ui font-medium text-primary-fg active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-60">{busy ? "Preparing…" : "Review change"}</button>
        </div>
      </>}
    </div>
  </div>;
}

function parseEditValue(key: ModelKey, value: string): { remove: boolean; value?: unknown } {
  if (!value.trim()) return { remove: true };
  if (key === "fallbackModel" || key === "availableModels") {
    return { remove: false, value: value.split("\n").map((entry) => entry.trim()).filter(Boolean) };
  }
  if (key === "modelOverrides") {
    return {
      remove: false,
      value: Object.fromEntries(value.split("\n").map((line) => line.split("=")).filter((parts) => parts.length >= 2)
        .map(([from, ...rest]) => [from!.trim(), rest.join("=").trim()])),
    };
  }
  return { remove: false, value: value.trim() };
}
function formatEditValue(key: ModelKey, value: unknown) {
  if (value === undefined) return "";
  if (key === "fallbackModel" || key === "availableModels") return Array.isArray(value) ? value.join("\n") : "";
  if (key === "modelOverrides" && typeof value === "object" && value) return Object.entries(value).map(([from, to]) => `${from}=${String(to)}`).join("\n");
  return String(value);
}
function setEditorValue(
  item: ModelSettingItem,
  target: EditableSettingsScope,
  setValue: (value: string) => void,
  setBooleanState: (value: "default" | "true" | "false") => void,
) {
  const directValue = item.sources.find((source) => source.scope === target)?.value;
  setValue(formatEditValue(item.key, directValue));
  setBooleanState(typeof directValue === "boolean" ? String(directValue) as "true" | "false" : "default");
}
function isBooleanKey(key: ModelKey) { return key === "alwaysThinkingEnabled" || key === "fastMode"; }
function isMultiline(key: ModelKey) { return key === "fallbackModel" || key === "availableModels" || key === "modelOverrides"; }
function labelFor(key: ModelKey) {
  return ({ model: "primary model", fallbackModel: "fallback chain", advisorModel: "advisor model", effortLevel: "effort", alwaysThinkingEnabled: "extended thinking", fastMode: "fast mode", availableModels: "available models", modelOverrides: "model overrides" } as const)[key];
}
function inputLabel(key: ModelKey) { return key === "modelOverrides" ? "Mappings · source=provider id" : isMultiline(key) ? "Models · one per line" : "Configured value"; }
function placeholder(key: ModelKey) { return key === "model" ? "sonnet" : key === "fallbackModel" ? "sonnet\nhaiku" : key === "modelOverrides" ? "claude-opus-4-8=provider-model-id" : "claude-* or alias"; }
function Field({ label, htmlFor, children }: { label: string; htmlFor: string; children: ReactNode }) { return <div><label htmlFor={htmlFor} className="mb-1.5 block text-xs text-text-faint">{label}</label>{children}</div>; }
