import { AlertTriangle, CheckCircle2, CircleAlert, FlaskConical, Plus, RadioTower, ShieldAlert } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useAppScope } from "../../contexts/ScopeContext";
import { useChannels } from "../../hooks/useChannels";
import { useConnectionEnablement } from "../../hooks/useConnectionEnablement";
import { useSkillsKeyboard } from "../../hooks/useSkillsKeyboard";
import type { ChannelInstallScope, ChannelListItem } from "../../lib/channels-api";
import { rovingSkillPath } from "../../lib/skill-row-focus";
import { CompactNav } from "../Nav";
import { ScopeSelector } from "../ScopeSelector";
import { ConnectionToggle } from "../connections/ConnectionToggle";
import { NewConnectionModal } from "../connections/NewConnectionModal";
import { OverflowMenu } from "../skills/OverflowMenu";
import type { UndoToastState } from "../skills/UndoToast";
import { ChannelDetailPanel } from "./ChannelDetailPanel";

function heading(scope: ChannelInstallScope) {
  if (scope === "user") return "Global · User plugins";
  if (scope === "managed") return "Global · Managed plugins";
  if (scope === "project") return "Project · shared plugins";
  return "Local · private plugins";
}

export function ChannelsScreen({ onSelectionChange, onToastRequest, panelCollapsed = false, onNavigate, requestedSelectionId }: {
  onSelectionChange: (selected: boolean) => void;
  onToastRequest: (toast: UndoToastState | null) => void;
  panelCollapsed?: boolean;
  onNavigate: (label: string) => void;
  requestedSelectionId?: string;
}) {
  const channels = useChannels();
  const { scope } = useAppScope();
  const { toggle } = useConnectionEnablement("channel", onToastRequest);
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(requestedSelectionId ?? null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ChannelListItem | undefined>();
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const rowRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const all = useMemo(() => channels.data?.channels ?? [], [channels.data?.channels]);
  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return all;
    return all.filter((item) =>
      item.displayName.toLowerCase().includes(needle) ||
      item.server.toLowerCase().includes(needle) ||
      item.pluginDisplayName.toLowerCase().includes(needle) ||
      item.configFields.some((field) => field.key.toLowerCase().includes(needle))
    );
  }, [all, query]);
  const selected = filtered.find((item) => item.id === selectedId) ?? null;
  const rovingId = rovingSkillPath(focusedId, filtered.map((item) => item.id));
  const select = useCallback((id: string | null) => setSelectedId((current) => current === id ? null : id), []);
  useEffect(() => onSelectionChange(selectedId !== null), [onSelectionChange, selectedId]);
  const focusAt = (index: number) => {
    const item = filtered[index];
    if (!item) return;
    setFocusedId(item.id);
    rowRefs.current.get(item.id)?.focus();
  };
  useSkillsKeyboard({
    onNext: (id) => {
      const index = filtered.findIndex((item) => item.id === id);
      focusAt(index < 0 ? 0 : Math.min(index + 1, filtered.length - 1));
    },
    onPrev: (id) => {
      const index = filtered.findIndex((item) => item.id === id);
      focusAt(index < 0 ? 0 : Math.max(index - 1, 0));
    },
    onOpen: (id) => { if (id) select(id); },
    onEscape: () => {
      if (!selectedId) return;
      const id = selectedId;
      select(null);
      requestAnimationFrame(() => rowRefs.current.get(id)?.focus());
    },
    onToggle: (id) => {
      const item = filtered.find((entry) => entry.id === id);
      if (item?.canToggle) void toggle(item);
    },
    onFocusSearch: () => searchRef.current?.focus(),
    isSearchFocused: () => document.activeElement === searchRef.current,
  });

  const scopes: ChannelInstallScope[] = ["user", "managed", "project", "local"];
  const sections = scopes.flatMap((installScope) => {
    const items = filtered.filter((item) => item.installScope === installScope);
    return items.length ? [{ installScope, items }] : [];
  });
  const blocked = all.filter((item) => item.allowlistState === "blocked").length;

  return <>
    <main className="connection-main col-start-2 row-start-1 min-w-0 overflow-y-auto px-8 pb-6 pt-5 max-[1100px]:col-start-1 max-[700px]:px-4">
      <div className="skills-page-header mb-1 flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <CompactNav activeLabel="Channels" counts={{ Channels: all.length }} onSelect={onNavigate} />
          <h1 className="shrink-0 text-page font-semibold tracking-tight text-text">Channels</h1>
          {channels.data ? <span className="mt-0.5 whitespace-nowrap text-ui tabular-nums text-text-faint">{all.length} total{blocked ? ` · ${blocked} blocked` : ""}</span> : null}
        </div>
        <div className="skills-header-actions flex min-w-0 shrink-0 items-center gap-3">
          <div className="min-[1100px]:hidden"><ScopeSelector compact /></div>
          <div className="skills-search touch-control flex h-8 w-[260px] min-w-0 items-center gap-2 rounded-control border border-border bg-bg-raised px-2.5 text-text-faint">
            <input ref={searchRef} value={query} onChange={(event) => setQuery(event.target.value)}
              placeholder="Search channels…" aria-label="Search channels"
              className="w-full bg-transparent text-ui text-text placeholder:text-text-faint focus:outline-none" />
            <kbd className="ml-auto rounded border border-border border-b-2 bg-bg-raised px-1.5 font-mono text-[11px] text-text-muted">/</kbd>
          </div>
          <button type="button" onClick={() => { setEditing(undefined); setModalOpen(true); }}
            className="touch-control flex h-8 shrink-0 items-center gap-1.5 rounded-control bg-primary px-3 text-ui font-medium text-primary-fg active:scale-[0.97]">
            <Plus size={14} /><span>Add channel</span>
          </button>
        </div>
      </div>
      <p className="mb-4 mt-0.5 text-xs leading-5 text-text-faint">
        Channels are MCP servers that push external events into an open Claude session. Selection is a <b className="font-medium text-text">new-session launch flag</b>, not persistent enablement.
      </p>

      <div className="mb-4 flex items-start gap-2.5 rounded-panel border border-border-subtle bg-bg-raised px-3 py-2.5 text-xs leading-5">
        <FlaskConical size={15} className="mt-0.5 shrink-0 text-text-muted" />
        <div><b className="font-medium text-text">Research preview</b>
          <div className="text-text-faint">Protocol and <span className="font-mono">--channels</span> syntax may change. ccstack never generates dangerous bypass flags or reads channel credentials.</div>
        </div>
      </div>

      {scope.kind === "user" && channels.data?.policy.channelsEnabled === false ? <div
        className="mb-4 flex items-start gap-2.5 rounded-panel border border-warn/30 bg-bg-raised px-3 py-2.5 text-xs leading-5 text-warn">
        <ShieldAlert size={15} className="mt-0.5 shrink-0" />
        <div><b className="font-medium">Inbound events are blocked by managed policy.</b>
          <div className="text-text-faint">Channel MCP tools may still look healthy while pushed events are silently dropped. Policy is read-only here.</div>
        </div>
      </div> : null}

      {channels.data?.issues.length ? <Finding count={channels.data.issues.length}>
        {channels.data.issues.map((issue) => issue.message).join(" ")}
      </Finding> : null}

      {channels.isLoading ? <Message>Loading channel declarations…</Message>
        : channels.isError ? <Message danger>Could not load channel declarations.</Message>
        : filtered.length === 0 ? query.trim()
          ? <Message>No channels match your search.</Message>
          : <Empty scopeKind={scope.kind} onAdd={() => { setEditing(undefined); setModalOpen(true); }} />
        : <div className="space-y-4" aria-label="Channel sources">{sections.map((section) =>
          <section key={section.installScope} className="overflow-clip rounded-panel border border-border-subtle bg-bg-raised">
            <div className="flex min-h-9 items-center gap-2 border-b border-border-subtle px-3 py-1 text-ui">
              <span className="font-medium text-text">{heading(section.installScope)}</span>
              <span className="tabular-nums text-text-faint">{section.items.length}</span>
            </div>
            <div aria-hidden="true" className="channel-grid grid min-h-[30px] items-center border-b border-border-subtle bg-bg-app/30 py-1 pl-3 pr-2 text-xs text-text-faint">
              <span /><span /><span>Channel</span><span>Readiness</span><span>Plugin</span><span />
            </div>
            <div role="list">{section.items.map((item) =>
              <div key={item.id} ref={(element) => {
                if (element) rowRefs.current.set(item.id, element);
                else rowRefs.current.delete(item.id);
              }}
                role="listitem" tabIndex={rovingId === item.id ? 0 : -1}
                aria-current={selectedId === item.id ? "true" : undefined}
                data-capability-row={item.id} onFocus={() => setFocusedId(item.id)}
                onClick={() => { setFocusedId(item.id); select(item.id); }}
                className={`channel-grid relative grid min-h-12 cursor-pointer items-center border-b border-border-subtle py-1 pl-3 pr-2 last:border-b-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-focus ${selectedId === item.id ? "bg-bg-active" : "hover:bg-bg-hover"}`}>
                {selectedId === item.id ? <span className="absolute bottom-1.5 left-0 top-1.5 w-0.5 rounded-sm bg-text" /> : null}
                <span className="flex justify-center" onClick={(event) => event.stopPropagation()}>
                  <ConnectionToggle enabled={item.effectiveEnabled} pluginName={item.pluginDisplayName}
                    reason={item.canToggle ? undefined : item.toggleReason}
                    onToggle={item.canToggle ? () => void toggle(item) : undefined} />
                </span>
                <span className={`flex justify-center ${!item.valid ? "text-danger" : item.allowlistState === "blocked" ? "text-warn" : "text-text-faint"}`}>
                  {!item.valid ? <CircleAlert size={14} /> : item.allowlistState === "blocked" ? <AlertTriangle size={14} /> : <CheckCircle2 size={14} />}
                </span>
                <span className="min-w-0 overflow-hidden py-0.5">
                  <span className="flex min-w-0 items-center gap-1.5 truncate text-ui font-medium text-text">{item.displayName}
                    {item.authoredByCcstack ? <span className="shrink-0 rounded border border-border px-1.5 py-0.5 text-[9px] font-normal uppercase tracking-wide text-text-faint">Custom</span> : null}
                  </span>
                  <span className="block truncate font-mono text-[11px] leading-4 text-text-faint">{item.server}</span>
                </span>
                <span className={`channel-readiness-column min-w-0 truncate text-xs ${!item.valid ? "text-danger" : item.allowlistState === "blocked" ? "text-warn" : "text-text-faint"}`}>
                  {!item.serverJoinResolves ? "Missing server" : item.allowlistState === "blocked" ? "Policy blocked" : "Launch required"}
                </span>
                <span className="channel-plugin-column min-w-0 truncate pr-3 text-xs text-text-faint" title={item.pluginId}>{item.pluginDisplayName}</span>
                <span className="flex justify-center" onClick={(event) => event.stopPropagation()}>
                  <OverflowMenu ariaLabel={`${item.displayName} actions`} tabIndex={rovingId === item.id ? 0 : -1}
                    items={[
                      { key: "open", label: selectedId === item.id ? "Close panel" : "Open panel", onSelect: () => select(item.id) },
                      ...(item.canToggle ? [{ key: "toggle", label: item.effectiveEnabled ? "Disable whole plugin" : "Enable whole plugin", onSelect: () => void toggle(item) }] : []),
                      ...(item.authoredByCcstack ? [{ key: "edit", label: "Edit channel", onSelect: () => { setEditing(item); setModalOpen(true); } }] : []),
                      { key: "copy", label: "Copy launch command", onSelect: () => void navigator.clipboard?.writeText(item.launchCommand) },
                    ]} />
                </span>
              </div>)}</div>
          </section>)}</div>}
    </main>
    {selected && !panelCollapsed ? <ChannelDetailPanel item={selected}
      policyEnabled={channels.data?.policy.channelsEnabled}
      onToggle={() => void toggle(selected)}
      onEdit={() => { setEditing(selected); setModalOpen(true); }}
      onNavigate={onNavigate}
      onClose={() => select(null)} /> : null}
    <NewConnectionModal kind="channel" open={modalOpen} initial={editing}
      onClose={() => { setModalOpen(false); setEditing(undefined); }} />
  </>;
}

