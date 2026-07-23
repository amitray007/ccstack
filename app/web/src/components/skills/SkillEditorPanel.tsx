import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { CopyPlus, Eye, PencilLine, RefreshCcw, WrapText } from "lucide-react";
import type { SkillListItem } from "../../lib/skills-api";
import type { CommandListItem } from "../../lib/commands-api";
import type { AgentListItem } from "../../lib/agents-api";
import { sourceLabel, tierScopeLabel } from "../../lib/skills-api";
import { CodeEditor } from "./CodeEditor";
import { Chip } from "./Chip";
import { OverflowMenu, type OverflowMenuItem } from "./OverflowMenu";
import { Popover } from "./Popover";
import { useCapabilityEditor, type EditorStatus } from "../../hooks/useSkillEditor";
import { analyzeFrontmatter, frontmatterLineCount } from "../../lib/skill-editor-doc";
import { scopeProjectDir, useAppScope } from "../../contexts/ScopeContext";
import { usePluginOwnedCopies } from "../../hooks/usePluginOwnedCopies";
import {
  applyPluginOwnedCopy,
  previewPluginOwnedCopy,
  type PluginOwnedCopyAction,
  type PluginOwnedCopyPlan,
  type PluginOwnedCopySelector,
  type PluginOwnedCopyState,
} from "../../lib/plugin-owned-copies-api";
import { PluginOwnedCopyModal } from "./PluginOwnedCopyModal";

type DocumentMode = "preview" | "edit";

const MarkdownPreview = lazy(async () => {
  const module = await import("./MarkdownPreview");
  return { default: module.MarkdownPreview };
});

/**
 * W5 — the sidebar editor. Matches docs/render-sidebar-v3.html's chrome exactly: header (file
 * mark, dimmed dir path + emphasised filename, ⋯, ✕), a collapsed-by-default frontmatter fold
 * bar, the always-editable code surface, and a status line with the scope dot / dirty state /
 * ⌘S. Replaces the read-only "Content peek" stub plus the four stacked metadata sections that
 * used to sit above it (per D10 / sidebar-redesign.md: "the file IS the panel" — per-scope
 * detail moves into the scope-dot popover, file metadata into the path popover, and
 * Rename/Delete move into the header's ⋯ menu, since a permanently-visible button row is
 * exactly the chrome D10 is removing).
 */
