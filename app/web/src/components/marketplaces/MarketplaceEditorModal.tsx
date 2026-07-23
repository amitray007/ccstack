import { ChevronDown, Store } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { scopeProjectDir, useAppScope } from "../../contexts/ScopeContext";
import { useModalFocus } from "../../hooks/useModalFocus";
import {
  applyMarketplaceMutation,
  previewMarketplaceMutation,
  type MarketplaceDeclaration,
  type MarketplaceItem,
  type MarketplaceMutationOperation,
  type MarketplaceScope,
} from "../../lib/marketplaces-api";
import type { SettingsMutationPreview } from "../../lib/settings-operations-api";
import { SettingsReview } from "../settings/SettingsReview";

export interface MarketplaceEditorIntent {
  mode: "add" | "edit" | "remove";
  item?: MarketplaceItem;
  declaration?: MarketplaceDeclaration;
}

export function MarketplaceEditorModal({ intent, onClose }: {
  intent: MarketplaceEditorIntent | null;
  onClose: () => void;
}) {
  const { scope } = useAppScope();
  const projectDir = scopeProjectDir(scope);
  const queryClient = useQueryClient();
  const dialogRef = useRef<HTMLDivElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const [target, setTarget] = useState<MarketplaceScope>("user");
  const [name, setName] = useState("");
  const [kind, setKind] = useState("github");
  const [location, setLocation] = useState("");
  const [ref, setRef] = useState("");
  const [preview, setPreview] =
    useState<SettingsMutationPreview<MarketplaceMutationOperation> | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!intent) return;
    const nextTarget = scope.kind === "project"
      ? intent.declaration?.scope === "local" ? "local" : "project"
      : "user";
    const source = record(intent.declaration?.value.source);
    const nextKind = string(source?.source) ?? "github";
    setTarget(nextTarget);
    setName(intent.item?.name ?? "");
    setKind(nextKind);
    setLocation(sourceLocation(source, nextKind));
    setRef(string(source?.ref) ?? "");
    setPreview(null);
    setError(null);
  }, [intent, scope.kind]);

  useModalFocus({
    open: intent !== null,
    dialogRef,
    initialFocusRef: nameRef,
    onClose,
    canClose: !busy,
  });

  const operation = useMemo<MarketplaceMutationOperation | null>(() => {
    if (!intent || !name) return null;
    if (intent.mode === "remove") return { action: "remove", scope: target, name };
    if (!location.trim()) return null;
    const source: Record<string, unknown> = { source: kind };
    if (kind === "github") source.repo = location.trim();
    else if (kind === "npm") source.package = location.trim();
    else if (kind === "directory") source.path = location.trim();
    else source.url = location.trim();
    if (ref.trim()) source.ref = ref.trim();
    return { action: "set", scope: target, name, source };
  }, [intent, kind, location, name, ref, target]);

  if (!intent) return null;

  async function review() {
    if (!operation || busy) return;
    setBusy(true);
    setError(null);
    try {
      setPreview(await previewMarketplaceMutation(operation, projectDir));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not prepare this marketplace.");
    } finally {
      setBusy(false);
    }
  }

  async function apply() {
    if (!preview || busy) return;
    setBusy(true);
    setError(null);
    try {
      await applyMarketplaceMutation(preview, projectDir);
      await queryClient.invalidateQueries();
      onClose();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not apply this marketplace.");
    } finally {
      setBusy(false);
    }
  }

  const title = intent.mode === "add"
    ? "Add marketplace"
    : intent.mode === "remove"
      ? `Remove ${intent.item?.name ?? name}`
      : `Edit ${intent.item?.name ?? name}`;

  return <div
    className="fixed inset-0 z-[var(--z-dialog)] flex items-center justify-center bg-black/40 p-4"
    onMouseDown={(event) => {
      if (!busy && event.target === event.currentTarget) onClose();
    }}
  >
    <div ref={dialogRef} role="dialog" tabIndex={-1} aria-modal="true"
      aria-labelledby="marketplace-editor-title"
      className="flex max-h-[min(720px,calc(100vh-32px))] w-[min(620px,calc(100vw-32px))] min-h-0 flex-col overflow-hidden rounded-modal border border-border bg-bg-raised shadow-[var(--shadow-high)]">
      <div className="flex items-start gap-3 border-b border-border-subtle px-5 py-4">
        <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-control bg-bg-active text-text-muted">
          <Store size={16} />
        </span>
        <div className="min-w-0">
          <h2 id="marketplace-editor-title" className="text-title font-semibold text-text">{title}</h2>
          <p className="mt-1 text-xs leading-5 text-text-faint">
            This changes the scoped declaration. Claude registers or refreshes the catalog when plugins reload or a new session starts.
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
          {scope.kind === "project" ? <ScopeTabs target={target} onChange={setTarget} /> : null}

          <Field label="Marketplace name" htmlFor="marketplace-name">
            <input ref={nameRef} id="marketplace-name" value={name}
              disabled={intent.mode !== "add"}
              onChange={(event) => setName(event.target.value)}
              placeholder="team-tools"
              className="touch-control h-9 w-full rounded-control border border-border bg-bg-app px-3 font-mono text-ui text-text focus:border-border-strong focus:outline-none disabled:opacity-70" />
          </Field>

          {intent.mode === "remove" ? <div className="mt-4 rounded-panel border border-danger/30 px-3.5 py-3 text-xs leading-5 text-danger">
            This removes only the {scopeName(target)} declaration. It does not directly delete Claude's user-level clone or plugin cache.
          </div> : <>
            <Field label="Source type" htmlFor="marketplace-kind" className="mt-4">
              <div className="relative">
                <ChevronDown size={14} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-text-faint" />
                <select id="marketplace-kind" value={kind}
                  onChange={(event) => setKind(event.target.value)}
                  className="touch-control h-9 w-full appearance-none rounded-control border border-border bg-bg-app pl-3 pr-9 text-ui text-text focus:border-border-strong focus:outline-none">
                  <option value="github">GitHub repository</option>
                  <option value="git">Git URL</option>
                  <option value="url">Marketplace JSON URL</option>
                  <option value="directory">Local directory</option>
                  <option value="npm">npm package</option>
                </select>
              </div>
            </Field>
            <Field label={locationLabel(kind)} htmlFor="marketplace-location" className="mt-4">
              <input id="marketplace-location" value={location}
                onChange={(event) => setLocation(event.target.value)}
                placeholder={locationPlaceholder(kind)}
                className="touch-control h-9 w-full rounded-control border border-border bg-bg-app px-3 font-mono text-ui text-text focus:border-border-strong focus:outline-none" />
            </Field>
            {kind === "github" || kind === "git" ? <Field label="Ref (optional)" htmlFor="marketplace-ref" className="mt-4">
              <input id="marketplace-ref" value={ref}
                onChange={(event) => setRef(event.target.value)}
                placeholder="main, v2.0, or a commit"
                className="touch-control h-9 w-full rounded-control border border-border bg-bg-app px-3 font-mono text-ui text-text focus:border-border-strong focus:outline-none" />
            </Field> : null}
            <p className="mt-3 text-[11px] leading-5 text-text-faint">
              Credentials are intentionally unsupported. Configure private repository access outside ccstack.
            </p>
          </>}
          {error ? <p role="alert" className="mt-3 text-xs leading-5 text-danger">{error}</p> : null}
        </div>
        <div className="flex flex-none justify-end gap-2 border-t border-border-subtle px-5 py-3">
          <button type="button" disabled={busy} onClick={onClose}
            className="touch-control h-9 rounded-control border border-border px-3.5 text-ui text-text-muted hover:border-border-strong disabled:opacity-50">
            Cancel
          </button>
          <button type="button" disabled={!operation || busy} onClick={() => void review()}
            className="touch-control h-9 rounded-control bg-primary px-4 text-ui font-medium text-primary-fg active:scale-[0.97] disabled:opacity-50">
            Review change
          </button>
        </div>
      </>}
    </div>
  </div>;
}

