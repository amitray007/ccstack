import { useQueryClient } from "@tanstack/react-query";
import { ChevronDown, ShieldAlert } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { scopeProjectDir, useAppScope } from "../../contexts/ScopeContext";
import { useModalFocus } from "../../hooks/useModalFocus";
import {
  applyHookOperation,
  previewHookOperation,
  type EditableSettingsScope,
  type HookHandlerType,
  type HookListItem,
  type HookMutationOperation,
} from "../../lib/hooks-api";
import type { SettingsMutationPreview } from "../../lib/settings-operations-api";
import { SettingsReview } from "../settings/SettingsReview";

const EVENTS = [
  "SessionStart", "SessionEnd", "Setup", "UserPromptSubmit", "UserPromptExpansion",
  "Stop", "StopFailure", "MessageDisplay", "Notification", "PreToolUse", "PostToolUse",
  "PostToolUseFailure", "PostToolBatch", "PermissionRequest", "PermissionDenied",
  "SubagentStart", "SubagentStop", "TaskCreated", "TaskCompleted", "TeammateIdle",
  "InstructionsLoaded", "ConfigChange", "PreCompact", "PostCompact", "CwdChanged",
  "FileChanged", "WorktreeCreate", "WorktreeRemove", "Elicitation", "ElicitationResult",
];

