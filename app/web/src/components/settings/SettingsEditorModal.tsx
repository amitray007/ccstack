import { useQueryClient } from "@tanstack/react-query";
import { Braces, ChevronDown, Settings2 } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { scopeProjectDir, useAppScope } from "../../contexts/ScopeContext";
import { useModalFocus } from "../../hooks/useModalFocus";
import type { EditableSettingsScope } from "../../lib/hooks-api";
import {
  applySettingsMutation,
  previewSettingsMutation,
  type SettingsCatalogItem,
  type SettingsListItem,
  type SettingsMutationOperation,
  type SettingsSourceValue,
} from "../../lib/settings-api";
import type { SettingsMutationPreview } from "../../lib/settings-operations-api";
import { SettingsReview } from "./SettingsReview";

export interface SettingsEditorIntent {
  mode: "add" | "edit" | "remove";
  item?: SettingsListItem;
  source?: SettingsSourceValue;
}

export function SettingsEditorModal({ intent, catalog, configured = [], onClose }: {
  intent: SettingsEditorIntent | null;
  catalog: SettingsCatalogItem[];
  configured?: SettingsListItem[];
  onClose: () => void;
}) {
  const { scope } = useAppScope();
  const projectDir = scopeProjectDir(scope);
  const queryClient = useQueryClient();
  const dialogRef = useRef<HTMLDivElement>(null);
  const valueRef = useRef<HTMLTextAreaElement>(null);
  const [key, setKey] = useState("");
  const [target, setTarget] = useState<EditableSettingsScope>("user");
  const [draft, setDraft] = useState("true");
  const [preview, setPreview] =
    useState<SettingsMutationPreview<SettingsMutationOperation> | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const open = intent !== null;
  useEffect(() => {
    if (!intent) return;
    const initialTarget = scope.kind === "project"
      ? intent.source?.scope === "local" ? "local" : "project"
      : "user";
    const initialKey = intent.item?.key ?? firstWritableKey(catalog, initialTarget, configured);
    setTarget(initialTarget);
    setKey(initialKey);
    setDraft(initialDraft(intent, initialTarget));
    setPreview(null);
    setError(null);
  }, [catalog, configured, intent, scope.kind]);
  useModalFocus({
    open,
    dialogRef,
    initialFocusRef: valueRef,
    onClose,
    canClose: !busy,
  });

  const selectedCatalog = useMemo(
    () => catalog.find((item) => item.key === key),
    [catalog, key],
  );
  const operation = useMemo<SettingsMutationOperation | null>(() => {
    if (!intent || !key) return null;
    if (intent.mode === "remove") return { action: "remove", scope: target, key };
    try {
      return { action: "set", scope: target, key, value: JSON.parse(draft) as unknown };
    } catch {
      return null;
    }
  }, [draft, intent, key, target]);

  if (!intent) return null;

  async function review() {
    if (!operation || busy) return;
    setBusy(true);
    setError(null);
    try {
      setPreview(await previewSettingsMutation(operation, projectDir));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not prepare this setting.");
    } finally {
      setBusy(false);
    }
  }

  async function apply() {
    if (!preview || busy) return;
    setBusy(true);
    setError(null);
    try {
      await applySettingsMutation(preview, projectDir);
      await queryClient.invalidateQueries();
      onClose();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not apply this setting.");
    } finally {
      setBusy(false);
    }
  }

  const title = intent.mode === "add"
    ? "Add setting"
    : intent.mode === "remove"
      ? `Remove ${intent.item?.label ?? key}`
      : `Edit ${intent.item?.label ?? key}`;

  return <div
    className="fixed inset-0 z-[var(--z-dialog)] flex items-center justify-center bg-black/40 p-4"
    onMouseDown={(event) => {
      if (!busy && event.target === event.currentTarget) onClose();
    }}
  >
    <div
      ref={dialogRef}
      role="dialog"
      tabIndex={-1}
      aria-modal="true"
      aria-labelledby="settings-editor-title"
      className="flex max-h-[min(760px,calc(100vh-32px))] w-[min(680px,calc(100vw-32px))] min-h-0 flex-col overflow-hidden rounded-modal border border-border bg-bg-raised shadow-[var(--shadow-high)]"
    >
      <div className="flex items-start gap-3 border-b border-border-subtle px-5 py-4">
        <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-control bg-bg-active text-text-muted">
          <Settings2 size={16} />
        </span>
        <div className="min-w-0">
          <h2 id="settings-editor-title" className="text-title font-semibold text-text">{title}</h2>
          <p className="mt-1 text-xs leading-5 text-text-faint">
            {selectedCatalog?.description ?? "Set one top-level key without rewriting unrelated settings."}
          </p>
        </div>
      </div>

      {preview
        ? <SettingsReview
            preview={preview}
            busy={busy}
            error={error}
            onBack={() => { setPreview(null); setError(null); }}
            onApply={() => void apply()}
          />
        : <>
          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
            {scope.kind === "project" ? <ScopeTabs
              target={target}
              onChange={(next) => {
                setTarget(next);
                if (
                  intent.mode === "add"
                  && (!selectedCatalog || !catalogAvailable(selectedCatalog, next, configured))
                ) {
                  setKey(firstWritableKey(catalog, next, configured));
                }
                if (intent.item && intent.mode === "edit") {
                  setDraft(initialDraft(intent, next));
                }
              }}
            /> : null}

            <Field label="Setting" htmlFor="settings-key">
              <div className="relative">
                <ChevronDown size={14} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-text-faint" />
                <select
                  id="settings-key"
                  value={key}
                  disabled={intent.mode !== "add"}
                  onChange={(event) => setKey(event.target.value)}
                  className="touch-control h-9 w-full appearance-none rounded-control border border-border bg-bg-app pl-2.5 pr-9 font-mono text-ui text-text focus:outline-none disabled:opacity-70"
                >
                  {groupCatalog(catalog).map(([category, items]) => <optgroup key={category} label={category}>
                    {items
                      .filter((item) => catalogAvailable(item, target, configured))
                      .map((item) => <option key={item.key} value={item.key}>{item.key}</option>)}
                  </optgroup>)}
                </select>
              </div>
            </Field>

            <div className="mt-4 grid grid-cols-2 gap-3 max-[520px]:grid-cols-1">
              <Meta label="Category" value={selectedCatalog?.category ?? "Other"} />
              <Meta label="Effect" value={effectLabel(selectedCatalog?.effect)} />
            </div>

            {intent.mode === "remove" ? <div className="mt-4 rounded-panel border border-danger/30 px-3.5 py-3 text-xs leading-5 text-danger">
              This removes only the <b className="font-medium">{scopeLabel(target)}</b> opinion.
              Inherited values from other scopes remain active.
            </div> : <div className="mt-4">
              <label htmlFor="settings-value" className="mb-1.5 flex items-center gap-2 text-xs text-text-faint">
                <Braces size={13} /> JSON value
              </label>
              <textarea
                ref={valueRef}
                id="settings-value"
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                spellCheck={false}
                className="min-h-44 w-full resize-y rounded-control border border-border bg-bg-app px-3 py-2.5 font-mono text-xs leading-5 text-text focus:border-border-strong focus:outline-none"
              />
              {!operation ? <p className="mt-1.5 text-[11px] leading-5 text-danger">
                Enter valid JSON: strings need quotes, while booleans and numbers do not.
              </p> : null}
              {intent.item?.valueHidden ? <p className="mt-2 text-[11px] leading-5 text-warn">
                Hidden values cannot be edited here because the browser never receives them.
              </p> : null}
            </div>}

            {selectedCatalog?.dedicatedSurface ? <div className="mt-4 rounded-control border border-border-subtle bg-bg-app px-3 py-2 text-[11px] leading-5 text-text-faint">
              A richer editor also exists on <b className="font-medium text-text-muted">{selectedCatalog.dedicatedSurface}</b>.
              This form is the exact JSON fallback.
            </div> : null}
            {error ? <p role="alert" className="mt-3 text-xs leading-5 text-danger">{error}</p> : null}
          </div>
          <div className="flex flex-none justify-end gap-2 border-t border-border-subtle px-5 py-3">
            <button type="button" disabled={busy} onClick={onClose}
              className="touch-control h-9 rounded-control border border-border px-3.5 text-ui text-text-muted active:scale-[0.97] disabled:opacity-60">
              Cancel
            </button>
            <button
              type="button"
              disabled={!operation || busy || (intent.item?.valueHidden && intent.mode === "edit")}
              onClick={() => void review()}
              className={`touch-control h-9 rounded-control px-3.5 text-ui font-medium active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50 ${
                intent.mode === "remove"
                  ? "bg-danger text-white"
                  : "bg-primary text-primary-fg"
              }`}
            >
              {busy ? "Preparing…" : "Review change"}
            </button>
          </div>
        </>}
    </div>
  </div>;
}

