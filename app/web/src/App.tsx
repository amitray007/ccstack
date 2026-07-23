import { lazy, Suspense, useEffect, useState } from "react";
import { Nav } from "./components/Nav";
import { UndoToast, type UndoToastState } from "./components/skills/UndoToast";
import { useAppScope } from "./contexts/ScopeContext";
import { useNavCounts } from "./hooks/useNavCounts";
import { NavCountsProvider } from "./contexts/NavCountsContext";
import {
  isImplementedSurface,
  type NavigationInput,
  type NavigationTarget,
} from "./navigation";

const SkillsScreen = lazy(async () => {
  const module = await import("./components/skills/SkillsScreen");
  return { default: module.SkillsScreen };
});

const PluginsScreen = lazy(async () => {
  const module = await import("./components/plugins/PluginsScreen");
  return { default: module.PluginsScreen };
});

const CommandsScreen = lazy(async () => {
  const module = await import("./components/commands/CommandsScreen");
  return { default: module.CommandsScreen };
});

const AgentsScreen = lazy(async () => {
  const module = await import("./components/agents/AgentsScreen");
  return { default: module.AgentsScreen };
});

const WorkflowsScreen = lazy(async () => {
  const module = await import("./components/workflows/WorkflowsScreen");
  return { default: module.WorkflowsScreen };
});

const McpScreen = lazy(async () => {
  const module = await import("./components/mcp/McpScreen");
  return { default: module.McpScreen };
});

const LspScreen = lazy(async () => {
  const module = await import("./components/lsp/LspScreen");
  return { default: module.LspScreen };
});

const MonitorsScreen = lazy(async () => {
  const module = await import("./components/monitors/MonitorsScreen");
  return { default: module.MonitorsScreen };
});

const ChannelsScreen = lazy(async () => {
  const module = await import("./components/channels/ChannelsScreen");
  return { default: module.ChannelsScreen };
});

const HooksScreen = lazy(async () => {
  const module = await import("./components/hooks/HooksScreen");
  return { default: module.HooksScreen };
});

const PermissionsScreen = lazy(async () => {
  const module = await import("./components/permissions/PermissionsScreen");
  return { default: module.PermissionsScreen };
});

const MemoryScreen = lazy(async () => {
  const module = await import("./components/memory/MemoryScreen");
  return { default: module.MemoryScreen };
});

const ModelScreen = lazy(async () => {
  const module = await import("./components/model/ModelScreen");
  return { default: module.ModelScreen };
});

const OutputStylesScreen = lazy(async () => {
  const module = await import("./components/output-styles/OutputStylesScreen");
  return { default: module.OutputStylesScreen };
});

const StatuslineScreen = lazy(async () => {
  const module = await import("./components/statusline/StatuslineScreen");
  return { default: module.StatuslineScreen };
});

const ThemeKeysScreen = lazy(async () => {
  const module = await import("./components/theme-keys/ThemeKeysScreen");
  return { default: module.ThemeKeysScreen };
});

const SettingsScreen = lazy(async () => {
  const module = await import("./components/settings/SettingsScreen");
  return { default: module.SettingsScreen };
});

const MarketplacesScreen = lazy(async () => {
  const module = await import("./components/marketplaces/MarketplacesScreen");
  return { default: module.MarketplacesScreen };
});

const WorktreesScreen = lazy(async () => {
  const module = await import("./components/worktrees/WorktreesScreen");
  return { default: module.WorktreesScreen };
});

/**
 * App frame — a full-viewport grid, matching docs/render-skills.html on wide screens:
 *   grid-template-columns: 240px minmax(0, 1fr) auto  ·  grid-template-rows: 1fr 28px
 *
 * Deliberately NOT a padded flex row of floating cards. The panes meet at 1px
 * hairlines and run edge to edge, which is what makes this read as application
 * chrome rather than a widget sitting on a web page. The third column (detail
 * panel — now variable-width, R1u-b item 4) only exists in the grid template
 * while a row is selected — with nothing selected the main region takes the
 * full remaining width, same as the pre-R1u two-column frame.
 *
 * The panel manages its own width internally (usePanelWidth) and reports nothing
 * up — App.tsx only needs to know whether column 3 exists at all, via
 * hasSelection, since the grid template's third track is `auto` when present
 * (letting the panel's own inline `width` style — plus its sash — drive the
 * actual pixel width) and absent otherwise. Below the compact-shell breakpoint the nav is
 * removed and the panel overlays/full-screens instead of compressing the list.
 */
