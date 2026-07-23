import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useCommands } from "../../hooks/useCommands";
import { useCommandControls } from "../../hooks/useCommandControls";
import { useSkillsKeyboard } from "../../hooks/useSkillsKeyboard";
import type { CommandListItem } from "../../lib/commands-api";
import { sourceGroupKey, sourceLabel } from "../../lib/skills-api";
import { rovingSkillPath } from "../../lib/skill-row-focus";
import { isSkillOverrideEnabled } from "../../lib/skill-state";
import { CompactNav } from "../Nav";
import { ScopeSelector } from "../ScopeSelector";
import type { UndoToastState } from "../skills/UndoToast";
import { CommandDetailPanel } from "./CommandDetailPanel";
import { CommandRow } from "./CommandRow";
import { CommandSectionHeader } from "./CommandSectionHeader";
import { NewCommandModal } from "./NewCommandModal";

interface CommandSection { key: string; heading: string; items: CommandListItem[]; pluginOwned: boolean }

function buildSections(commands: CommandListItem[]): CommandSection[] {
  const sections = new Map<string, CommandSection>();
  for (const command of commands) {
    const key = sourceGroupKey(command.source);
    const existing = sections.get(key);
    if (existing) existing.items.push(command);
    else sections.set(key, { key, heading: sourceLabel(command.source), items: [command], pluginOwned: command.isPluginCommand });
  }
  return [...sections.values()];
}