export function SkillEditorPanel({
  item,
  content,
  contentLoading,
  contentError,
  onClose,
  onDirtyChange,
  onRename,
  onDelete,
  onOwnedCopyApplied,
}: {
  item: SkillListItem | CommandListItem | AgentListItem;
  content: string | undefined;
  contentLoading: boolean;
  contentError: boolean;
  onClose: () => void;
  /** Reports dirty state up to SkillsScreen, which is the single place that guards navigation
   * (row switch, j/k+Enter, Esc, and this panel's own Close button all funnel through
   * SkillsScreen's `select()`) — see SkillDetailPanel.tsx. */
  onDirtyChange: (dirty: boolean) => void;
  onRename?: () => void;
  onDelete?: () => void;
  onOwnedCopyApplied?: (path: string) => void;
}) {
  const { scope } = useAppScope();
  const queryClient = useQueryClient();
  const { data: ownedCopies } = usePluginOwnedCopies();
  const kind = item.surface.kind;
  const pluginOwned = "isPluginSkill" in item
    ? item.isPluginSkill
    : "isPluginCommand" in item
      ? item.isPluginCommand
      : item.isPluginAgent;
  const editor = useCapabilityEditor(kind, item.surface.path, content);
  const [frontmatterOpen, setFrontmatterOpen] = useState(false);
  const [caretLine, setCaretLine] = useState(1);
  const [wrapLines, setWrapLines] = useState(readWrapPreference);
  const [mode, setMode] = useState<DocumentMode>(readModePreference);
  const [copyPlan, setCopyPlan] = useState<PluginOwnedCopyPlan | null>(null);
  const [copyPending, setCopyPending] = useState(false);
  const [copyError, setCopyError] = useState<string | null>(null);

  const copyKind = kind === "skill" ? "skills" : kind === "command" ? "commands" : undefined;
  const pluginSource = item.source.kind === "plugin" ? item.source : undefined;
  const copyRecord = copyKind
    ? ownedCopies?.find((record) =>
        record.newPath === item.surface.path ||
        (pluginSource &&
          record.pluginId === pluginSource.pluginId &&
          record.kind === copyKind &&
          record.label === item.invocationName)
      )
    : undefined;
  const ownedCopyRow = copyRecord?.newPath === item.surface.path;
  const copySelector: PluginOwnedCopySelector | undefined = copyKind && (pluginSource || copyRecord)
    ? {
        pluginId: pluginSource?.pluginId ?? copyRecord!.pluginId,
        kind: copyKind,
        label: copyRecord?.label ?? item.invocationName,
        componentKey: copyRecord?.componentKey,
      }
    : undefined;

  const extent = useMemo(() => analyzeFrontmatter(editor.content), [editor.content]);

  // Reset the fold to collapsed whenever a DIFFERENT skill opens — an expanded fold from the
  // previously-viewed skill must not carry over and look like this skill's own state.
  useEffect(() => {
    setFrontmatterOpen(false);
  }, [item.surface.path]);

  useEffect(() => {
    try {
      localStorage.setItem(WRAP_STORAGE_KEY, String(wrapLines));
    } catch {
      // Wrapping still works for this session when storage is unavailable.
    }
  }, [wrapLines]);

  useEffect(() => {
    try {
      localStorage.setItem(MODE_STORAGE_KEY, mode);
    } catch {
      // The mode still works for this session when storage is unavailable.
    }
  }, [mode]);

  useEffect(() => {
    onDirtyChange(editor.isDirty);
    // Clear the parent's dirty flag on unmount (panel closed/skill switched away) so a stale
    // "dirty" from a since-closed editor never blocks a LATER, unrelated navigation.
    return () => onDirtyChange(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor.isDirty]);

  // Unsaved-changes guard on browser close/refresh/navigate-away — the in-app "Esc reverts,
  // ⌘S applies" flow plus SkillsScreen's navigation guard (above) cover in-app navigation; a
  // hard browser-level navigation (closing the tab, typing a new URL) bypasses both, so the
  // native beforeunload prompt is the backstop.
  useEffect(() => {
    function onBeforeUnload(e: BeforeUnloadEvent) {
      if (!editor.isDirty) return;
      e.preventDefault();
      e.returnValue = "";
    }
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [editor.isDirty]);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      const active = document.activeElement;
      const insideThisEditor =
        active instanceof Element && active.closest(`[data-capability-editor="${item.surface.path}"]`);
      if (!insideThisEditor) return;

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        void editor.save();
        return;
      }
      if (e.key === "Escape" && editor.isDirty) {
        // Only intercept Escape here when there's something to revert — otherwise let it
        // bubble to useSkillsKeyboard's document listener, which closes the panel (matching
        // "Esc reverts to disk content" as the editor-specific meaning, falling back to the
        // panel's own Esc-to-close when there's nothing local to revert).
        e.preventDefault();
        e.stopPropagation();
        editor.revert();
      }
    }
    document.addEventListener("keydown", onKeyDown, true);
    return () => document.removeEventListener("keydown", onKeyDown, true);
  }, [editor, item.surface.path]);

  const pathParts = item.surface.path.split("/");
  const fileName = pathParts.at(-1) ?? (kind === "skill" ? "SKILL.md" : `${kind}.md`);
  const dirLabel = pathParts.at(-2) ?? "";

  const menuItems: OverflowMenuItem[] = [
    ...(onRename ? [{ key: "rename", label: "Rename", onSelect: onRename }] : []),
    ...(ownedCopyRow && copyRecord?.inspection.upstream !== "missing"
      ? [{
          key: "reset-plugin-copy",
          label: "Reset to plugin version",
          onSelect: () => void beginCopyAction("reset"),
        }]
      : []),
    ...(ownedCopyRow
      ? [{
          key: "remove-plugin-copy",
          label: "Remove owned copy",
          onSelect: () => void beginCopyAction("remove"),
          destructive: true,
        }]
      : []),
    { key: "copy-path", label: "Copy path", onSelect: () => void navigator.clipboard?.writeText(item.surface.path) },
    ...(onDelete ? [{ key: "delete", label: "Delete", onSelect: onDelete, destructive: true }] : []),
  ];

  const statusText = statusLineText(editor.status, editor.changedLineCount, editor.errorMessage);

  async function beginCopyAction(action: PluginOwnedCopyAction) {
    if (!copySelector) return;
    setCopyPending(true);
    setCopyError(null);
    try {
      setCopyPlan(await previewPluginOwnedCopy({
        projectDir: scopeProjectDir(scope),
        view: scope.kind,
      }, action, copySelector));
    } catch (error) {
      setCopyError(error instanceof Error ? error.message : "Could not review this plugin copy.");
    } finally {
      setCopyPending(false);
    }
  }

  async function confirmCopyAction(plan: PluginOwnedCopyPlan) {
    if (!copySelector) return;
    const result = await applyPluginOwnedCopy({
      projectDir: scopeProjectDir(scope),
      view: scope.kind,
    }, plan.action, copySelector, plan.fingerprint);
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["plugin-owned-copies"] }),
      queryClient.invalidateQueries({ queryKey: ["skills"] }),
      queryClient.invalidateQueries({ queryKey: ["commands"] }),
      queryClient.invalidateQueries({ queryKey: ["nav-counts"] }),
    ]);
    if (plan.action === "adopt") onOwnedCopyApplied?.(result.newPath);
    if (plan.action === "remove") onClose();
  }

  return (
    <aside
      className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden border-l border-border-subtle"
      data-hairline-left
      data-capability-editor={item.surface.path}
      aria-label={`${item.invocationName} document`}
    >
      {/* header — Pierre's [data-header]: mark, dimmed dir + filename, actions right */}
      <div className="flex min-h-11 flex-none items-center gap-2 border-b border-border-subtle py-0 pl-4 pr-3">
        <span className="flex h-4 w-4 flex-none items-center justify-center rounded bg-bg-active font-mono text-[9px] text-text-muted">
          cs
        </span>
        <span className="min-w-0 flex-1 truncate font-mono text-[13px]" title={item.surface.path}>
          <span className="text-text-faint">{dirLabel ? `${dirLabel}/` : ""}</span>
          <span className="text-text">{fileName}</span>
        </span>
        <div className="flex h-7 flex-none items-center rounded-control border border-border bg-bg-raised p-0.5" role="group" aria-label="Document mode">
          <ModeButton mode="preview" activeMode={mode} onSelect={setMode} />
          <ModeButton mode="edit" activeMode={mode} onSelect={setMode} />
        </div>
        <span className="shrink-0 max-[480px]:hidden">
          <Chip title={sourceLabel(item.source)}>{sourceLabel(item.source)}</Chip>
        </span>
        {mode === "edit" ? (
          <button
            type="button"
            aria-pressed={wrapLines}
            aria-label={wrapLines ? "Disable text wrapping" : "Wrap long lines"}
            title={wrapLines ? "Disable text wrapping" : "Wrap long lines"}
            onClick={() => setWrapLines((current) => !current)}
            className="touch-icon-target group flex h-7 w-7 flex-none items-center justify-center active:scale-[0.97] focus-visible:outline-none"
          >
            <span
              className={`flex h-7 w-7 items-center justify-center rounded-control group-focus-visible:ring-2 group-focus-visible:ring-focus ${
                wrapLines
                  ? "bg-bg-active text-text"
                  : "text-text-faint group-hover:bg-bg-hover group-hover:text-text"
              }`}
            >
              <WrapText aria-hidden="true" size={14} strokeWidth={1.8} />
            </span>
          </button>
        ) : null}
        <OverflowMenu items={menuItems} ariaLabel="More actions" />
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="touch-icon-target group flex h-6 w-6 flex-none items-center justify-center active:scale-[0.97] focus-visible:outline-none"
        >
          <span className="flex h-6 w-6 items-center justify-center rounded-control text-text-faint group-hover:bg-bg-hover group-hover:text-text group-focus-visible:ring-2 group-focus-visible:ring-focus">
            ✕
          </span>
        </button>
      </div>

      {copySelector ? (
        <div className="flex min-h-10 flex-none items-center gap-3 border-b border-border-subtle bg-bg-raised px-4 py-2">
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-medium text-text">
              {ownedCopyRow
                ? `Owned copy · ${ownedCopyStateLabel(copyRecord!.inspection.state)}`
                : copyRecord
                  ? "An editable owned copy already exists"
                  : "Plugin-managed source is read-only"}
            </p>
            <p className={`mt-0.5 truncate text-[11px] ${copyError ? "text-danger" : "text-text-faint"}`} title={copyError ?? copyRecord?.newPath}>
              {copyError ??
                (ownedCopyRow
                  ? ownedCopyDescription(copyRecord!.inspection.state)
                  : copyRecord?.newPath ?? "Create a scope-native copy without changing the plugin cache.")}
            </p>
          </div>
          {pluginOwned && copyRecord ? (
            <button
              type="button"
              onClick={() => onOwnedCopyApplied?.(copyRecord.newPath)}
              className="touch-control h-8 shrink-0 rounded-control border border-border px-3 text-ui text-text-muted hover:border-border-strong hover:text-text"
            >
              Open owned copy
            </button>
          ) : ownedCopyRow ? (
            copyRecord.inspection.upstream === "missing" ? null : (
              <button
                type="button"
                disabled={copyPending}
                onClick={() => void beginCopyAction("reset")}
                className="touch-control flex h-8 shrink-0 items-center gap-1.5 rounded-control border border-border px-3 text-ui text-text-muted hover:border-border-strong hover:text-text disabled:opacity-60"
              >
                <RefreshCcw aria-hidden="true" className="h-3.5 w-3.5" />
                {copyRecord.inspection.upstream === "changed" ? "Review upstream" : "Reset from plugin"}
              </button>
            )
          ) : (
            <button
              type="button"
              disabled={copyPending}
              onClick={() => void beginCopyAction("adopt")}
              className="touch-control flex h-8 shrink-0 items-center gap-1.5 rounded-control bg-text px-3 text-ui font-medium text-bg-app hover:opacity-90 disabled:opacity-60"
            >
              <CopyPlus aria-hidden="true" className="h-3.5 w-3.5" />
              {copyPending ? "Reviewing…" : "Create owned copy"}
            </button>
          )}
        </div>
      ) : null}

      {/* frontmatter fold — collapsed by default; the frontmatter stays part of the document
          either way (see skill-editor-doc.ts), this only controls whether it's mounted for
          editing right now. */}
      {mode === "edit" && extent.hasFrontmatter ? (
        <button
          type="button"
          onClick={() => setFrontmatterOpen((o) => !o)}
          className="flex flex-none items-center gap-0 border-b border-border-subtle bg-bg-raised text-left text-xs text-text-faint hover:text-text-muted"
        >
          <span className="w-11 shrink-0 text-center text-[11px]">{frontmatterOpen ? "⌄" : "›"}</span>
          <span className="flex-1 truncate py-1.5 pr-3">
            frontmatter, {frontmatterLineCount(extent)} lines
            {extent.keys.length > 0 ? (
              <span className="ml-2.5 font-mono text-[11px] text-text-faint">{extent.keys.join(" · ")}</span>
            ) : null}
          </span>
        </button>
      ) : null}

      {/* the code surface */}
      <div className="min-h-0 flex-1 overflow-auto bg-bg-app">
        {contentLoading ? (
          <div className="px-4 py-3 text-xs text-text-faint">Loading…</div>
        ) : contentError ? (
          <div className="px-4 py-3 text-xs text-danger">Could not load content.</div>
        ) : mode === "preview" ? (
          <Suspense fallback={<div className="px-4 py-3 text-xs text-text-faint">Rendering preview…</div>}>
            <MarkdownPreview content={editor.content} documentName={item.invocationName} />
          </Suspense>
        ) : (
          <>
            {extent.hasFrontmatter && frontmatterOpen ? (
              <div className="border-b border-border-subtle">
                <FrontmatterBlock
                  fullContent={editor.content}
                  extent={extent}
                  onChangeFullContent={editor.setContent}
                  readOnly={pluginOwned}
                  readOnlyReason={pluginOwned ? readOnlyReason(kind) : undefined}
                  onCaretLine={setCaretLine}
                  activeLine={caretLine}
                  wrapLines={wrapLines}
                />
              </div>
            ) : null}
            <BodyBlock
              fullContent={editor.content}
              extent={extent}
              onChangeFullContent={editor.setContent}
              readOnly={pluginOwned}
              readOnlyReason={pluginOwned ? readOnlyReason(kind) : undefined}
              onCaretLine={setCaretLine}
              activeLine={caretLine}
              wrapLines={wrapLines}
            />
          </>
        )}
      </div>

      {/* status line — the path popover is the one flexible-width element (min-w-0 + truncate);
          the dot, scope popover, and right-side status/⌘S group all stay fixed-width so a long
          absolute path never pushes "N lines changed · ⌘S" off the edge of the panel. */}
      <div className="flex h-[30px] flex-none items-center gap-2.5 border-t border-border-subtle px-4 text-xs text-text-faint">
        <span className={`h-1.5 w-1.5 flex-none rounded-full ${editor.status === "error" ? "bg-danger" : "bg-ok"}`} />
        <Popover
          ariaLabel="Per-scope precedence"
          trigger={<span className="whitespace-nowrap font-mono text-[11px] text-text-faint hover:text-text-muted">{pluginOwned ? sourceLabel(item.source) : "scope"}</span>}
        >
          <PerScopePopoverContent item={item} />
        </Popover>
        <span className="min-w-0 flex-1">
          <Popover
            ariaLabel="File details"
            fill
            trigger={
              <span className="block truncate font-mono text-[11px] text-text-faint hover:text-text-muted" title={item.surface.path}>
                {item.surface.path}
              </span>
            }
          >
            <FileDetailsPopoverContent item={item} />
          </Popover>
        </span>
        <span className="ml-auto flex shrink-0 items-center gap-2 whitespace-nowrap">
          {pluginOwned ? (
            <span title={`Plugin ${kind}s live in the marketplace cache and are read-only here.`}>read-only · plugin</span>
          ) : (
            <>
              <span>{statusText}</span>
              {editor.status === "dirty-diffed" ? (
                <>
                  <kbd className="rounded border border-border border-b-2 px-1 font-mono text-[10px] text-text-muted">⌘S</kbd>
                  <span>apply · live</span>
                </>
              ) : null}
            </>
          )}
        </span>
      </div>
      <PluginOwnedCopyModal
        plan={copyPlan}
        onClose={() => setCopyPlan(null)}
        onConfirm={confirmCopyAction}
      />
    </aside>
  );
}