function ScopeTabs({ target, onChange }: {
  target: EditableSettingsScope;
  onChange: (target: "project" | "local") => void;
}) {
  return <div className="mb-4 grid grid-cols-2 rounded-control border border-border bg-bg-app p-0.5">
    {(["project", "local"] as const).map((option) => <button
      key={option}
      type="button"
      aria-pressed={target === option}
      onClick={() => onChange(option)}
      className={`h-8 rounded-[5px] text-xs font-medium active:scale-[0.98] ${
        target === option ? "bg-bg-active text-text" : "text-text-faint hover:text-text-muted"
      }`}
    >
      {option === "project" ? "Project · shared" : "Local · private"}
    </button>)}
  </div>;
}

function initialDraft(intent: SettingsEditorIntent, target: EditableSettingsScope) {
  if (intent.mode === "add") return "true";
  const source = intent.item?.sources.find((entry) => entry.scope === target);
  if (!source || intent.item?.valueHidden) return "null";
  return JSON.stringify(source.value, null, 2) ?? "null";
}

function firstWritableKey(
  catalog: SettingsCatalogItem[],
  scope: EditableSettingsScope,
  configured: SettingsListItem[],
) {
  return catalog.find((item) =>
    catalogAvailable(item, scope, configured)
  )?.key ?? "";
}