export function CommandsScreen({ onSelectionChange, onToastRequest, panelCollapsed = false, onNavigate, requestedSelectionId, requestedPluginId }: {
  onSelectionChange: (hasSelection: boolean) => void;
  onToastRequest: (toast: UndoToastState | null) => void;
  panelCollapsed?: boolean;
  onNavigate: (label: string) => void;
  requestedSelectionId?: string;
  requestedPluginId?: string;
}) {
  const { data: commands, isLoading, isError } = useCommands(requestedPluginId);
  const { toggleOnOff, setSourceEnabled } = useCommandControls(onToastRequest);
  const [selectedPath, setSelectedPath] = useState<string | null>(requestedSelectionId ?? null);
  const [focusedPath, setFocusedPath] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [newCommandOpen, setNewCommandOpen] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const rowRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const editorDirtyRef = useRef(false);
  const all = useMemo(() => commands ?? [], [commands]);
  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return all;
    return all.filter((command) => command.invocationName.toLowerCase().includes(needle)
      || (command.frontmatter.description ?? "").toLowerCase().includes(needle)
      || command.surface.path.toLowerCase().includes(needle));
  }, [all, query]);
  const sections = useMemo(() => buildSections(filtered), [filtered]);
  const allSections = useMemo(() => buildSections(all), [all]);
  const rovingPath = rovingSkillPath(focusedPath, filtered.map((command) => command.surface.path));
  const selected = filtered.find((command) => command.surface.path === selectedPath) ?? null;

  const select = useCallback((path: string | null) => {
    if (editorDirtyRef.current && selectedPath !== null) {
      if (!window.confirm("You have unsaved changes. Switch anyway? (Esc inside the editor reverts them.)")) return;
      editorDirtyRef.current = false;
    }
    setSelectedPath((current) => current === path ? null : path);
  }, [selectedPath]);

  useEffect(() => onSelectionChange(selectedPath !== null), [onSelectionChange, selectedPath]);

  function focusAt(index: number) {
    const command = filtered[index];
    if (!command) return;
    setFocusedPath(command.surface.path);
    rowRefs.current.get(command.surface.path)?.focus();
  }

  useSkillsKeyboard({
    onNext: (path) => { const index = filtered.findIndex((item) => item.surface.path === path); focusAt(index < 0 ? 0 : Math.min(index + 1, filtered.length - 1)); },
    onPrev: (path) => { const index = filtered.findIndex((item) => item.surface.path === path); focusAt(index < 0 ? 0 : Math.max(index - 1, 0)); },
    onOpen: (path) => { if (path) select(path); },
    onEscape: () => {
      if (!selectedPath) return;
      const path = selectedPath;
      select(null);
      requestAnimationFrame(() => rowRefs.current.get(path)?.focus());
    },
    onToggle: (path) => {
      const command = filtered.find((item) => item.surface.path === path);
      if (command && !command.isPluginCommand) void toggleOnOff(command);
    },
    onFocusSearch: () => searchRef.current?.focus(),
    isSearchFocused: () => document.activeElement === searchRef.current,
  });

  return (
    <>
      <main className="skills-main col-start-2 row-start-1 min-w-0 overflow-y-auto px-8 pb-6 pt-5 max-[1100px]:col-start-1 max-[700px]:px-4">
        <div className="skills-page-header mb-1 flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <CompactNav activeLabel="Commands" counts={{ Commands: all.length }} onSelect={onNavigate} />
            <h1 className="shrink-0 text-page font-semibold tracking-tight text-text">Commands</h1>
            {commands ? <span className="mt-0.5 whitespace-nowrap text-ui tabular-nums text-text-faint">{all.length} total</span> : null}
          </div>
          <div className="skills-header-actions flex min-w-0 shrink-0 items-center gap-3">
            <div className="min-[1100px]:hidden"><ScopeSelector compact /></div>
            <div className="skills-search touch-control flex h-8 w-[260px] min-w-0 items-center gap-2 rounded-control border border-border bg-bg-raised px-2.5 text-text-faint">
              <input ref={searchRef} type="text" placeholder="Search commands…" value={query}
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={(event) => { if (event.key === "Escape") event.currentTarget.blur(); }}
                className="w-full bg-transparent text-ui text-text placeholder:text-text-faint focus:outline-none" />
              <kbd className="ml-auto rounded border border-border border-b-2 bg-bg-raised px-1.5 font-mono text-[11px] text-text-muted">/</kbd>
            </div>
            <button type="button" onClick={() => setNewCommandOpen(true)}
              className="touch-control flex h-8 shrink-0 items-center whitespace-nowrap rounded-control bg-primary px-3 text-ui font-medium text-primary-fg hover:opacity-90 active:scale-[0.97]">
              New command
            </button>
          </div>
        </div>
        <p className="mb-4 mt-0.5 text-xs text-text-faint">
          Command state and content changes apply live. Plugin commands follow whole-plugin enablement.
        </p>

        {isLoading ? <Message>Loading commands…</Message>
          : isError ? <Message danger>Could not load commands.</Message>
          : filtered.length === 0 ? query.trim() ? <Message>No commands match your search.</Message>
            : <EmptyCommands onCreate={() => setNewCommandOpen(true)} />
          : <div className="space-y-4" aria-label="Command sources">
              {sections.map((section) => {
                const completeSection = allSections.find((candidate) => candidate.key === section.key) ?? section;
                const allDisabled = completeSection.items.every((item) => !isSkillOverrideEnabled(item.override?.state));
                return <section key={section.key} aria-label={`${section.heading} commands`} className="overflow-clip rounded-panel border border-border-subtle bg-bg-raised">
                  <CommandSectionHeader heading={section.heading} count={section.items.length}
                    pluginOwned={section.pluginOwned} allDisabled={allDisabled}
                    onSetEnabled={(enabled) => setSourceEnabled(completeSection, enabled)} />
                  <div aria-hidden="true" className="command-grid grid min-h-[30px] items-center border-b border-border-subtle bg-bg-app/30 py-1 pl-3 pr-2 text-xs text-text-faint">
                    <span /><span>Command</span><span className="text-center">State</span><span />
                  </div>
                  <div role="list" aria-label={`${section.heading} commands`}>
                    {section.items.map((item) => <CommandRow key={item.surface.path} item={item}
                      selected={selectedPath === item.surface.path} focused={rovingPath === item.surface.path}
                      onSelect={() => { setFocusedPath(item.surface.path); select(item.surface.path); }}
                      onFocus={() => setFocusedPath(item.surface.path)}
                      onToggleOnOff={() => void toggleOnOff(item)}
                      rowRef={(element) => element ? rowRefs.current.set(item.surface.path, element) : rowRefs.current.delete(item.surface.path)} />)}
                  </div>
                </section>;
              })}
            </div>}
      </main>
      {selected && !panelCollapsed ? <CommandDetailPanel item={selected}
        onOwnedCopyApplied={(path) => {
          setSelectedPath(path);
          setFocusedPath(path);
        }}
        onDirtyChange={(dirty) => { editorDirtyRef.current = dirty; }}
        onClose={() => { const path = selected.surface.path; select(null); requestAnimationFrame(() => rowRefs.current.get(path)?.focus()); }} /> : null}
      <NewCommandModal open={newCommandOpen} onClose={() => setNewCommandOpen(false)} />
    </>
  );
}

function Message({ children, danger = false }: { children: ReactNode; danger?: boolean }) {
  return <div className={`rounded-panel border border-border-subtle bg-bg-raised p-8 text-center ${danger ? "text-danger" : "text-text-faint"}`}>{children}</div>;
}

function EmptyCommands({ onCreate }: { onCreate: () => void }) {
  return <div className="flex flex-col items-center gap-3 rounded-panel border border-border-subtle bg-bg-raised px-8 py-12 text-center">
    <p className="text-body text-text-muted">Commands are supported — nothing here yet.</p>
    <p className="max-w-[440px] text-xs text-text-faint">Create a single Markdown command file in the active scope. Namespaces map to nested folders automatically.</p>
    <button type="button" onClick={onCreate}
      className="touch-control mt-1 h-8 rounded-control bg-primary px-3 text-ui font-medium text-primary-fg hover:opacity-90 active:scale-[0.97]">New command</button>
  </div>;
}