function Message({ children, danger = false }: { children: ReactNode; danger?: boolean }) {
  return <div className={`rounded-panel border border-border-subtle bg-bg-raised p-8 text-center ${danger ? "text-danger" : "text-text-faint"}`}>{children}</div>;
}

function Finding({ count, children }: { count: number; children: ReactNode }) {
  return <div className="mb-4 flex items-start gap-2.5 rounded-panel border border-warn/30 bg-bg-raised px-3 py-2.5 text-xs leading-5 text-warn">
    <AlertTriangle size={15} className="mt-0.5 shrink-0" />
    <div><b className="font-medium">{count} inventory finding{count === 1 ? "" : "s"}</b><div className="text-text-faint">{children}</div></div>
  </div>;
}

function Empty({ scopeKind, onAdd }: { scopeKind: "user" | "project"; onAdd: () => void }) {
  return <div className="flex flex-col items-center gap-2 rounded-panel border border-border-subtle bg-bg-raised px-8 py-12 text-center">
    <RadioTower size={18} className="text-text-faint" />
    <p className="text-body text-text-muted">No channel declarations in this scope.</p>
    <p className="max-w-[560px] text-xs leading-5 text-text-faint">Add a wrapper for a trusted MCP server that already implements the experimental channel protocol at {scopeKind === "user" ? "User scope" : "Project or Local scope"}.</p>
    <button type="button" onClick={onAdd}
      className="touch-control mt-2 flex h-9 items-center gap-2 rounded-control bg-primary px-3 text-xs font-medium text-primary-fg active:scale-[0.97]"><Plus size={14} /> Add channel</button>
  </div>;
}
