import { Ban, CheckCircle2, ChevronRight, Clock3, Copy, PencilLine, Trash2, X } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type {
  McpOperationPreview,
  McpCliOperation,
  McpProjectOperation,
  McpServerListItem,
  RedactedEntry,
} from "../../lib/mcp-api";
import {
  applyMcpCliOperation,
  applyMcpOperation,
  previewMcpCliOperation,
  previewMcpOperation,
} from "../../lib/mcp-api";
import { usePanelWidth, shouldFullscreenPanel, shouldOverlayPanel } from "../../hooks/usePanelWidth";
import { scopeProjectDir, useAppScope } from "../../contexts/ScopeContext";
import { FluidMiddleTruncate } from "../MiddleTruncate";
import { PanelSash } from "../skills/PanelSash";
import { McpEditorForm } from "./McpEditorForm";
import { McpOperationReview } from "./McpOperationReview";
import { McpToggle } from "./McpToggle";

function accessLabel(item: McpServerListItem) {
  if (item.access === "approved") return "Approved";
  if (item.access === "rejected") return "Rejected";
  if (item.access === "pending") return "Pending review";
  return "Not gated";
}

function resolutionLabel(item: McpServerListItem) {
  return item.resolution.split("-").map((part) => part[0]?.toUpperCase() + part.slice(1)).join(" ");
}

function authLabel(item: McpServerListItem) {
  if (item.auth === "needs-auth") return "Needs authentication";
  if (item.auth === "configured") return "Authentication configured";
  if (item.auth === "not-required") return "No authentication configured";
  return "Authentication unknown";
}

function FieldRows({ entries, empty }: { entries?: RedactedEntry[]; empty: string }) {
  if (!entries?.length) return <p className="text-xs text-text-faint">{empty}</p>;
  return <div className="overflow-hidden rounded-control border border-border-subtle">{entries.map((entry) => <div key={entry.key}
    className="flex min-h-8 items-center gap-3 border-b border-border-subtle px-2.5 last:border-b-0">
    <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-text-muted">{entry.key}</span>
    <span className="shrink-0 text-[11px] text-text-faint">{entry.valueKind === "environment-reference" ? "environment reference" : entry.valueKind === "empty" ? "empty" : "configured · hidden"}</span>
  </div>)}</div>;
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return <section className="border-b border-border-subtle px-4 py-4">
    <h3 className="mb-2.5 text-[11px] font-medium uppercase tracking-[0.12em] text-text-faint">{title}</h3>
    {children}
  </section>;
}

function KeyValue({ label, value, mono = false }: { label: string; value: ReactNode; mono?: boolean }) {
  return <div className="flex min-h-7 items-start gap-4 text-xs">
    <span className="w-28 shrink-0 text-text-faint">{label}</span>
    <span className={`min-w-0 flex-1 break-words text-text-muted ${mono ? "font-mono text-[11px]" : ""}`}>{value}</span>
  </div>;
}

