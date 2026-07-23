import { AlertTriangle, ArrowLeft, Check, Plus, Server } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { scopeProjectDir, useAppScope } from "../../contexts/ScopeContext";
import { useModalFocus } from "../../hooks/useModalFocus";
import {
  applyMcpCliOperation,
  applyMcpOperation,
  previewMcpCliOperation,
  previewMcpOperation,
  type EditableMcpDefinition,
  type McpCliOperation,
  type McpOperationPreview,
  type McpProjectOperation,
} from "../../lib/mcp-api";

type TargetScope = "user" | "project" | "local";
type Transport = EditableMcpDefinition["type"];

export function NewMcpModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { scope } = useAppScope();
  const projectDir = scopeProjectDir(scope);
  const queryClient = useQueryClient();
  const dialogRef = useRef<HTMLDivElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const [target, setTarget] = useState<TargetScope>(scope.kind === "project" ? "project" : "user");
  const [transport, setTransport] = useState<Transport>("stdio");
  const [name, setName] = useState("");
  const [command, setCommand] = useState("");
  const [argsText, setArgsText] = useState("");
  const [url, setUrl] = useState("");
  const [timeout, setTimeoutValue] = useState("");
  const [alwaysLoad, setAlwaysLoad] = useState<"default" | "yes" | "no">("default");
  const [preview, setPreview] = useState<McpOperationPreview | null>(null);
  const [operation, setOperation] = useState<McpProjectOperation | McpCliOperation | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setTarget(scope.kind === "project" ? "project" : "user");
    setTransport("stdio");
    setName("");
    setCommand("");
    setArgsText("");
    setUrl("");
    setTimeoutValue("");
    setAlwaysLoad("default");
    setPreview(null);
    setOperation(null);
    setError(null);
  }, [open, scope.kind]);

  useModalFocus({
    open,
    dialogRef,
    initialFocusRef: nameRef,
    onClose,
    canClose: !busy,
  });

  const definition = useMemo<EditableMcpDefinition>(() => {
    const shared = target === "project";
    return {
      type: transport,
      command: transport === "stdio" ? command.trim() : undefined,
      args: transport === "stdio"
        ? argsText.split("\n").map((entry) => entry.trim()).filter(Boolean)
        : undefined,
      url: transport === "stdio" ? undefined : url.trim(),
      timeout: shared && timeout.trim() ? Number(timeout) : null,
      alwaysLoad: shared
        ? alwaysLoad === "yes" ? true : alwaysLoad === "no" ? false : null
        : null,
    };
  }, [alwaysLoad, argsText, command, target, timeout, transport, url]);

  if (!open) return null;

  const canReview = name.trim().length > 0
    && (transport === "stdio" ? command.trim().length > 0 : url.trim().length > 0)
    && (!timeout.trim() || (Number.isInteger(Number(timeout)) && Number(timeout) >= 1000));

  async function reviewChange() {
    if (!canReview || busy) return;
    setBusy(true);
    setError(null);
    try {
      if (target === "project") {
        if (!projectDir) throw new Error("Project scope requires a selected project.");
        const next: McpProjectOperation = { action: "create", name: name.trim(), definition };
        setOperation(next);
        setPreview(await previewMcpOperation(projectDir, next));
      } else {
        const next: McpCliOperation = {
          action: "create",
          scope: target,
          name: name.trim(),
          definition,
        };
        setOperation(next);
        setPreview(await previewMcpCliOperation(next, projectDir));
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not review this MCP server.");
    } finally {
      setBusy(false);
    }
  }

  async function applyChange() {
    if (!operation || !preview || busy) return;
    setBusy(true);
    setError(null);
    try {
      if (operation.action === "create" && "scope" in operation) {
        await applyMcpCliOperation(operation, preview.fingerprint, projectDir);
      } else {
        if (!projectDir) throw new Error("Project scope requires a selected project.");
        await applyMcpOperation(projectDir, operation as McpProjectOperation, preview.fingerprint);
      }
      await queryClient.invalidateQueries({ queryKey: ["mcp"] });
      onClose();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not add this MCP server.");
    } finally {
      setBusy(false);
    }
  }

  return <div className="fixed inset-0 z-[var(--z-dialog)] flex items-center justify-center bg-black/40 p-4"
    onMouseDown={(event) => { if (!busy && event.target === event.currentTarget) onClose(); }}>
    <div ref={dialogRef} role="dialog" tabIndex={-1} aria-modal="true" aria-labelledby="new-mcp-title"
      className="flex max-h-[min(760px,calc(100vh-32px))] w-[min(600px,calc(100vw-32px))] min-h-0 flex-col overflow-hidden rounded-modal border border-border bg-bg-raised shadow-[var(--shadow-high)]">
      <div className="flex items-start gap-3 border-b border-border-subtle px-5 py-4">
        <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-control bg-bg-active text-text-muted"><Server size={16} /></span>
        <div className="min-w-0">
          <h2 id="new-mcp-title" className="text-title font-semibold text-text">Add MCP server</h2>
          <p className="mt-1 text-xs leading-5 text-text-faint">Create a subprocess or remote connection in the active scope. Every change is reviewed before it runs.</p>
        </div>
      </div>

      {preview ? <ReviewStep preview={preview} busy={busy} error={error}
        onBack={() => { setPreview(null); setOperation(null); setError(null); }}
        onApply={() => void applyChange()} />
        : <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          <FieldLabel htmlFor="new-mcp-name">Server name</FieldLabel>
          <input ref={nameRef} id="new-mcp-name" value={name} onChange={(event) => setName(event.target.value)}
            placeholder="sentry or shopify-dev-mcp"
            className="touch-control h-9 w-full rounded-control border border-border bg-bg-app px-2.5 font-mono text-ui text-text placeholder:text-text-faint focus:border-border-strong focus:outline-none" />

          <div className="mt-4">
            <div className="mb-1.5 text-xs text-text-faint">Install scope</div>
            {scope.kind === "user" ? <ScopeSummary label="Global · User" detail="Available across projects · managed through Claude CLI" />
              : <div className="grid grid-cols-2 rounded-control border border-border bg-bg-app p-0.5">
                {(["project", "local"] as const).map((option) => <button key={option} type="button"
                  aria-pressed={target === option}
                  onClick={() => {
                    setTarget(option);
                    if (option === "local" && transport === "ws") setTransport("http");
                  }}
                  className={`h-8 rounded-[5px] text-xs font-medium ${target === option ? "bg-bg-active text-text" : "text-text-faint hover:text-text-muted"}`}>
                  {option === "project" ? "Project · shared" : "Local · private"}
                </button>)}
              </div>}
            {projectDir ? <p className="mt-1.5 truncate font-mono text-[11px] text-text-faint" title={projectDir}>{projectDir}</p> : null}
          </div>

          <div className="mt-4">
            <div className="mb-1.5 text-xs text-text-faint">Transport</div>
            <div className={`grid gap-1.5 ${target === "project" ? "grid-cols-4" : "grid-cols-3"}`}>
              {(["stdio", "http", "sse", ...(target === "project" ? ["ws" as const] : [])] as Transport[]).map((option) =>
                <button key={option} type="button" aria-pressed={transport === option} onClick={() => setTransport(option)}
                  className={`h-9 rounded-control border font-mono text-xs uppercase active:scale-[0.97] ${transport === option ? "border-text-faint bg-bg-active text-text" : "border-border text-text-faint hover:bg-bg-hover"}`}>
                  {option}
                </button>)}
            </div>
          </div>

          {transport === "stdio" ? <>
            <FieldLabel htmlFor="new-mcp-command" className="mt-4">Command</FieldLabel>
            <input id="new-mcp-command" value={command} onChange={(event) => setCommand(event.target.value)}
              placeholder="npx"
              className="touch-control h-9 w-full rounded-control border border-border bg-bg-app px-2.5 font-mono text-ui text-text placeholder:text-text-faint focus:border-border-strong focus:outline-none" />
            <FieldLabel htmlFor="new-mcp-args" className="mt-3">Arguments <span className="text-text-faint">— one per line</span></FieldLabel>
            <textarea id="new-mcp-args" value={argsText} onChange={(event) => setArgsText(event.target.value)}
              placeholder={"-y\n@shopify/dev-mcp"}
              className="min-h-24 w-full resize-y rounded-control border border-border bg-bg-app px-2.5 py-2 font-mono text-ui leading-5 text-text placeholder:text-text-faint focus:border-border-strong focus:outline-none" />
          </> : <>
            <FieldLabel htmlFor="new-mcp-url" className="mt-4">Endpoint URL</FieldLabel>
            <input id="new-mcp-url" value={url} onChange={(event) => setUrl(event.target.value)}
              placeholder={transport === "ws" ? "wss://example.com/mcp" : "https://example.com/mcp"}
              className="touch-control h-9 w-full rounded-control border border-border bg-bg-app px-2.5 font-mono text-ui text-text placeholder:text-text-faint focus:border-border-strong focus:outline-none" />
          </>}

          {target === "project" ? <div className="mt-4 grid grid-cols-2 gap-3">
            <div>
              <FieldLabel htmlFor="new-mcp-timeout">Timeout <span className="text-text-faint">— optional ms</span></FieldLabel>
              <input id="new-mcp-timeout" inputMode="numeric" value={timeout} onChange={(event) => setTimeoutValue(event.target.value)}
                placeholder="5000"
                className="touch-control h-9 w-full rounded-control border border-border bg-bg-app px-2.5 font-mono text-ui text-text placeholder:text-text-faint focus:border-border-strong focus:outline-none" />
            </div>
            <div>
              <FieldLabel htmlFor="new-mcp-always-load">Always load</FieldLabel>
              <select id="new-mcp-always-load" value={alwaysLoad} onChange={(event) => setAlwaysLoad(event.target.value as typeof alwaysLoad)}
                className="touch-control h-9 w-full rounded-control border border-border bg-bg-app px-2.5 text-ui text-text focus:border-border-strong focus:outline-none">
                <option value="default">Default</option>
                <option value="yes">Yes</option>
                <option value="no">No</option>
              </select>
            </div>
          </div> : null}

          <div className="mt-4 flex gap-2 rounded-control border border-warn/20 bg-warn/5 px-3 py-2.5">
            <AlertTriangle size={14} className="mt-0.5 shrink-0 text-warn" />
            <p className="text-[11px] leading-4 text-text-muted">
              {transport === "stdio"
                ? "Claude will execute this command when the server connects. Review every argument and prefer trusted packages."
                : "Claude will make network requests to this endpoint. Authentication fields remain an advanced configuration task."}
            </p>
          </div>
          {error ? <p role="alert" className="mt-3 text-xs leading-5 text-danger">{error}</p> : null}
        </div>}

      {!preview ? <div className="flex flex-none justify-end gap-2 border-t border-border-subtle px-5 py-3">
        <button type="button" disabled={busy} onClick={onClose}
          className="touch-control h-9 rounded-control border border-border px-3.5 text-ui text-text-muted hover:border-border-strong hover:text-text active:scale-[0.97] disabled:opacity-60">Cancel</button>
        <button type="button" disabled={!canReview || busy} onClick={() => void reviewChange()}
          className="touch-control flex h-9 items-center gap-1.5 rounded-control bg-primary px-3.5 text-ui font-medium text-primary-fg active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-60">
          <Plus size={14} />{busy ? "Preparing…" : "Review server"}
        </button>
      </div> : null}
    </div>
  </div>;
}