export function App() {
  const { scope, scopeKey } = useAppScope();
  const [hasSelection, setHasSelection] = useState(false);
  const [toast, setToast] = useState<UndoToastState | null>(null);
  const [panelCollapsed, setPanelCollapsed] = useState(false);
  const [navigation, setNavigation] = useState<NavigationTarget>({ surface: "Skills" });
  const activeSurface = navigation.surface;

  // Complete screen inventories are now requested only when their screen opens. The shell
  // receives one bounded summary so navigation stays truthful without eagerly importing or
  // transferring the entire product.
  const { data: navCounts = {} } = useNavCounts();

  function navigate(input: string | NavigationInput) {
    const target = typeof input === "string"
      ? isImplementedSurface(input) ? { surface: input } : undefined
      : input;
    if (!target) return;
    setHasSelection(false);
    setPanelCollapsed(false);
    setToast(null);
    setNavigation(target);
  }

  // ⌘\ (or Ctrl+\) collapses/expands the panel — item 4 of the unit brief. Collapsing does
  // not clear the selection (so re-expanding restores the same panel); it just hides column 3.
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key === "\\") {
        e.preventDefault();
        setPanelCollapsed((c) => !c);
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);

  const showPanel = hasSelection && !panelCollapsed;

  return (
    <NavCountsProvider counts={navCounts}>
    <div
      className={`grid h-screen grid-rows-[1fr_28px] ${
        showPanel
          ? "grid-cols-[240px_minmax(0,1fr)_auto] max-[1100px]:grid-cols-[minmax(0,1fr)]"
          : "grid-cols-[240px_minmax(0,1fr)] max-[1100px]:grid-cols-[minmax(0,1fr)]"
      }`}
    >
      <Nav activeLabel={activeSurface} counts={navCounts} onSelect={navigate} />

      <Suspense fallback={<SurfaceLoading label={activeSurface} />}>
      {activeSurface === "Skills" ? (
        <SkillsScreen
          key={`skills:${scopeKey}`}
          onSelectionChange={setHasSelection}
          onToastRequest={setToast}
          panelCollapsed={panelCollapsed}
          onNavigate={navigate}
          requestedSelectionId={navigation.selectionId}
          requestedPluginId={navigation.pluginId}
        />
      ) : activeSurface === "Plugins" ? (
        <PluginsScreen
          key={`plugins:${scopeKey}`}
          onSelectionChange={setHasSelection}
          onToastRequest={setToast}
          onNavigate={navigate}
        />
      ) : activeSurface === "Commands" ? (
        <CommandsScreen key={`commands:${scopeKey}`} onSelectionChange={setHasSelection}
          onToastRequest={setToast} panelCollapsed={panelCollapsed} onNavigate={navigate}
          requestedSelectionId={navigation.selectionId} requestedPluginId={navigation.pluginId} />
      ) : activeSurface === "Agents" ? (
        <AgentsScreen key={`agents:${scopeKey}`} onSelectionChange={setHasSelection}
          onToastRequest={setToast} panelCollapsed={panelCollapsed} onNavigate={navigate}
          requestedSelectionId={navigation.selectionId} requestedPluginId={navigation.pluginId} />
      ) : activeSurface === "Workflows" ? (
        <WorkflowsScreen key={`workflows:${scopeKey}`} onSelectionChange={setHasSelection}
          panelCollapsed={panelCollapsed} onNavigate={navigate} />
      ) : activeSurface === "MCP" ? (
        <McpScreen key={`mcp:${scopeKey}`} onSelectionChange={setHasSelection}
          onToastRequest={setToast} panelCollapsed={panelCollapsed} onNavigate={navigate}
          requestedSelectionId={navigation.selectionId} />
      ) : activeSurface === "LSP" ? (
        <Suspense fallback={<main className="col-start-2 row-start-1 px-8 py-6 text-xs text-text-faint max-[1100px]:col-start-1">Loading LSP configuration…</main>}>
          <LspScreen key={`lsp:${scopeKey}`} onSelectionChange={setHasSelection}
            onToastRequest={setToast} panelCollapsed={panelCollapsed} onNavigate={navigate}
            requestedSelectionId={navigation.selectionId} />
        </Suspense>
      ) : activeSurface === "Monitors" ? (
        <Suspense fallback={<main className="col-start-2 row-start-1 px-8 py-6 text-xs text-text-faint max-[1100px]:col-start-1">Loading monitor configuration…</main>}>
          <MonitorsScreen key={`monitors:${scopeKey}`} onSelectionChange={setHasSelection}
            onToastRequest={setToast} panelCollapsed={panelCollapsed} onNavigate={navigate}
            requestedSelectionId={navigation.selectionId} />
        </Suspense>
      ) : activeSurface === "Channels" ? (
        <Suspense fallback={<main className="col-start-2 row-start-1 px-8 py-6 text-xs text-text-faint max-[1100px]:col-start-1">Loading channel declarations…</main>}>
          <ChannelsScreen key={`channels:${scopeKey}`} onSelectionChange={setHasSelection}
            onToastRequest={setToast} panelCollapsed={panelCollapsed} onNavigate={navigate}
            requestedSelectionId={navigation.selectionId} />
        </Suspense>
      ) : activeSurface === "Hooks" ? (
        <Suspense fallback={<main className="col-start-2 row-start-1 px-8 py-6 text-xs text-text-faint max-[1100px]:col-start-1">Loading hooks…</main>}>
          <HooksScreen key={`hooks:${scopeKey}`} onSelectionChange={setHasSelection}
            panelCollapsed={panelCollapsed} onNavigate={navigate}
            requestedSelectionId={navigation.selectionId} />
        </Suspense>
      ) : activeSurface === "Permissions" ? (
        <Suspense fallback={<main className="col-start-2 row-start-1 px-8 py-6 text-xs text-text-faint max-[1100px]:col-start-1">Loading permissions…</main>}>
          <PermissionsScreen key={`permissions:${scopeKey}`} onSelectionChange={setHasSelection}
            panelCollapsed={panelCollapsed} onNavigate={navigate} />
        </Suspense>
      ) : activeSurface === "Memory" ? (
        <Suspense fallback={<main className="col-start-2 row-start-1 px-8 py-6 text-xs text-text-faint max-[1100px]:col-start-1">Loading memory…</main>}>
          <MemoryScreen key={`memory:${scopeKey}`} onSelectionChange={setHasSelection}
            panelCollapsed={panelCollapsed} onNavigate={navigate} />
        </Suspense>
      ) : activeSurface === "Model" ? (
        <Suspense fallback={<main className="col-start-2 row-start-1 px-8 py-6 text-xs text-text-faint max-[1100px]:col-start-1">Loading model configuration…</main>}>
          <ModelScreen key={`model:${scopeKey}`} onSelectionChange={setHasSelection}
            panelCollapsed={panelCollapsed} onNavigate={navigate} />
        </Suspense>
      ) : activeSurface === "Output styles" ? (
        <Suspense fallback={<main className="col-start-2 row-start-1 px-8 py-6 text-xs text-text-faint max-[1100px]:col-start-1">Loading output styles…</main>}>
          <OutputStylesScreen key={`output-styles:${scopeKey}`} onSelectionChange={setHasSelection}
            panelCollapsed={panelCollapsed} onNavigate={navigate} />
        </Suspense>
      ) : activeSurface === "Statusline" ? (
        <Suspense fallback={<main className="col-start-2 row-start-1 px-8 py-6 text-xs text-text-faint max-[1100px]:col-start-1">Loading statusline configuration…</main>}>
          <StatuslineScreen key={`statusline:${scopeKey}`} onSelectionChange={setHasSelection}
            panelCollapsed={panelCollapsed} onNavigate={navigate} />
        </Suspense>
      ) : activeSurface === "Theme & keys" ? (
        <Suspense fallback={<main className="col-start-2 row-start-1 px-8 py-6 text-xs text-text-faint max-[1100px]:col-start-1">Loading themes and keybindings…</main>}>
          <ThemeKeysScreen key={`theme-keys:${scopeKey}`} onSelectionChange={setHasSelection}
            panelCollapsed={panelCollapsed} onNavigate={navigate} />
        </Suspense>
      ) : activeSurface === "Settings" ? (
        <Suspense fallback={<main className="col-start-2 row-start-1 px-8 py-6 text-xs text-text-faint max-[1100px]:col-start-1">Loading settings…</main>}>
          <SettingsScreen key={`settings:${scopeKey}`} onSelectionChange={setHasSelection}
            panelCollapsed={panelCollapsed} onNavigate={navigate} />
        </Suspense>
      ) : activeSurface === "Marketplaces" ? (
        <Suspense fallback={<main className="col-start-2 row-start-1 px-8 py-6 text-xs text-text-faint max-[1100px]:col-start-1">Loading marketplaces…</main>}>
          <MarketplacesScreen key={`marketplaces:${scopeKey}`} onSelectionChange={setHasSelection}
            panelCollapsed={panelCollapsed} onNavigate={navigate} />
        </Suspense>
      ) : (
        <Suspense fallback={<main className="col-start-2 row-start-1 px-8 py-6 text-xs text-text-faint max-[1100px]:col-start-1">Loading worktree configuration…</main>}>
          <WorktreesScreen key={`worktrees:${scopeKey}`} onSelectionChange={setHasSelection}
            panelCollapsed={panelCollapsed} onNavigate={navigate} />
        </Suspense>
      )}
      </Suspense>

      <div
        data-hairline-top
        className="col-start-2 row-start-2 flex min-w-0 items-center gap-4 overflow-hidden whitespace-nowrap border-t border-border-subtle px-4 text-xs text-text-faint max-[1100px]:col-start-1"
      >
        <span className="min-w-0 truncate">
          {scope.kind === "user" ? "Global scope" : `${scope.label} · Project scope`}
        </span>
        <div className="ml-auto flex gap-3.5">
          {activeSurface === "Skills" || activeSurface === "Commands" || activeSurface === "Agents" || activeSurface === "Workflows" || activeSurface === "MCP" || activeSurface === "LSP" || activeSurface === "Monitors" || activeSurface === "Channels" || activeSurface === "Hooks" || activeSurface === "Permissions" || activeSurface === "Memory" || activeSurface === "Model" || activeSurface === "Output styles" || activeSurface === "Settings" || activeSurface === "Marketplaces" || activeSurface === "Worktrees" ? (
            <span className="max-[700px]:hidden">
              <b className="font-mono text-[11px] font-normal text-text-muted">j/k</b> navigate
            </span>
          ) : null}
          {activeSurface === "Workflows" || activeSurface === "Channels" || activeSurface === "Hooks" || activeSurface === "Permissions" || activeSurface === "Memory" || activeSurface === "Model" || activeSurface === "Output styles" || activeSurface === "Statusline" || activeSurface === "Theme & keys" || activeSurface === "Settings" || activeSurface === "Marketplaces" || activeSurface === "Worktrees" ? null : <span className="max-[820px]:hidden">
            <b className="font-mono text-[11px] font-normal text-text-muted">space</b> toggle
          </span>}
          <span className="max-[620px]:hidden">
            <b className="font-mono text-[11px] font-normal text-text-muted">⏎</b> open
          </span>
          <span>
            <b className="font-mono text-[11px] font-normal text-text-muted">/</b> search
          </span>
          <span className="max-[920px]:hidden">
            <b className="font-mono text-[11px] font-normal text-text-muted">⌘\</b> panel
          </span>
        </div>
      </div>

      <UndoToast toast={toast} onDismiss={() => setToast(null)} />
    </div>
    </NavCountsProvider>
  );
}

function SurfaceLoading({ label }: { label: string }) {
  return (
    <main className="col-start-2 row-start-1 px-8 py-6 text-xs text-text-faint max-[1100px]:col-start-1">
      Loading {label.toLowerCase()}…
    </main>
  );
}