function ownedCopyStateLabel(state: PluginOwnedCopyState): string {
  switch (state) {
    case "clean":
      return "matches plugin baseline";
    case "owned-modified":
      return "locally edited";
    case "upstream-changed":
      return "plugin update available";
    case "diverged":
      return "local and plugin changes";
    case "owned-missing":
      return "owned file missing";
    case "upstream-missing":
      return "plugin source unavailable";
    case "unadopted":
      return "not adopted";
  }
}

function ownedCopyDescription(state: PluginOwnedCopyState): string {
  switch (state) {
    case "clean":
      return "This editable file still matches its recorded plugin version.";
    case "owned-modified":
      return "Local edits are independent; reset is available from the actions menu.";
    case "upstream-changed":
      return "The plugin changed since this copy was created. Review before replacing it.";
    case "diverged":
      return "Both this copy and the plugin changed. Reset will replace local edits.";
    case "owned-missing":
      return "The managed destination is missing; remove or reset the record.";
    case "upstream-missing":
      return "The plugin source cannot be resolved. The owned file remains editable.";
    case "unadopted":
      return "No ccstack ownership record exists.";
  }
}

function readOnlyReason(kind: "skill" | "command" | "agent") {
  return `Plugin ${kind}s live in the marketplace cache and are owned by the marketplace.`;
}