function ScopeTabs({ target, onChange }: {
  target: MarketplaceScope;
  onChange: (scope: MarketplaceScope) => void;
}) {
  return <div className="mb-4 grid grid-cols-2 rounded-control border border-border-subtle bg-bg-app p-1">
    {(["project", "local"] as const).map((value) => <button key={value} type="button"
      onClick={() => onChange(value)}
      className={`touch-control h-8 rounded-control text-xs ${
        target === value ? "bg-bg-active font-medium text-text" : "text-text-faint hover:text-text-muted"
      }`}>
      {value === "project" ? "Project · shared" : "Local · private"}
    </button>)}
  </div>;
}

function Field({ label, htmlFor, className = "", children }: {
  label: string;
  htmlFor: string;
  className?: string;
  children: ReactNode;
}) {
  return <div className={className}>
    <label htmlFor={htmlFor} className="mb-1.5 block text-xs text-text-faint">{label}</label>
    {children}
  </div>;
}

function record(value: unknown): Record<string, unknown> | undefined {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}
function string(value: unknown) {
  return typeof value === "string" ? value : undefined;
}
function sourceLocation(source: Record<string, unknown> | undefined, kind: string) {
  return string(kind === "github" ? source?.repo : kind === "npm" ? source?.package : source?.url)
    ?? string(source?.path)
    ?? "";
}
function locationLabel(kind: string) {
  return kind === "github" ? "Repository"
    : kind === "npm" ? "Package"
      : kind === "directory" ? "Directory"
        : "URL";
}
function locationPlaceholder(kind: string) {
  if (kind === "github") return "owner/repository";
  if (kind === "npm") return "@scope/package";
  if (kind === "directory") return "/absolute/path/to/marketplace";
  if (kind === "url") return "https://example.com/marketplace.json";
  return "https://example.com/plugins.git";
}
function scopeName(scope: MarketplaceScope) {
  return scope === "user" ? "Global" : scope === "project" ? "Project" : "Local";
}
