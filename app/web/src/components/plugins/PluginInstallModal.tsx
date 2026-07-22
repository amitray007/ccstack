import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AlertTriangle, Check, Download, LoaderCircle, PackagePlus, Search, X } from "lucide-react";
import { useAppScope } from "../../contexts/ScopeContext";
import { useModalFocus } from "../../hooks/useModalFocus";
import { usePluginCatalog, usePluginInstall } from "../../hooks/usePluginCatalog";
import type { UndoToastState } from "../skills/UndoToast";
import type {
  CatalogPluginItem,
  PluginInstallPreview,
  PluginInstallScope,
} from "../../lib/plugins-api";
import { Chip } from "../skills/Chip";

export function PluginInstallModal({
  open,
  onClose,
  onToastRequest,
}: {
  open: boolean;
  onClose: () => void;
  onToastRequest: (toast: UndoToastState | null) => void;
}) {
  const { scope } = useAppScope();
  const catalog = usePluginCatalog(open);
  const { preview: previewInstall, apply: applyInstall } = usePluginInstall(onToastRequest);
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [installScope, setInstallScope] = useState<PluginInstallScope>(scope.kind === "user" ? "user" : "project");
  const [preview, setPreview] = useState<PluginInstallPreview | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setSelectedId(null);
    setPreview(null);
    setPreviewError(null);
    setInstallScope(scope.kind === "user" ? "user" : "project");
  }, [open, scope.kind]);

  const items = useMemo(() => catalog.data ?? [], [catalog.data]);
  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return items;
    return items.filter((item) => [
      item.displayName,
      item.name,
      item.marketplace,
      item.description,
      item.category,
      item.author,
    ].some((value) => value?.toLowerCase().includes(needle)));
  }, [items, query]);
  const selected = items.find((item) => item.id === selectedId) ?? null;
  const alreadyInstalled = selected
    ? installedInScope(selected, installScope, scope.kind === "project" ? scope.projectDir : undefined)
    : false;

  useEffect(() => {
    if (!open || !selected || alreadyInstalled) {
      setPreview(null);
      setPreviewError(null);
      return;
    }
    let cancelled = false;
    setChecking(true);
    setPreview(null);
    setPreviewError(null);
    previewInstall(selected.id, installScope).then((result) => {
      if (!cancelled) setPreview(result);
    }).catch((error: unknown) => {
      if (!cancelled) setPreviewError(error instanceof Error ? error.message : "Could not prepare this install.");
    }).finally(() => {
      if (!cancelled) setChecking(false);
    });
    return () => {
      cancelled = true;
    };
  }, [alreadyInstalled, installScope, open, previewInstall, selected]);

  useModalFocus({
    open,
    dialogRef,
    initialFocusRef: searchRef,
    onClose,
    canClose: !submitting,
  });
  if (!open) return null;

  async function install() {
    if (!preview) return;
    setSubmitting(true);
    setPreviewError(null);
    try {
      await applyInstall(preview);
      onClose();
    } catch (error) {
      setPreviewError(error instanceof Error ? error.message : "Could not install this plugin.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-[var(--z-dialog)] flex items-center justify-center bg-black/40 p-4"
      onMouseDown={(event) => {
        if (!submitting && event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        tabIndex={-1}
        aria-modal="true"
        aria-labelledby="plugin-install-title"
        className="flex max-h-[min(680px,calc(100vh-32px))] w-[min(780px,calc(100vw-32px))] min-h-0 flex-col overflow-hidden rounded-modal border border-border bg-bg-raised shadow-[var(--shadow-high)]"
      >
        <header className="flex min-h-14 shrink-0 items-center gap-3 border-b border-border-subtle px-4">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-control border border-border bg-bg-app text-text-muted">
            <PackagePlus aria-hidden="true" className="h-3.5 w-3.5" />
          </span>
          <div className="min-w-0 flex-1">
            <h2 id="plugin-install-title" className="text-title font-semibold text-text">Add plugin</h2>
            <p className="text-xs text-text-faint">From your registered Claude marketplaces</p>
          </div>
          <button
            type="button"
            aria-label="Close add plugin"
            disabled={submitting}
            onClick={onClose}
            className="touch-icon-target flex h-8 w-8 items-center justify-center rounded-control text-text-faint hover:bg-bg-active hover:text-text disabled:opacity-50"
          >
            <X aria-hidden="true" className="h-4 w-4" />
          </button>
        </header>

        <div className="shrink-0 border-b border-border-subtle p-3">
          <div className="flex h-8 items-center gap-2 rounded-control border border-border bg-bg-app px-2.5 text-text-faint focus-within:border-border-strong">
            <Search aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
            <input
              ref={searchRef}
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setSelectedId(null);
              }}
              placeholder="Search marketplace plugins…"
              className="min-w-0 flex-1 bg-transparent text-ui text-text placeholder:text-text-faint focus:outline-none"
            />
            <span className="text-[11px] tabular-nums text-text-faint">{filtered.length}</span>
          </div>
        </div>

        <div className="grid min-h-0 flex-1 grid-cols-[minmax(260px,0.9fr)_minmax(300px,1.1fr)] max-[700px]:grid-cols-1 max-[700px]:grid-rows-[minmax(150px,0.75fr)_minmax(280px,1.25fr)]">
          <div className="min-h-0 overflow-y-auto border-r border-border-subtle max-[700px]:border-b max-[700px]:border-r-0">
            {catalog.isLoading ? (
              <ModalMessage>Loading marketplace catalog…</ModalMessage>
            ) : catalog.isError ? (
              <ModalMessage danger>Could not load the marketplace catalog.</ModalMessage>
            ) : filtered.length === 0 ? (
              <ModalMessage>No plugins match this search.</ModalMessage>
            ) : filtered.map((item) => {
              const installed = installedInScope(
                item,
                installScope,
                scope.kind === "project" ? scope.projectDir : undefined,
              );
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSelectedId(item.id)}
                  className={`flex w-full items-start gap-2 border-b border-border-subtle px-3 py-2.5 text-left last:border-b-0 ${selectedId === item.id ? "bg-bg-active" : "hover:bg-bg-hover"}`}
                >
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2">
                      <span className="truncate text-ui font-medium text-text">{item.displayName}</span>
                      {installed ? <Chip variant="state">installed</Chip> : null}
                    </span>
                    <span className="mt-0.5 block truncate text-xs text-text-faint">{item.marketplace}</span>
                  </span>
                  {installed ? <Check aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 shrink-0 text-ok" /> : null}
                </button>
              );
            })}
          </div>

          <div className="min-h-0 overflow-y-auto p-4">
            {!selected ? (
              <div className="flex h-full min-h-48 flex-col items-center justify-center text-center">
                <PackagePlus aria-hidden="true" className="h-6 w-6 text-text-faint" />
                <p className="mt-2 text-ui text-text-muted">Choose a plugin to review its source and scope.</p>
              </div>
            ) : (
              <div>
                <div className="flex items-start gap-3">
                  <div className="min-w-0 flex-1">
                    <h3 className="text-title font-semibold text-text">{selected.displayName}</h3>
                    <p className="mt-0.5 break-all font-mono text-[11px] text-text-faint">{selected.id}</p>
                  </div>
                  {selected.category ? <Chip>{selected.category}</Chip> : null}
                </div>
                <section className="mt-4">
                  <p className="mb-1.5 text-[11px] font-medium uppercase tracking-[0.06em] text-text-faint">Install scope</p>
                  {scope.kind === "user" ? (
                    <div className="flex h-8 items-center rounded-control border border-border-subtle bg-bg-app px-2.5 text-xs text-text-muted">
                      User · available across projects
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 rounded-control border border-border bg-bg-app p-0.5">
                      {(["project", "local"] as const).map((target) => (
                        <button
                          key={target}
                          type="button"
                          aria-pressed={installScope === target}
                          onClick={() => setInstallScope(target)}
                          className={`h-7 rounded-[5px] text-xs font-medium capitalize ${installScope === target ? "bg-bg-active text-text" : "text-text-faint hover:text-text-muted"}`}
                        >
                          {target}
                        </button>
                      ))}
                    </div>
                  )}
                  {scope.kind === "project" ? (
                    <p className="mt-1.5 break-all font-mono text-[11px] leading-4 text-text-faint">{scope.projectDir}</p>
                  ) : null}
                </section>

                <div className="mt-4 overflow-hidden rounded-control border border-border-subtle bg-bg-app">
                  <InfoRow label="Marketplace">{selected.marketplace}</InfoRow>
                  <InfoRow label="Source">{selected.marketplaceSource}</InfoRow>
                  <InfoRow label="Version">{selected.version ?? "Resolved during install"}</InfoRow>
                  {selected.author ? <InfoRow label="Author">{selected.author}</InfoRow> : null}
                </div>

                <section className="mt-4">
                  <p className="mb-1.5 text-[11px] font-medium uppercase tracking-[0.06em] text-text-faint">About</p>
                  <p className="max-h-32 overflow-y-auto pr-1 text-ui leading-5 text-text-muted">
                    {selected.description ?? "This marketplace entry does not include a description."}
                  </p>
                </section>

                {alreadyInstalled ? (
                  <p className="mt-3 text-xs text-text-muted">Already installed in this exact scope.</p>
                ) : checking ? (
                  <p className="mt-3 flex items-center gap-2 text-xs text-text-faint">
                    <LoaderCircle aria-hidden="true" className="h-3.5 w-3.5 animate-spin" />
                    Checking install target…
                  </p>
                ) : null}
                {previewError ? <p role="alert" className="mt-3 text-xs leading-5 text-danger">{previewError}</p> : null}
              </div>
            )}
          </div>
        </div>

        <footer className="flex min-h-14 shrink-0 flex-wrap items-center gap-2 border-t border-border-subtle px-4 py-2">
          {selected && !alreadyInstalled ? (
            <p className="mr-auto flex max-w-[390px] items-start gap-1.5 text-[11px] leading-4 text-text-faint max-[520px]:w-full max-[520px]:max-w-none">
              <AlertTriangle aria-hidden="true" className="mt-0.5 h-3 w-3 shrink-0 text-warn" />
              No dry-run: marketplace code and declared dependencies install together. A new session is required.
            </p>
          ) : <span className="mr-auto" />}
          <div className="ml-auto flex items-center gap-2">
            <button
              type="button"
              disabled={submitting}
              onClick={onClose}
              className="touch-control h-8 rounded-control border border-border px-3 text-ui text-text-muted hover:border-border-strong hover:text-text disabled:opacity-60"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!preview || submitting || checking || alreadyInstalled}
              onClick={() => void install()}
              className="touch-control flex h-8 items-center gap-1.5 rounded-control bg-text px-3 text-ui font-medium text-bg-app hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {submitting ? <LoaderCircle aria-hidden="true" className="h-3.5 w-3.5 animate-spin" /> : <Download aria-hidden="true" className="h-3.5 w-3.5" />}
              {submitting ? "Installing…" : "Install plugin"}
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}

function installedInScope(
  item: CatalogPluginItem,
  scope: PluginInstallScope,
  projectDir: string | undefined,
) {
  return item.installedScopes.some((install) =>
    install.scope === scope &&
    (scope === "project" || scope === "local" ? install.projectPath === projectDir : true),
  );
}

function ModalMessage({ children, danger = false }: { children: ReactNode; danger?: boolean }) {
  return <p className={`p-6 text-center text-xs ${danger ? "text-danger" : "text-text-faint"}`}>{children}</p>;
}

function InfoRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-h-9 items-center justify-between gap-3 border-b border-border-subtle px-3 last:border-b-0">
      <span className="shrink-0 text-xs text-text-faint">{label}</span>
      <span className="min-w-0 break-all text-right text-xs text-text-muted">{children}</span>
    </div>
  );
}