const WRAP_STORAGE_KEY = "ccstack:skill-editor-wrap";
const MODE_STORAGE_KEY = "ccstack:document-mode";

function readWrapPreference(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return localStorage.getItem(WRAP_STORAGE_KEY) === "true";
  } catch {
    return false;
  }
}

function readModePreference(): DocumentMode {
  if (typeof window === "undefined") return "preview";
  try {
    return localStorage.getItem(MODE_STORAGE_KEY) === "edit" ? "edit" : "preview";
  } catch {
    return "preview";
  }
}

function ModeButton({
  mode,
  activeMode,
  onSelect,
}: {
  mode: DocumentMode;
  activeMode: DocumentMode;
  onSelect: (mode: DocumentMode) => void;
}) {
  const active = mode === activeMode;
  const label = mode === "preview" ? "Preview Markdown" : "Edit source";
  const Icon = mode === "preview" ? Eye : PencilLine;
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={active}
      onClick={() => onSelect(mode)}
      className={`flex h-6 w-7 items-center justify-center rounded-[4px] active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus ${
        active ? "bg-bg-active text-text" : "text-text-faint hover:bg-bg-hover hover:text-text-muted"
      }`}
    >
      <Icon size={13} strokeWidth={1.8} aria-hidden="true" />
    </button>
  );
}