export function HookEditorModal({ open, initial, onClose }: {
  open: boolean;
  initial?: HookListItem;
  onClose: () => void;
}) {
  const { scope } = useAppScope();
  const projectDir = scopeProjectDir(scope);
  const queryClient = useQueryClient();
  const dialogRef = useRef<HTMLDivElement>(null);
  const firstRef = useRef<HTMLSelectElement>(null);
  const [target, setTarget] = useState<EditableSettingsScope>("user");
  const [event, setEvent] = useState("PreToolUse");
  const [matcher, setMatcher] = useState("");
  const [type, setType] = useState<HookHandlerType>("command");
  const [primary, setPrimary] = useState("");
  const [secondary, setSecondary] = useState("");
  const [filter, setFilter] = useState("");
  const [timeout, setTimeoutValue] = useState("");
  const [statusMessage, setStatusMessage] = useState("");
  const [asyncHandler, setAsyncHandler] = useState(false);
  const [preview, setPreview] = useState<SettingsMutationPreview<HookMutationOperation> | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setTarget(initial?.operationTarget?.scope ?? (scope.kind === "project" ? "project" : "user"));
    setEvent(initial?.event ?? "PreToolUse");
    setMatcher(initial?.matcher ?? "");
    setType(initial?.handler.type ?? "command");
    setPrimary(initial
      ? initial.handler.command ?? initial.handler.prompt ?? initial.handler.url ?? initial.handler.server ?? ""
      : "");
    setSecondary(initial?.handler.tool ?? "");
    setFilter(initial?.handler.if ?? "");
    setTimeoutValue(initial?.handler.timeout?.toString() ?? "");
    setStatusMessage(initial?.handler.statusMessage ?? "");
    setAsyncHandler(initial?.handler.async ?? false);
    setPreview(null);
    setError(null);
  }, [initial, open, scope.kind]);

  useModalFocus({ open, dialogRef, initialFocusRef: firstRef, onClose, canClose: !busy });

  const handler = useMemo<Record<string, unknown>>(() => ({
    type,
    ...(type === "command" ? { command: primary.trim() } : {}),
    ...(type === "prompt" || type === "agent" ? { prompt: primary.trim() } : {}),
    ...(type === "http" ? { url: primary.trim() } : {}),
    ...(type === "mcp_tool" ? { server: primary.trim(), tool: secondary.trim() } : {}),
    ...(filter.trim() ? { if: filter.trim() } : {}),
    ...(timeout.trim() ? { timeout: Number(timeout) } : {}),
    ...(statusMessage.trim() ? { statusMessage: statusMessage.trim() } : {}),
    ...(type === "command" && asyncHandler ? { async: true } : {}),
  }), [asyncHandler, filter, primary, secondary, statusMessage, timeout, type]);

  const operation = useMemo<HookMutationOperation>(() => initial?.operationTarget
    ? {
        action: "update",
        scope: initial.operationTarget.scope,
        event: initial.event,
        groupIndex: initial.operationTarget.groupIndex,
        handlerIndex: initial.operationTarget.handlerIndex,
        handler,
      }
    : {
        action: "create",
        scope: target,
        event,
        matcher: matcher.trim() || undefined,
        handler,
      }, [event, handler, initial, matcher, target]);

  if (!open) return null;
  const canReview = Boolean(primary.trim() && (type !== "mcp_tool" || secondary.trim())
    && (!timeout.trim() || Number(timeout) > 0));

  async function review() {
    if (!canReview || busy) return;
    setBusy(true);
    setError(null);
    try {
      setPreview(await previewHookOperation(operation, projectDir));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not prepare this hook.");
    } finally {
      setBusy(false);
    }
  }

  async function apply() {
    if (!preview || busy) return;
    setBusy(true);
    setError(null);
    try {
      await applyHookOperation(preview, projectDir);
      await queryClient.invalidateQueries({ queryKey: ["hooks"] });
      onClose();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not apply this hook.");
    } finally {
      setBusy(false);
    }
  }

  return <div className="fixed inset-0 z-[var(--z-dialog)] flex items-center justify-center bg-black/40 p-4"
    onMouseDown={(mouseEvent) => { if (!busy && mouseEvent.target === mouseEvent.currentTarget) onClose(); }}>
    <div ref={dialogRef} role="dialog" tabIndex={-1} aria-modal="true" aria-labelledby="hook-editor-title"
      className="flex max-h-[min(760px,calc(100vh-32px))] w-[min(620px,calc(100vw-32px))] min-h-0 flex-col overflow-hidden rounded-modal border border-border bg-bg-raised shadow-[var(--shadow-high)]">
      <div className="flex items-start gap-3 border-b border-border-subtle px-5 py-4">
        <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-control bg-bg-active text-text-muted"><ShieldAlert size={16} /></span>
        <div className="min-w-0">
          <h2 id="hook-editor-title" className="text-title font-semibold text-text">{initial ? "Edit hook" : "Add hook"}</h2>
          <p className="mt-1 text-xs leading-5 text-text-faint">Hooks execute outside the sandbox. Review the exact settings diff before it becomes live.</p>
        </div>
      </div>
      {preview
        ? <SettingsReview preview={preview} busy={busy} error={error}
            onBack={() => { setPreview(null); setError(null); }} onApply={() => void apply()} />
        : <>
          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
            {!initial && scope.kind === "project" ? <div className="mb-4 grid grid-cols-2 rounded-control border border-border bg-bg-app p-0.5">
              {(["project", "local"] as const).map((option) => <button key={option} type="button"
                aria-pressed={target === option} onClick={() => setTarget(option)}
                className={`h-8 rounded-[5px] text-xs font-medium active:scale-[0.98] ${target === option ? "bg-bg-active text-text" : "text-text-faint hover:text-text-muted"}`}>
                {option === "project" ? "Project · shared" : "Local · private"}
              </button>)}
            </div> : null}
            <div className="grid grid-cols-2 gap-3 max-[520px]:grid-cols-1">
              <Field label="Event" htmlFor="hook-event"><SelectShell><select ref={firstRef} id="hook-event"
                disabled={Boolean(initial)} value={event} onChange={(changeEvent) => setEvent(changeEvent.target.value)}
                className="touch-control h-9 w-full appearance-none rounded-control border border-border bg-bg-app pl-2.5 pr-9 text-ui text-text focus:border-border-strong focus:outline-none disabled:opacity-60">
                {EVENTS.map((name) => <option key={name}>{name}</option>)}
              </select></SelectShell></Field>
              <Field label="Handler type" htmlFor="hook-type"><SelectShell><select id="hook-type"
                value={type} onChange={(changeEvent) => setType(changeEvent.target.value as HookHandlerType)}
                className="touch-control h-9 w-full appearance-none rounded-control border border-border bg-bg-app pl-2.5 pr-9 text-ui text-text focus:border-border-strong focus:outline-none">
                <option value="command">Command</option><option value="prompt">Prompt</option>
                <option value="agent">Agent</option><option value="http">HTTP</option><option value="mcp_tool">MCP tool</option>
              </select></SelectShell></Field>
            </div>
            {!initial ? <Field label="Matcher" htmlFor="hook-matcher" className="mt-3">
              <input id="hook-matcher" value={matcher} onChange={(changeEvent) => setMatcher(changeEvent.target.value)}
                placeholder="Bash, Edit|Write, or *"
                className="touch-control h-9 w-full rounded-control border border-border bg-bg-app px-2.5 font-mono text-ui text-text placeholder:text-text-faint focus:border-border-strong focus:outline-none" />
            </Field> : <p className="mt-3 text-[11px] text-text-faint">Matcher remains <span className="font-mono text-text-muted">{initial.matcher || "*"}</span>. Create a new matcher group to change it.</p>}
            <Field label={primaryLabel(type)} htmlFor="hook-primary" className="mt-3">
              {type === "command" || type === "prompt" || type === "agent"
                ? <textarea id="hook-primary" value={primary} onChange={(changeEvent) => setPrimary(changeEvent.target.value)}
                    placeholder={primaryPlaceholder(type)}
                    className="min-h-24 w-full resize-y rounded-control border border-border bg-bg-app px-2.5 py-2 font-mono text-ui leading-5 text-text placeholder:text-text-faint focus:border-border-strong focus:outline-none" />
                : <input id="hook-primary" value={primary} onChange={(changeEvent) => setPrimary(changeEvent.target.value)}
                    placeholder={primaryPlaceholder(type)}
                    className="touch-control h-9 w-full rounded-control border border-border bg-bg-app px-2.5 font-mono text-ui text-text placeholder:text-text-faint focus:border-border-strong focus:outline-none" />}
            </Field>
            {type === "mcp_tool" ? <Field label="Tool name" htmlFor="hook-tool" className="mt-3">
              <input id="hook-tool" value={secondary} onChange={(changeEvent) => setSecondary(changeEvent.target.value)}
                placeholder="validate_change"
                className="touch-control h-9 w-full rounded-control border border-border bg-bg-app px-2.5 font-mono text-ui text-text placeholder:text-text-faint focus:border-border-strong focus:outline-none" />
            </Field> : null}
            <div className="mt-3 grid grid-cols-2 gap-3 max-[520px]:grid-cols-1">
              <Field label="Tool filter (if)" htmlFor="hook-if">
                <input id="hook-if" value={filter} onChange={(changeEvent) => setFilter(changeEvent.target.value)}
                  placeholder="Bash(git status)"
                  className="touch-control h-9 w-full rounded-control border border-border bg-bg-app px-2.5 font-mono text-ui text-text placeholder:text-text-faint focus:border-border-strong focus:outline-none" />
              </Field>
              <Field label="Timeout · seconds" htmlFor="hook-timeout">
                <input id="hook-timeout" inputMode="numeric" value={timeout} onChange={(changeEvent) => setTimeoutValue(changeEvent.target.value)}
                  placeholder="Default"
                  className="touch-control h-9 w-full rounded-control border border-border bg-bg-app px-2.5 font-mono text-ui text-text placeholder:text-text-faint focus:border-border-strong focus:outline-none" />
              </Field>
            </div>
            <Field label="Status message" htmlFor="hook-status" className="mt-3">
              <input id="hook-status" value={statusMessage} onChange={(changeEvent) => setStatusMessage(changeEvent.target.value)}
                placeholder="Checking project policy"
                className="touch-control h-9 w-full rounded-control border border-border bg-bg-app px-2.5 text-ui text-text placeholder:text-text-faint focus:border-border-strong focus:outline-none" />
            </Field>
            {type === "command" ? <label className="mt-3 flex min-h-9 cursor-pointer items-center gap-2 rounded-control border border-border-subtle px-3 text-xs text-text-muted">
              <input type="checkbox" checked={asyncHandler} onChange={(changeEvent) => setAsyncHandler(changeEvent.target.checked)} />
              Run asynchronously
            </label> : null}
            {initial?.handler.hasHiddenFields ? <p className="mt-3 rounded-control border border-warn/30 px-3 py-2 text-[11px] leading-4 text-warn">Hidden and unknown fields remain byte-preserved. HTTP header values are never sent to this editor.</p> : null}
            {error ? <p role="alert" className="mt-3 text-xs leading-5 text-danger">{error}</p> : null}
          </div>
          <div className="flex flex-none justify-end gap-2 border-t border-border-subtle px-5 py-3">
            <button type="button" disabled={busy} onClick={onClose}
              className="touch-control h-9 rounded-control border border-border px-3.5 text-ui text-text-muted hover:border-border-strong hover:text-text active:scale-[0.97] disabled:opacity-60">Cancel</button>
            <button type="button" disabled={!canReview || busy} onClick={() => void review()}
              className="touch-control h-9 rounded-control bg-primary px-3.5 text-ui font-medium text-primary-fg active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-60">{busy ? "Preparing…" : "Review change"}</button>
          </div>
        </>}
    </div>
  </div>;
}

function Field({ label, htmlFor, className = "", children }: {
  label: string; htmlFor: string; className?: string; children: ReactNode;
}) {
  return <div className={className}><label htmlFor={htmlFor} className="mb-1.5 block text-xs text-text-faint">{label}</label>{children}</div>;
}

function SelectShell({ children }: { children: ReactNode }) {
  return <div className="relative"><ChevronDown size={14} aria-hidden="true" className="pointer-events-none absolute right-3 top-1/2 z-10 -translate-y-1/2 text-text-faint" />{children}</div>;
}

function primaryLabel(type: HookHandlerType) {
  return type === "command" ? "Command" : type === "http" ? "URL" : type === "mcp_tool" ? "Server name" : "Prompt";
}

function primaryPlaceholder(type: HookHandlerType) {
  return type === "command"
    ? 'node "$CLAUDE_PROJECT_DIR/scripts/check.mjs"'
    : type === "http"
      ? "https://hooks.example.com/pre-tool"
      : type === "mcp_tool"
        ? "security-server"
        : "Review $ARGUMENTS and return a decision.";
}