function catalogAvailable(
  item: SettingsCatalogItem,
  scope: EditableSettingsScope,
  configured: SettingsListItem[],
) {
  return item.genericEditable
    && !item.unavailableScopes.includes(scope)
    && !configured.some((setting) =>
      setting.key === item.key && setting.sources.some((source) => source.scope === scope)
    );
}

function groupCatalog(catalog: SettingsCatalogItem[]) {
  const grouped = new Map<string, SettingsCatalogItem[]>();
  for (const item of catalog) {
    const values = grouped.get(item.category) ?? [];
    values.push(item);
    grouped.set(item.category, values);
  }
  return [...grouped.entries()];
}

function effectLabel(effect?: SettingsCatalogItem["effect"]) {
  if (!effect) return "Unknown";
  return {
    live: "Applies live",
    "reload-plugins": "Reload plugins",
    "model-command": "/model or new session",
    clear: "/clear",
    "new-session": "New session",
    startup: "Next startup",
    "next-worktree": "Next worktree",
    none: "No runtime effect",
    unknown: "Unknown",
  }[effect];
}

function scopeLabel(scope: EditableSettingsScope) {
  return scope === "user" ? "Global" : scope === "project" ? "Project" : "Local";
}

function Field({ label, htmlFor, children }: {
  label: string;
  htmlFor: string;
  children: ReactNode;
}) {
  return <div>
    <label htmlFor={htmlFor} className="mb-1.5 block text-xs text-text-faint">{label}</label>
    {children}
  </div>;
}

function Meta({ label, value }: { label: string; value: string }) {
  return <div className="rounded-control border border-border-subtle bg-bg-app px-3 py-2">
    <div className="text-[10px] uppercase tracking-[0.1em] text-text-faint">{label}</div>
    <div className="mt-1 text-xs text-text-muted">{value}</div>
  </div>;
}