function statusLineText(status: EditorStatus, changedLineCount: number, errorMessage: string | null): string {
  switch (status) {
    case "clean":
      return "saved";
    case "dirty-pending":
      return "checking…";
    case "dirty-diffed":
      return `${changedLineCount} line${changedLineCount === 1 ? "" : "s"} changed`;
    case "dirty-noop":
      return "saved"; // edits cancelled back to original bytes
    case "saving":
      return "saving…";
    case "error":
      return errorMessage ?? "error";
  }
}

/** Splits the full document string at the frontmatter/body boundary WITHOUT losing any bytes —
 * editing either half writes back into the single `content` state via a splice, so the
 * document the dry-run sees is always whole (frontmatter fold's acceptance requirement). */
function FrontmatterBlock({
  fullContent,
  extent,
  onChangeFullContent,
  readOnly,
  readOnlyReason: reason,
  onCaretLine,
  activeLine,
  wrapLines,
}: {
  fullContent: string;
  extent: ReturnType<typeof analyzeFrontmatter>;
  onChangeFullContent: (next: string) => void;
  readOnly?: boolean;
  readOnlyReason?: string;
  onCaretLine: (line: number) => void;
  activeLine: number;
  wrapLines: boolean;
}) {
  const lines = fullContent.split("\n");
  // Fence lines included: startLine-1 is the opening `---`, endLine is the closing `---`.
  const blockLines = lines.slice(extent.startLine - 1, extent.endLine + 1);
  const blockText = blockLines.join("\n");

  function handleChange(nextBlockText: string) {
    const nextBlockLines = nextBlockText.split("\n");
    const next = [...lines.slice(0, extent.startLine - 1), ...nextBlockLines, ...lines.slice(extent.endLine + 1)].join(
      "\n",
    );
    onChangeFullContent(next);
  }

  return (
    <CodeEditor
      value={blockText}
      onChange={handleChange}
      firstLineNumber={extent.startLine}
      mode="frontmatter"
      activeLine={activeLine}
      readOnly={readOnly}
      readOnlyReason={reason}
      onCaretLine={onCaretLine}
      wrapLines={wrapLines}
      aria-label="Frontmatter"
    />
  );
}

