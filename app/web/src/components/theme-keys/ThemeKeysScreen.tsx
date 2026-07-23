import { useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Check, ChevronDown, Keyboard, Palette, Pencil, Plus, Trash2 } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useAppScope } from "../../contexts/ScopeContext";
import { useModalFocus } from "../../hooks/useModalFocus";
import { useThemeContent, useThemeKeys } from "../../hooks/useThemeKeys";
import {
  applyThemeKeysOperation,
  previewThemeKeysOperation,
  type ThemeItem,
  type ThemeKeysMutationOperation,
} from "../../lib/theme-keys-api";
import type { SettingsMutationPreview } from "../../lib/settings-operations-api";
import { CompactNav } from "../Nav";
import { ScopeSelector } from "../ScopeSelector";
import { AppearanceReviewModal } from "../appearance/AppearanceReviewModal";
import { RawConfigModal } from "../appearance/RawConfigModal";

const BASES = ["dark", "light", "dark-daltonized", "light-daltonized", "dark-ansi", "light-ansi"];

export function ThemeKeysScreen({ onSelectionChange, onNavigate }: {
  onSelectionChange: (selected: boolean) => void;
  panelCollapsed?: boolean;
  onNavigate: (label: string) => void;
}) {
  const { scope, selectGlobal } = useAppScope();
  const queryClient = useQueryClient();
  const data = useThemeKeys();
  const [tab, setTab] = useState<"themes" | "keys">("themes");
  const [editingTheme, setEditingTheme] = useState<ThemeItem | null>(null);
  const [newTheme, setNewTheme] = useState(false);
  const [editingKeys, setEditingKeys] = useState(false);
  const [preview, setPreview] = useState<SettingsMutationPreview<ThemeKeysMutationOperation> | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const content = useThemeContent(editingTheme?.id ?? null);
  useEffect(() => onSelectionChange(false), [onSelectionChange]);

  async function prepare(operation: ThemeKeysMutationOperation) {
    setBusy(true); setError(null);
    try { setPreview(await previewThemeKeysOperation(operation)); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Could not prepare this appearance change."); }
    finally { setBusy(false); }
  }
  async function applyPreview() {
    if (!preview || busy) return;
    setBusy(true); setError(null);
    try {
      await applyThemeKeysOperation(preview);
      await queryClient.invalidateQueries({ queryKey: ["theme-keys"] });
      setPreview(null); setEditingTheme(null); setEditingKeys(false); setNewTheme(false);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not apply this appearance change."); }
    finally { setBusy(false); }
  }
  return <>
    <main className="skills-main col-start-2 row-start-1 min-w-0 overflow-y-auto px-8 pb-6 pt-5 max-[1100px]:col-start-1 max-[700px]:px-4">
      <div className="skills-page-header mb-1 flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3"><CompactNav activeLabel="Theme & keys" counts={{}} onSelect={onNavigate} />
          <h1 className="shrink-0 text-page font-semibold tracking-tight text-text">Theme & keys</h1></div>
        <div className="min-[1100px]:hidden"><ScopeSelector compact /></div>
      </div>
      <p className="mb-4 mt-0.5 text-xs leading-5 text-text-faint">Terminal appearance and component-level shortcuts. Both are user-owned and reload live, with one first-theme restart caveat.</p>
      {scope.kind === "project" ? <div className="mb-4 flex flex-wrap items-center gap-3 rounded-panel border border-border-subtle bg-bg-raised px-4 py-3">
        <div className="min-w-0 flex-1"><div className="text-xs font-medium text-text">Global configuration</div><p className="mt-0.5 text-[11px] leading-4 text-text-faint">Claude Code does not define project-scoped theme or keybinding files. Nothing from the selected project is mixed into this view.</p></div>
        <button type="button" onClick={selectGlobal} className="touch-control h-8 rounded-control border border-border px-3 text-xs text-text-muted active:scale-[0.97]">Open Global scope</button>
      </div> : null}
      <div className="mb-4 inline-grid grid-cols-2 rounded-control border border-border bg-bg-raised p-0.5">
        <button type="button" aria-pressed={tab === "themes"} onClick={() => setTab("themes")} className={`touch-control h-8 rounded-[5px] px-4 text-xs font-medium ${tab === "themes" ? "bg-bg-active text-text" : "text-text-faint hover:text-text-muted"}`}>Themes</button>
        <button type="button" aria-pressed={tab === "keys"} onClick={() => setTab("keys")} className={`touch-control h-8 rounded-[5px] px-4 text-xs font-medium ${tab === "keys" ? "bg-bg-active text-text" : "text-text-faint hover:text-text-muted"}`}>Keybindings</button>
      </div>
      {data.isLoading ? <Message>Loading appearance configuration…</Message> : data.isError ? <Message danger>Could not load appearance configuration.</Message>
        : tab === "themes" ? <ThemesView data={data.data!} editable={scope.kind === "user"} onNew={() => setNewTheme(true)}
          onEdit={setEditingTheme} onDelete={(theme) => void prepare({ action: "delete-theme", id: theme.id })}
          onSelect={(theme) => void prepare({ action: "select-theme", theme })} />
          : <KeybindingsView data={data.data!} editable={scope.kind === "user"} onEdit={() => setEditingKeys(true)}
            onDelete={() => void prepare({ action: "delete-keybindings" })} />}
    </main>
    <NewThemeModal open={newTheme && !preview} onClose={() => setNewTheme(false)} onReview={(operation) => void prepare(operation)} />
    <RawConfigModal open={Boolean(editingTheme && content.data && !preview)} title={`Edit ${editingTheme?.name ?? "theme"}`}
      description={editingTheme?.path ?? ""} initialValue={content.data?.content ?? ""}
      onClose={() => setEditingTheme(null)} onReview={(next) => editingTheme && void prepare({ action: "update-theme", id: editingTheme.id, content: next })} />
    <RawConfigModal open={editingKeys && !preview} title="Edit keybindings" description={data.data?.keybindings.path ?? ""}
      initialValue={data.data?.keybindings.content ?? ""} onClose={() => setEditingKeys(false)}
      onReview={(next) => void prepare({ action: "update-keybindings", content: next })} />
    {preview ? <AppearanceReviewModal preview={preview} busy={busy} error={error} onBack={() => { setPreview(null); setError(null); }} onApply={() => void applyPreview()} /> : null}
    {!preview && error ? <div role="alert" className="fixed bottom-10 left-1/2 z-[var(--z-toast)] -translate-x-1/2 rounded-panel border border-danger/30 bg-bg-raised px-4 py-2.5 text-xs text-danger shadow-[var(--shadow-medium)]">{error}</div> : null}
  </>;
}

function ThemesView({ data, editable, onNew, onEdit, onDelete, onSelect }: {
  data: ReturnType<typeof useThemeKeys>["data"];
  editable: boolean;
  onNew: () => void;
  onEdit: (theme: ThemeItem) => void;
  onDelete: (theme: ThemeItem) => void;
  onSelect: (theme: string | undefined) => void;
}) {
  if (!data) return null;
  const builtin = !data.activeTheme.startsWith("custom:");
  return <div className="space-y-4">
    {data.issues.map((issue) => <Issue key={issue}>{issue}</Issue>)}
    <section className="rounded-panel border border-border-subtle bg-bg-raised">
      <div className="flex flex-wrap items-center gap-3 px-4 py-3.5"><span className="flex h-8 w-8 items-center justify-center rounded-control bg-bg-active text-text-muted"><Palette size={15} /></span>
        <div className="min-w-0 flex-1"><div className="text-xs font-medium text-text">Active theme · {data.activeTheme}</div><div className="mt-0.5 text-[11px] text-text-faint">{settingsSourceLabel(data.activeThemeSource)}</div></div>
        {editable ? <div className="relative min-w-44"><ChevronDown size={14} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-text-faint" /><select value={builtin ? data.activeTheme : data.activeTheme}
          onChange={(event) => onSelect(event.target.value || undefined)}
          className="touch-control h-9 w-full appearance-none rounded-control border border-border bg-bg-app pl-2.5 pr-9 text-xs text-text focus:outline-none">
          {["dark", "light", "dark-daltonized", "light-daltonized", "dark-ansi", "light-ansi"].map((theme) => <option key={theme} value={theme}>{theme}</option>)}
          {data.themes.map((theme) => <option key={theme.id} value={`custom:${theme.slug}`}>custom:{theme.slug}</option>)}
        </select></div> : null}
      </div>
    </section>
    <div className="flex items-center justify-between gap-3"><div><h2 className="text-ui font-medium text-text">Custom themes</h2><p className="mt-0.5 text-[11px] text-text-faint">{data.themes.length} files in the Global themes directory</p></div>
      {editable ? <button type="button" onClick={onNew} className="touch-control flex h-8 items-center gap-1.5 rounded-control bg-primary px-3 text-xs font-medium text-primary-fg active:scale-[0.97]"><Plus size={13} /> New theme</button> : null}</div>
    {data.themes.length ? <section className="overflow-hidden rounded-panel border border-border-subtle bg-bg-raised">
      {data.themes.map((theme) => <div key={theme.id} className="grid min-h-14 grid-cols-[28px_minmax(150px,0.8fr)_minmax(140px,0.8fr)_90px_auto] items-center border-b border-border-subtle px-3 last:border-b-0 max-[700px]:grid-cols-[28px_minmax(0,1fr)_80px_auto]">
        <span className={theme.selected ? "text-ok" : theme.issues.length ? "text-warn" : "text-text-faint"}>{theme.selected ? <Check size={14} /> : <Palette size={14} />}</span>
        <span className="min-w-0 pr-3"><span className="block truncate text-ui font-medium text-text">{theme.name}</span><span className="block truncate font-mono text-[10px] text-text-faint">{theme.slug}.json</span></span>
        <span className="text-xs text-text-faint max-[700px]:hidden">{theme.base ?? "base inherited"}</span>
        <span className="text-[11px] text-text-faint">{theme.overrideCount} tokens</span>
        {editable ? <span className="ml-2 flex gap-1"><button type="button" onClick={() => onEdit(theme)} aria-label={`Edit ${theme.name}`} className="touch-icon-target flex h-8 w-8 items-center justify-center rounded-control text-text-faint hover:bg-bg-hover"><Pencil size={13} /></button>
          <button type="button" onClick={() => onDelete(theme)} aria-label={`Delete ${theme.name}`} className="touch-icon-target flex h-8 w-8 items-center justify-center rounded-control text-danger hover:bg-danger/10"><Trash2 size={13} /></button></span> : null}
      </div>)}
    </section> : <Message>No custom themes yet. Claude’s built-in themes remain available.</Message>}
  </div>;
}

function KeybindingsView({ data, editable, onEdit, onDelete }: {
  data: NonNullable<ReturnType<typeof useThemeKeys>["data"]>;
  editable: boolean;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const keys = data.keybindings;
  const errors = keys.issues.filter((issue) => issue.severity === "error").length;
  const warnings = keys.issues.length - errors;
  return <div className="space-y-4">
    <section className="rounded-panel border border-border-subtle bg-bg-raised">
      <div className="flex flex-wrap items-center gap-3 border-b border-border-subtle px-4 py-3.5"><span className="flex h-8 w-8 items-center justify-center rounded-control bg-bg-active text-text-muted"><Keyboard size={15} /></span>
        <div className="min-w-0 flex-1"><div className="text-xs font-medium text-text">{keys.exists ? "Custom keybindings" : "Claude defaults only"}</div><div className="mt-0.5 break-all font-mono text-[10px] text-text-faint">{keys.path}</div></div>
        {editable ? <div className="flex gap-2"><button type="button" onClick={onEdit} className="touch-control flex h-9 items-center gap-2 rounded-control border border-border px-3 text-xs text-text-muted active:scale-[0.97]"><Pencil size={13} /> {keys.exists ? "Edit bindings" : "Create file"}</button>
          {keys.exists ? <button type="button" onClick={onDelete} title="Delete custom keybindings" className="touch-icon-target flex h-9 w-9 items-center justify-center rounded-control border border-danger/30 text-danger"><Trash2 size={13} /></button> : null}</div> : null}
      </div>
      <div className="grid grid-cols-4 divide-x divide-border-subtle px-2 py-3 text-center max-[560px]:grid-cols-2 max-[560px]:gap-y-4 max-[560px]:divide-x-0">
        <Metric value={keys.blockCount} label="contexts" /><Metric value={keys.bindingCount} label="bindings" /><Metric value={errors} label="errors" danger={errors > 0} /><Metric value={warnings} label="warnings" warn={warnings > 0} />
      </div>
    </section>
    <div className="rounded-panel border border-border-subtle bg-bg-raised px-4 py-3 text-xs leading-5 text-text-faint">
      Bindings overlay Claude’s defaults in array order. <span className="font-mono text-text-muted">null</span> unbinds a key; <span className="font-mono text-text-muted">command:name</span> invokes a slash command. Chord prefixes are reserved across contexts.
    </div>
    {keys.issues.length ? <section className="overflow-hidden rounded-panel border border-border-subtle bg-bg-raised">{keys.issues.map((issue, index) => <div key={`${issue.message}-${index}`} className="flex items-start gap-3 border-b border-border-subtle px-4 py-3 last:border-b-0">
      <AlertTriangle size={14} className={`mt-0.5 shrink-0 ${issue.severity === "error" ? "text-danger" : "text-warn"}`} />
      <div className="min-w-0"><div className={`text-xs ${issue.severity === "error" ? "text-danger" : "text-warn"}`}>{issue.message}</div>
        {issue.context || issue.keystroke ? <div className="mt-1 font-mono text-[10px] text-text-faint">{[issue.context, issue.keystroke].filter(Boolean).join(" · ")}</div> : null}</div>
    </div>)}</section> : <Message>No custom keybinding problems detected.</Message>}
  </div>;
}

function NewThemeModal({ open, onClose, onReview }: { open: boolean; onClose: () => void; onReview: (operation: ThemeKeysMutationOperation) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const slugRef = useRef<HTMLInputElement>(null);
  const [slug, setSlug] = useState("");
  const [name, setName] = useState("");
  const [base, setBase] = useState("dark");
  useEffect(() => { if (open) { setSlug(""); setName(""); setBase("dark"); } }, [open]);
  useModalFocus({ open, dialogRef: ref, initialFocusRef: slugRef, onClose });
  if (!open) return null;
  const content = `${JSON.stringify({ name: name.trim() || slug.trim(), base, overrides: {} }, null, 2)}\n`;
  return <div className="fixed inset-0 z-[var(--z-dialog)] flex items-center justify-center bg-black/40 p-4" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <div ref={ref} role="dialog" tabIndex={-1} aria-modal="true" className="w-[min(520px,calc(100vw-32px))] overflow-hidden rounded-modal border border-border bg-bg-raised shadow-[var(--shadow-high)]">
      <div className="border-b border-border-subtle px-5 py-4"><h2 className="text-title font-semibold text-text">New custom theme</h2><p className="mt-1 text-xs leading-5 text-text-faint">The first theme directory created during a running Claude session may need one restart.</p></div>
      <div className="space-y-4 px-5 py-4"><Field label="Theme slug"><input ref={slugRef} value={slug} onChange={(event) => setSlug(event.target.value)} placeholder="midnight-slate" className="touch-control h-9 w-full rounded-control border border-border bg-bg-app px-2.5 font-mono text-ui text-text placeholder:text-text-faint focus:outline-none" /></Field>
        <Field label="Display name"><input value={name} onChange={(event) => setName(event.target.value)} placeholder="Midnight slate" className="touch-control h-9 w-full rounded-control border border-border bg-bg-app px-2.5 text-ui text-text placeholder:text-text-faint focus:outline-none" /></Field>
        <Field label="Base theme"><div className="relative"><ChevronDown size={14} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-text-faint" /><select value={base} onChange={(event) => setBase(event.target.value)} className="touch-control h-9 w-full appearance-none rounded-control border border-border bg-bg-app pl-2.5 pr-9 text-ui text-text focus:outline-none">{BASES.map((item) => <option key={item}>{item}</option>)}</select></div></Field>
      </div>
      <div className="flex justify-end gap-2 border-t border-border-subtle px-5 py-3"><button type="button" onClick={onClose} className="touch-control h-9 rounded-control border border-border px-3.5 text-ui text-text-muted">Cancel</button><button type="button" disabled={!/^[a-z0-9][a-z0-9-]*$/.test(slug)}
        onClick={() => onReview({ action: "create-theme", slug, content })} className="touch-control h-9 rounded-control bg-primary px-3.5 text-ui font-medium text-primary-fg disabled:cursor-not-allowed disabled:opacity-50">Review theme</button></div>
    </div>
  </div>;
}
function Metric({ value, label, danger = false, warn = false }: { value: number; label: string; danger?: boolean; warn?: boolean }) { return <div><div className={`text-title font-semibold tabular-nums ${danger ? "text-danger" : warn ? "text-warn" : "text-text"}`}>{value}</div><div className="mt-0.5 text-[10px] uppercase tracking-wide text-text-faint">{label}</div></div>; }
function Field({ label, children }: { label: string; children: ReactNode }) { return <label className="block"><span className="mb-1.5 block text-xs text-text-faint">{label}</span>{children}</label>; }
function Issue({ children }: { children: ReactNode }) { return <div className="mb-3 flex items-start gap-2 rounded-panel border border-warn/30 px-3 py-2 text-xs leading-5 text-warn"><AlertTriangle size={14} className="mt-0.5 shrink-0" />{children}</div>; }
function Message({ children, danger = false }: { children: ReactNode; danger?: boolean }) { return <div className={`rounded-panel border border-border-subtle bg-bg-raised p-8 text-center text-xs ${danger ? "text-danger" : "text-text-faint"}`}>{children}</div>; }
function settingsSourceLabel(source?: string) {
  return source === "userSettings" ? "Global"
    : source === "projectSettings" ? "Project"
      : source === "localSettings" ? "Local"
        : source ?? "Claude default";
}