export function McpDetailPanel({ item, onToggle, onClose }: {
  item: McpServerListItem;
  onToggle: () => void;
  onClose: () => void;
}) {
  const panel = usePanelWidth();
  const overlay = shouldOverlayPanel(panel.viewportWidth, panel.width);
  const fullscreen = shouldFullscreenPanel(panel.viewportWidth);
  const definition = item.safeDefinition;
  const { scope } = useAppScope();
  const projectDir = scopeProjectDir(scope);
  const queryClient = useQueryClient();
  const [mode, setMode] = useState<"details" | "edit" | "review">("details");
  const [review, setReview] = useState<{
    owner: "project";
    operation: McpProjectOperation;
    preview: McpOperationPreview;
    returnMode: "details" | "edit";
  } | {
    owner: "claude";
    operation: McpCliOperation;
    preview: McpOperationPreview;
    returnMode: "details" | "edit";
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; danger?: boolean } | null>(null);
  const projectOwned = item.source.kind === "project" && Boolean(projectDir);
  const cliOwned = item.source.kind === "user" || item.source.kind === "local";
  const canEditDefinition = item.definitionEditability.canEdit;
  const isStdio = definition.type === "stdio";
  const isRemote = definition.type === "http" || definition.type === "sse" || definition.type === "ws";
  const environmentSecretFields = item.hardcodedSecretFields.filter((field) => field.startsWith("env."));
  const authenticationSecretFields = item.hardcodedSecretFields.filter((field) => field.startsWith("headers.") || field.startsWith("oauth."));

  useEffect(() => {
    setMode("details");
    setReview(null);
    setMessage(null);
  }, [item.id]);

  const beginReview = async (operation: McpProjectOperation, returnMode: "details" | "edit") => {
    if (!projectDir) return;
    setBusy(true);
    setMessage(null);
    try {
      const preview = await previewMcpOperation(projectDir, operation);
      setReview({ owner: "project", operation, preview, returnMode });
      setMode("review");
    } catch (error) {
      setMessage({ text: error instanceof Error ? error.message : "Could not review this MCP change.", danger: true });
    } finally {
      setBusy(false);
    }
  };

  const beginCliReview = async (operation: McpCliOperation, returnMode: "details" | "edit" = "details") => {
    setBusy(true);
    setMessage(null);
    try {
      const preview = await previewMcpCliOperation(operation, projectDir);
      setReview({ owner: "claude", operation, preview, returnMode });
      setMode("review");
    } catch (error) {
      setMessage({ text: error instanceof Error ? error.message : "Could not review this MCP change.", danger: true });
    } finally {
      setBusy(false);
    }
  };

  const applyReview = async () => {
    if (!review) return;
    setBusy(true);
    setMessage(null);
    try {
      if (review.owner === "project") {
        if (!projectDir) throw new Error("Project MCP changes require a selected project.");
        await applyMcpOperation(projectDir, review.operation, review.preview.fingerprint);
      } else {
        await applyMcpCliOperation(review.operation, review.preview.fingerprint, projectDir);
      }
      await queryClient.invalidateQueries({ queryKey: ["mcp"] });
      if (review.operation.action === "delete") {
        onClose();
        return;
      }
      setReview(null);
      setMode("details");
      setMessage({ text: "MCP configuration updated. Start a new Claude session to use it." });
    } catch (error) {
      setMessage({ text: error instanceof Error ? error.message : "Could not apply this MCP change.", danger: true });
    } finally {
      setBusy(false);
    }
  };

  return <div className={overlay ? "fixed inset-y-0 right-0 z-[var(--z-dialog)] flex min-h-0 max-w-full bg-bg-app" : "col-start-3 row-span-2 row-start-1 flex min-h-0"}
    style={{ width: fullscreen ? "100vw" : panel.width }}>
    {fullscreen ? null : <PanelSash value={panel.width} min={panel.MIN_WIDTH} max={panel.MAX_WIDTH}
      onPointerDown={panel.startDrag} isDragging={panel.isDragging} onDoubleClick={panel.resetWidth}
      onResizeBy={panel.resizeBy} onResizeTo={panel.setPanelWidth} />}
    <aside className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden border-l border-border-subtle" data-hairline-left aria-label={`${item.name} MCP server details`}>
      <div className="flex min-h-11 flex-none items-center gap-2 border-b border-border-subtle pl-4 pr-3">
        <span className="flex h-4 w-4 items-center justify-center rounded bg-bg-active font-mono text-[8px] text-text-muted">mcp</span>
        <span className="min-w-0 flex-1 truncate font-medium text-text">{item.name}</span>
        <button type="button" aria-label="Copy MCP identifier" title="Copy identifier" onClick={() => void navigator.clipboard?.writeText(item.registeredName)}
          className="touch-icon-target group flex h-7 w-7 items-center justify-center active:scale-[0.97] focus-visible:outline-none">
          <span className="flex h-7 w-7 items-center justify-center rounded-control text-text-faint group-hover:bg-bg-hover group-hover:text-text group-focus-visible:ring-2 group-focus-visible:ring-focus"><Copy size={14} /></span>
        </button>
        <button type="button" onClick={onClose} aria-label="Close"
          className="touch-icon-target group flex h-7 w-7 items-center justify-center active:scale-[0.97] focus-visible:outline-none">
          <span className="flex h-7 w-7 items-center justify-center rounded-control text-text-faint group-hover:bg-bg-hover group-hover:text-text group-focus-visible:ring-2 group-focus-visible:ring-focus"><X size={14} /></span>
        </button>
      </div>
      {message ? <div role={message.danger ? "alert" : "status"}
        className={`border-b px-4 py-2.5 text-xs leading-5 ${message.danger ? "border-danger/30 bg-danger/5 text-danger" : "border-ok/20 bg-ok/5 text-ok"}`}>
        {message.text}
      </div> : null}
      {mode === "edit" ? <McpEditorForm item={item}
        draft={review?.operation.action === "edit" || review?.operation.action === "replace"
          ? review.operation.definition
          : undefined}
        busy={busy} supportsAdvancedFields={projectOwned}
        onCancel={() => { setReview(null); setMode("details"); }}
        onReview={(nextDefinition) => {
          if (projectOwned) {
            void beginReview({ action: "edit", name: item.name, definition: nextDefinition }, "edit");
          } else if (cliOwned) {
            void beginCliReview({
              action: "replace",
              scope: item.source.kind as "user" | "local",
              name: item.name,
              definition: nextDefinition,
            }, "edit");
          }
        }} />
        : mode === "review" && review ? <McpOperationReview preview={review.preview} busy={busy}
          owner={review.owner} onBack={() => setMode(review.returnMode)} onApply={() => void applyReview()} />
          : <div className="min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto">
        <div className="overflow-hidden border-b border-border-subtle bg-bg-raised px-4 py-3">
          <div className="flex min-w-0 items-start gap-3 overflow-hidden">
            <div className="min-w-0 flex-1 overflow-hidden">
              <div className="truncate font-mono text-[12px] text-text" title={item.registeredName}>{item.registeredName}</div>
              <FluidMiddleTruncate value={item.endpointLabel} tail={24}
                className="mt-1 font-mono text-[11px] leading-4 text-text-faint" />
            </div>
            <span className="shrink-0 rounded border border-border px-2 py-0.5 text-[11px] text-text-muted">{item.source.label}</span>
          </div>
        </div>

        <Section title="Enablement">
          <div className="flex items-center gap-3">
            <McpToggle enabled={item.enablement.enabled}
              reason={item.enablement.canToggle ? undefined : item.enablement.reason}
              onToggle={item.enablement.canToggle ? onToggle : undefined} />
            <div className="min-w-0 flex-1">
              <div className="text-xs font-medium text-text">{item.enablement.enabled ? "Enabled" : "Disabled"}</div>
              <p className="mt-0.5 text-[11px] leading-4 text-text-faint">
                {item.enablement.canToggle
                  ? `Applies to new Claude sessions in ${projectDir ? "this project" : "Global scope"}.`
                  : item.enablement.reason}
              </p>
            </div>
          </div>
        </Section>

        <Section title="Resolution">
          <KeyValue label="Status" value={resolutionLabel(item)} />
          <KeyValue label="Access" value={accessLabel(item)} />
          <KeyValue label="Source" value={item.source.kind === "plugin" ? `Plugin · ${item.source.label}` : item.source.label} />
          {item.shadowedBy ? <KeyValue label="Winning source" value={item.shadowedBy.label} /> : null}
          <KeyValue label="Effect" value={item.effectTiming === "reload-plugins" ? "/reload-plugins" : "New Claude session"} />
          {item.approvalOpinions.map((opinion) => <KeyValue key={`${opinion.source}:${opinion.state}`} label="Approval source" value={`${opinion.source} · ${opinion.state}`} />)}
          {item.restrictionOpinions.map((opinion) => <KeyValue key={`${opinion.source}:${opinion.kind}`} label="Restriction source" value={`${opinion.source} · ${opinion.kind}`} />)}
        </Section>

        {projectOwned ? <Section title="Access">
          <p className="mb-2.5 text-xs leading-5 text-text-faint">Choose whether this shared project server is trusted on this machine. The choice is stored in the project’s private settings file.</p>
          <div className="grid grid-cols-3 gap-2">
            {([
              ["approved", "Approve"],
              ["rejected", "Reject"],
              ["pending", "Ask"],
            ] as const).map(([state, label]) => <button key={state} type="button" disabled={busy}
              aria-pressed={item.access === state}
              onClick={() => void beginReview({ action: "access", name: item.name, state }, "details")}
              className={`touch-control flex h-10 items-center justify-center gap-1.5 rounded-control border px-2 text-xs font-medium transition-transform duration-150 active:scale-[0.97] disabled:opacity-50 ${
                item.access === state ? "border-text-faint bg-bg-active text-text" : "border-border text-text-muted hover:bg-bg-hover"
              }`}>
              {state === "approved" ? <CheckCircle2 size={14} /> : state === "rejected" ? <Ban size={14} /> : <Clock3 size={14} />}
              <span>{label}</span>
            </button>)}
          </div>
        </Section> : null}

        <Section title="Actions">
          {projectOwned ? <div className="space-y-2">
            <button type="button" disabled={!canEditDefinition || busy} onClick={() => setMode("edit")}
              className="touch-control flex min-h-12 w-full items-center gap-3 rounded-control border border-border px-3.5 py-2 text-left text-xs text-text-muted transition-transform duration-150 hover:bg-bg-hover active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-40">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-control bg-bg-active text-text-muted"><PencilLine size={14} /></span>
              <span className="min-w-0 flex-1"><span className="block font-medium text-text">Edit configuration</span>
                <span className="mt-0.5 block text-[11px] leading-4 text-text-faint">{item.definitionEditability.reason ?? "Command, endpoint, timeout, and load behavior"}</span></span>
              <ChevronRight size={14} className="shrink-0 text-text-faint" />
            </button>
            <button type="button" disabled={busy}
              onClick={() => void beginReview({ action: "delete", name: item.name }, "details")}
              className="touch-control flex min-h-12 w-full items-center gap-3 rounded-control border border-danger/30 px-3.5 py-2 text-left text-xs text-danger transition-transform duration-150 hover:bg-danger/5 active:scale-[0.99] disabled:opacity-50">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-control bg-danger/5"><Trash2 size={14} /></span>
              <span className="min-w-0 flex-1"><span className="block font-medium">Remove project server</span>
                <span className="mt-0.5 block text-[11px] leading-4 text-danger/70">Review the complete removal before applying</span></span>
              <ChevronRight size={14} className="shrink-0 opacity-60" />
            </button>
          </div> : cliOwned ? <div className="space-y-2">
            <button type="button" disabled={!canEditDefinition || busy} onClick={() => setMode("edit")}
              className="touch-control flex min-h-12 w-full items-center gap-3 rounded-control border border-border px-3.5 py-2 text-left text-xs text-text-muted transition-transform duration-150 hover:bg-bg-hover active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-40">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-control bg-bg-active text-text-muted"><PencilLine size={14} /></span>
              <span className="min-w-0 flex-1"><span className="block font-medium text-text">Edit configuration</span>
                <span className="mt-0.5 block text-[11px] leading-4 text-text-faint">{item.definitionEditability.reason ?? "Command, arguments, or endpoint through Claude CLI"}</span></span>
              <ChevronRight size={14} className="shrink-0 text-text-faint" />
            </button>
            <button type="button" disabled={busy}
              onClick={() => void beginCliReview({
                action: "delete",
                scope: item.source.kind as "user" | "local",
                name: item.name,
              })}
              className="touch-control flex min-h-12 w-full items-center gap-3 rounded-control border border-danger/30 px-3.5 py-2 text-left text-xs text-danger transition-transform duration-150 hover:bg-danger/5 active:scale-[0.99] disabled:opacity-50">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-control bg-danger/5"><Trash2 size={14} /></span>
              <span className="min-w-0 flex-1"><span className="block font-medium">Remove {item.source.kind} server</span>
                <span className="mt-0.5 block text-[11px] leading-4 text-danger/70">Claude CLI owns and applies this removal</span></span>
              <ChevronRight size={14} className="shrink-0 opacity-60" />
            </button>
            <p className="text-[11px] leading-4 text-text-faint">Enablement is managed separately above. Editing replaces simple definitions through Claude CLI; complex hidden fields are never reconstructed.</p>
          </div> : <p className="text-xs leading-5 text-text-faint">{sourceActionCopy(item)}</p>}
        </Section>

        <Section title="Connection">
          <KeyValue label="Health" value="Not checked" />
          <p className="mt-1 text-xs leading-5 text-text-faint">ccstack does not probe connections automatically. A check would start configured subprocesses and make network requests.</p>
        </Section>

        <Section title="Transport">
          <KeyValue label="Type" value={definition.type} />
          {definition.command ? <KeyValue label="Command" value={definition.command} mono /> : null}
          {definition.args?.length ? <KeyValue label="Arguments" value={definition.args.join(" ")} mono /> : null}
          {definition.url !== undefined ? <KeyValue label="URL" value={definition.url || "Not configured"} mono /> : null}
          {definition.timeout !== undefined ? <KeyValue label="Timeout" value={`${definition.timeout} ms`} /> : null}
          {isStdio || isRemote ? <KeyValue label="Always load" value={definition.alwaysLoad === true ? "Yes" : definition.alwaysLoad === false ? "No" : "Default"} /> : null}
          {isRemote && definition.headersHelper ? <KeyValue label="Headers helper" value="Configured · command hidden" /> : null}
          {definition.unknownFields.length ? <KeyValue label="Other fields" value={definition.unknownFields.join(", ")} mono /> : null}
        </Section>

        {isRemote ? <Section title="Authentication">
          <KeyValue label="State" value={authLabel(item)} />
          {definition.oauthFields?.length ? <KeyValue label="OAuth fields" value={definition.oauthFields.join(", ")} mono /> : null}
          {authenticationSecretFields.length ? <div className="mt-2 rounded-control border border-warn/30 bg-warn/5 px-3 py-2 text-xs leading-5 text-warn">Possible literal credentials: {authenticationSecretFields.join(", ")}. Values are hidden from this UI.</div> : null}
        </Section> : null}

        {isStdio ? <Section title="Environment">
          <FieldRows entries={definition.env} empty="No environment entries declared." />
          {environmentSecretFields.length ? <div className="mt-2 rounded-control border border-warn/30 bg-warn/5 px-3 py-2 text-xs leading-5 text-warn">Possible literal credentials: {environmentSecretFields.join(", ")}. Values are hidden from this UI.</div> : null}
        </Section> : null}
        {isRemote ? <Section title="Headers">
          <FieldRows entries={definition.headers} empty="No static headers declared." />
        </Section> : null}

        {item.diagnostics.length ? <Section title="Diagnostics">
          <div className="space-y-2">{item.diagnostics.map((diagnostic, index) => <div key={`${diagnostic.code}:${index}`}
            className={`rounded-control border px-3 py-2 text-xs leading-5 ${diagnostic.severity === "error" ? "border-danger/30 text-danger" : diagnostic.severity === "warning" ? "border-warn/30 text-warn" : "border-border-subtle text-text-faint"}`}>
            {diagnostic.message}
          </div>)}</div>
        </Section> : null}

        <Section title="Source">
          <KeyValue label="Scope" value={item.source.kind} />
          <KeyValue label="Writable" value={cliOwned
            ? "Definition through Claude CLI · enablement through scoped settings"
            : item.source.readOnly
              ? "No · managed by Claude or its owner"
              : "Project .mcp.json and project-private access settings"} />
          {item.source.path ? <div className="mt-2 flex items-start gap-2 rounded-control border border-border-subtle px-2.5 py-2">
            <span className="min-w-0 flex-1 break-all font-mono text-[11px] leading-4 text-text-faint">{item.source.path}</span>
            <button type="button" aria-label="Copy source path" onClick={() => void navigator.clipboard?.writeText(item.source.path!)} className="touch-overlay-target shrink-0 text-text-faint hover:text-text"><Copy size={13} /></button>
          </div> : null}
        </Section>
      </div>}
      <div className="flex h-[30px] flex-none items-center gap-2.5 border-t border-border-subtle px-4 text-xs text-text-faint">
        <span className={`h-1.5 w-1.5 rounded-full ${item.resolution === "invalid" ? "bg-danger" : item.resolution === "effective" ? "bg-ok" : "bg-warn"}`} />
        <span className="shrink-0 whitespace-nowrap">{mode === "review"
          ? "reviewing change"
          : projectOwned
            ? "project configuration"
            : cliOwned
              ? `${item.source.kind} configuration`
              : "read-only inventory"}</span>
        <span className="ml-auto truncate">{item.effectTiming === "reload-plugins" ? "/reload-plugins" : "new session"}</span>
      </div>
    </aside>
  </div>;
}

function sourceActionCopy(item: McpServerListItem): string {
  if (item.source.kind === "local" || item.source.kind === "user") {
    return "Claude owns this definition in ~/.claude.json. ccstack routes supported changes through the Claude CLI instead of editing that file directly.";
  }
  if (item.source.kind === "plugin") {
    return "This definition belongs to a plugin installation. Manage its plugin or create a project-owned replacement; ccstack will not edit the plugin cache in place.";
  }
  if (item.source.kind === "connector") {
    return "Connector authentication and removal are owned by Claude.ai. This inventory can describe the connector but cannot safely rewrite its account state.";
  }
  if (item.source.kind === "managed") {
    return "Organization policy owns this server. Managed MCP definitions are intentionally read-only here.";
  }
  return "This MCP definition is read-only in the current scope.";
}