function ReviewStep({ preview, busy, error, onBack, onApply }: {
  preview: McpOperationPreview;
  busy: boolean;
  error: string | null;
  onBack: () => void;
  onApply: () => void;
}) {
  return <div className="min-h-0 flex-1 overflow-y-auto">
    <div className="space-y-4 px-5 py-4">
      <div className="rounded-panel border border-border-subtle bg-bg-app p-3">
        <div className="text-xs font-medium text-text">{preview.summary}</div>
        <div className="mt-3 space-y-2">{preview.changes.map((change) => <div key={change} className="flex items-center gap-2 text-xs text-text-muted">
          <span className="flex h-4 w-4 items-center justify-center rounded-full bg-ok/10 text-ok"><Check size={11} /></span>{change}
        </div>)}</div>
      </div>
      {preview.warnings.map((warning) => <div key={warning}
        className="flex items-start gap-2 rounded-control border border-warn/30 bg-warn/5 px-3 py-2 text-xs leading-5 text-warn">
        <AlertTriangle size={14} className="mt-0.5 shrink-0" /><span>{warning}</span>
      </div>)}
      <div className="rounded-control border border-border-subtle px-3 py-2 text-xs leading-5 text-text-faint">
        Takes effect in a <b className="font-medium text-text-muted">new Claude session</b>.
      </div>
      {error ? <p role="alert" className="text-xs leading-5 text-danger">{error}</p> : null}
    </div>
    <div className="sticky bottom-0 flex items-center justify-between gap-2 border-t border-border-subtle bg-bg-raised px-5 py-3">
      <button type="button" onClick={onBack} disabled={busy}
        className="touch-control flex h-9 items-center gap-1.5 rounded-control border border-border px-3.5 text-xs text-text-muted hover:bg-bg-hover active:scale-[0.97] disabled:opacity-50">
        <ArrowLeft size={13} /> Back
      </button>
      <button type="button" onClick={onApply} disabled={busy}
        className="touch-control h-9 rounded-control bg-text px-3.5 text-xs font-medium text-bg-app active:scale-[0.97] disabled:opacity-50">
        {busy ? "Adding…" : "Add server"}
      </button>
    </div>
  </div>;
}

function FieldLabel({ htmlFor, className = "", children }: {
  htmlFor: string;
  className?: string;
  children: ReactNode;
}) {
  return <label htmlFor={htmlFor} className={`mb-1.5 block text-xs text-text-faint ${className}`}>{children}</label>;
}

function ScopeSummary({ label, detail }: { label: string; detail: string }) {
  return <div className="flex min-h-9 items-center gap-2 rounded-control border border-border-subtle bg-bg-app px-3">
    <span className="text-xs font-medium text-text">{label}</span>
    <span className="truncate text-[11px] text-text-faint">{detail}</span>
  </div>;
}