function BodyBlock({
  fullContent,
  extent,
  onChangeFullContent,
  readOnly,
  readOnlyReason: reason,
  onCaretLine,
  activeLine,
  wrapLines,
}: {
  fullContent: string;
  extent: ReturnType<typeof analyzeFrontmatter>;
  onChangeFullContent: (next: string) => void;
  readOnly?: boolean;
  readOnlyReason?: string;
  onCaretLine: (line: number) => void;
  activeLine: number;
  wrapLines: boolean;
}) {
  const lines = fullContent.split("\n");
  const bodyStart = extent.hasFrontmatter ? extent.endLine + 1 : 0;
  const bodyLines = lines.slice(bodyStart);
  const bodyText = bodyLines.join("\n");

  function handleChange(nextBodyText: string) {
    const next = [...lines.slice(0, bodyStart), ...nextBodyText.split("\n")].join("\n");
    onChangeFullContent(next);
  }

  return (
    <CodeEditor
      value={bodyText}
      onChange={handleChange}
      firstLineNumber={bodyStart + 1}
      mode="body"
      activeLine={activeLine}
      readOnly={readOnly}
      readOnlyReason={reason}
      onCaretLine={onCaretLine}
      autoFocus
      wrapLines={wrapLines}
      aria-label="File body"
    />
  );
}

function PerScopePopoverContent({ item }: { item: SkillListItem | CommandListItem | AgentListItem }) {
  if ("isPluginAgent" in item) {
    if (item.isPluginAgent) return <div>Enabled via whole-plugin enablement.</div>;
    return item.denySources.length > 0
      ? <div>Delegation denied by {item.denySources.map(tierScopeLabel).join(", ")}.</div>
      : <div>No Agent(name) deny rule resolves for this agent.</div>;
  }
  const perTier = item.override?.perTier ?? [];
  const pluginOwned = "isPluginSkill" in item ? item.isPluginSkill : item.isPluginCommand;
  if (pluginOwned) {
    return <div>Enabled via plugin enablement — not reachable by skillOverrides.</div>;
  }
  if (perTier.length === 0) {
    return <div>No settings tiers resolved for this scope.</div>;
  }
  return (
    <div className="flex flex-col gap-1.5">
      {perTier.map((tier) => (
        <div key={tier.source} className="flex items-center gap-2">
          <span className="min-w-0 flex-1 truncate">{tierScopeLabel(tier.source)}</span>
          <span className="shrink-0 text-text-faint">
            {tier.value === undefined ? "no override" : tier.value}
            {tier.isWinner ? " — wins" : ""}
          </span>
        </div>
      ))}
    </div>
  );
}

function FileDetailsPopoverContent({ item }: { item: SkillListItem | CommandListItem | AgentListItem }) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="break-all font-mono text-[11px] text-text">{item.surface.path}</div>
      {item.surface.isSymlink ? (
        <div>
          Symlink → <span className="break-all font-mono">{item.surface.realPath}</span>
        </div>
      ) : null}
      {item.source.kind === "plugin" ? (
        <div>
          Owned by plugin <span className="text-text-muted">{item.source.pluginName}</span> ({item.source.marketplace})
        </div>
      ) : null}
    </div>
  );
}
