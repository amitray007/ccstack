import { useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, ArrowLeft, Cable, Check, ChevronDown, Plus } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { scopeProjectDir, useAppScope } from "../../contexts/ScopeContext";
import { useModalFocus } from "../../hooks/useModalFocus";
import {
  applyCustomLsp,
  previewCustomLsp,
  type CustomLspOperation,
  type CustomLspPreview,
  type CustomLspScope,
} from "../../lib/lsp-api";

export function NewLspModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { scope } = useAppScope();
  const projectDir = scopeProjectDir(scope);
  const queryClient = useQueryClient();
  const dialogRef = useRef<HTMLDivElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const [target, setTarget] = useState<CustomLspScope>(scope.kind === "project" ? "project" : "user");
  const [name, setName] = useState("");
  const [command, setCommand] = useState("");
  const [argsText, setArgsText] = useState("");
  const [mappingsText, setMappingsText] = useState("");
  const [diagnostics, setDiagnostics] = useState<"on" | "off">("on");
  const [restartOnCrash, setRestartOnCrash] = useState(true);
  const [startupTimeout, setStartupTimeout] = useState("");
  const [shutdownTimeout, setShutdownTimeout] = useState("");
  const [maxRestarts, setMaxRestarts] = useState("");
  const [workspaceFolder, setWorkspaceFolder] = useState("");
  const [preview, setPreview] = useState<CustomLspPreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setTarget(scope.kind === "project" ? "project" : "user");
    setName("");
    setCommand("");
    setArgsText("");
    setMappingsText("");
    setDiagnostics("on");
    setRestartOnCrash(true);
    setStartupTimeout("");
    setShutdownTimeout("");
    setMaxRestarts("");
    setWorkspaceFolder("");
    setPreview(null);
    setError(null);
  }, [open, scope.kind]);

  useModalFocus({ open, dialogRef, initialFocusRef: nameRef, onClose, canClose: !busy });

  const operation = useMemo<CustomLspOperation>(() => ({
    scope: target,
    projectDir: target === "user" ? undefined : projectDir,
    definition: {
      name: name.trim(),
      command: command.trim(),
      args: argsText.split("\n").map((value) => value.trim()).filter(Boolean),
      extensionToLanguage: parseMappings(mappingsText),
      diagnostics: diagnostics === "on",
      restartOnCrash,
      workspaceFolder: workspaceFolder.trim() || undefined,
      startupTimeout: optionalInteger(startupTimeout),
      shutdownTimeout: optionalInteger(shutdownTimeout),
      maxRestarts: optionalInteger(maxRestarts),
    },
  }), [
    argsText, command, diagnostics, mappingsText, maxRestarts, name, projectDir,
    restartOnCrash, shutdownTimeout, startupTimeout, target, workspaceFolder,
  ]);

  if (!open) return null;
  const canReview = Boolean(name.trim() && command.trim() && mappingsText.trim())
    && (target === "user" || Boolean(projectDir));

  async function review() {
    if (!canReview || busy) return;
    setBusy(true);
    setError(null);
    try {
      setPreview(await previewCustomLsp(operation));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not prepare this custom LSP.");
    } finally {
      setBusy(false);
    }
  }

  async function apply() {
    if (!preview || busy) return;
    setBusy(true);
    setError(null);
    try {
      await applyCustomLsp(preview);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["lsp"] }),
        queryClient.invalidateQueries({ queryKey: ["plugins"] }),
      ]);
      onClose();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not add this custom LSP.");
    } finally {
      setBusy(false);
    }
  }

  return <div className="fixed inset-0 z-[var(--z-dialog)] flex items-center justify-center bg-black/40 p-4"
    onMouseDown={(event) => { if (!busy && event.target === event.currentTarget) onClose(); }}>
    <div ref={dialogRef} role="dialog" tabIndex={-1} aria-modal="true" aria-labelledby="new-lsp-title"
      className="flex max-h-[min(780px,calc(100vh-32px))] w-[min(620px,calc(100vw-32px))] min-h-0 flex-col overflow-hidden rounded-modal border border-border bg-bg-raised shadow-[var(--shadow-high)]">
      <div className="flex items-start gap-3 border-b border-border-subtle px-5 py-4">
        <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-control bg-bg-active text-text-muted"><Cable size={16} /></span>
        <div className="min-w-0">
          <h2 id="new-lsp-title" className="text-title font-semibold text-text">Add custom LSP</h2>
          <p className="mt-1 text-xs leading-5 text-text-faint">Author one focused Claude plugin, review its files and CLI actions, then install it in this scope.</p>
        </div>
      </div>

      {preview ? <Review preview={preview} busy={busy} error={error}
        onBack={() => { setPreview(null); setError(null); }} onApply={() => void apply()} />
        : <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          <FieldLabel htmlFor="new-lsp-name">Server name</FieldLabel>
          <input ref={nameRef} id="new-lsp-name" value={name} onChange={(event) => setName(event.target.value)}
            placeholder="typescript or biome"
            className="touch-control h-9 w-full rounded-control border border-border bg-bg-app px-2.5 font-mono text-ui text-text placeholder:text-text-faint focus:border-border-strong focus:outline-none" />
          <p className="mt-1.5 text-[11px] leading-4 text-text-faint">Lowercase letters, numbers, and hyphens. Each server gets its own plugin, so its plugin toggle controls only this LSP.</p>

          <div className="mt-4">
            <div className="mb-1.5 text-xs text-text-faint">Install scope</div>
            {scope.kind === "user"
              ? <ScopeSummary label="Global · User" detail="Available across projects" />
              : <div className="grid grid-cols-2 rounded-control border border-border bg-bg-app p-0.5">
                {(["project", "local"] as const).map((option) => <button key={option} type="button"
                  aria-pressed={target === option} onClick={() => setTarget(option)}
                  className={`h-8 rounded-[5px] text-xs font-medium active:scale-[0.98] ${target === option ? "bg-bg-active text-text" : "text-text-faint hover:text-text-muted"}`}>
                  {option === "project" ? "Project · shared" : "Local · private"}
                </button>)}
              </div>}
            {projectDir ? <p className="mt-1.5 truncate font-mono text-[11px] text-text-faint" title={projectDir}>{projectDir}</p> : null}
          </div>

          <FieldLabel htmlFor="new-lsp-command" className="mt-4">Command</FieldLabel>
          <input id="new-lsp-command" value={command} onChange={(event) => setCommand(event.target.value)}
            placeholder="typescript-language-server"
            className="touch-control h-9 w-full rounded-control border border-border bg-bg-app px-2.5 font-mono text-ui text-text placeholder:text-text-faint focus:border-border-strong focus:outline-none" />
          <FieldLabel htmlFor="new-lsp-args" className="mt-3">Arguments <span className="text-text-faint">— one per line</span></FieldLabel>
          <textarea id="new-lsp-args" value={argsText} onChange={(event) => setArgsText(event.target.value)}
            placeholder="--stdio"
            className="min-h-20 w-full resize-y rounded-control border border-border bg-bg-app px-2.5 py-2 font-mono text-ui leading-5 text-text placeholder:text-text-faint focus:border-border-strong focus:outline-none" />

          <FieldLabel htmlFor="new-lsp-mappings" className="mt-3">File mappings <span className="text-text-faint">— extension=language id</span></FieldLabel>
          <textarea id="new-lsp-mappings" value={mappingsText} onChange={(event) => setMappingsText(event.target.value)}
            placeholder={".ts=typescript\n.tsx=typescriptreact"}
            className="min-h-24 w-full resize-y rounded-control border border-border bg-bg-app px-2.5 py-2 font-mono text-ui leading-5 text-text placeholder:text-text-faint focus:border-border-strong focus:outline-none" />

          <div className="mt-4 grid grid-cols-2 gap-3 max-[520px]:grid-cols-1">
            <div>
              <FieldLabel htmlFor="new-lsp-diagnostics">Diagnostics</FieldLabel>
              <div className="relative">
                <select id="new-lsp-diagnostics" value={diagnostics} onChange={(event) => setDiagnostics(event.target.value as "on" | "off")}
                  className="touch-control h-9 w-full appearance-none rounded-control border border-border bg-bg-app pl-2.5 pr-9 text-ui text-text focus:border-border-strong focus:outline-none">
                  <option value="on">Inject into Claude context</option>
                  <option value="off">Navigation only</option>
                </select>
                <ChevronDown aria-hidden="true" size={14}
                  className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-text-faint" />
              </div>
            </div>
            <label className="flex min-h-9 items-center gap-2 self-end rounded-control border border-border-subtle bg-bg-app px-3 text-xs text-text-muted">
              <input type="checkbox" checked={restartOnCrash} onChange={(event) => setRestartOnCrash(event.target.checked)} />
              Restart after a crash
            </label>
          </div>

          <details className="mt-4 rounded-control border border-border-subtle bg-bg-app">
            <summary className="cursor-pointer px-3 py-2 text-xs font-medium text-text-muted">Advanced lifecycle</summary>
            <div className="grid grid-cols-2 gap-3 border-t border-border-subtle px-3 py-3 max-[520px]:grid-cols-1">
              <NumberField id="new-lsp-startup" label="Startup timeout · ms" value={startupTimeout} onChange={setStartupTimeout} />
              <NumberField id="new-lsp-shutdown" label="Shutdown timeout · ms" value={shutdownTimeout} onChange={setShutdownTimeout} />
              <NumberField id="new-lsp-restarts" label="Max restarts" value={maxRestarts} onChange={setMaxRestarts} />
              <div>
                <FieldLabel htmlFor="new-lsp-workspace">Workspace folder</FieldLabel>
                <input id="new-lsp-workspace" value={workspaceFolder} onChange={(event) => setWorkspaceFolder(event.target.value)}
                  placeholder="Session default"
                  className="touch-control h-9 w-full rounded-control border border-border bg-bg-raised px-2.5 font-mono text-ui text-text placeholder:text-text-faint focus:border-border-strong focus:outline-none" />
              </div>
            </div>
          </details>

          <div className="mt-4 flex gap-2 rounded-control border border-warn/20 bg-warn/5 px-3 py-2.5">
            <AlertTriangle size={14} className="mt-0.5 shrink-0 text-warn" />
            <p className="text-[11px] leading-4 text-text-muted">Claude executes this command with your user permissions when it opens a matching file. Use a trusted executable and keep arguments separate from the command.</p>
          </div>
          {error ? <p role="alert" className="mt-3 text-xs leading-5 text-danger">{error}</p> : null}
        </div>}

      {!preview ? <div className="flex flex-none justify-end gap-2 border-t border-border-subtle px-5 py-3">
        <button type="button" disabled={busy} onClick={onClose}
          className="touch-control h-9 rounded-control border border-border px-3.5 text-ui text-text-muted hover:border-border-strong hover:text-text active:scale-[0.97] disabled:opacity-60">Cancel</button>
        <button type="button" disabled={!canReview || busy} onClick={() => void review()}
          className="touch-control flex h-9 items-center gap-1.5 rounded-control bg-primary px-3.5 text-ui font-medium text-primary-fg active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-60">
          <Plus size={14} />{busy ? "Preparing…" : "Review plugin"}
        </button>
      </div> : null}
    </div>
  </div>;
}

function Review({ preview, busy, error, onBack, onApply }: {
  preview: CustomLspPreview;
  busy: boolean;
  error: string | null;
  onBack: () => void;
  onApply: () => void;
}) {
  return <div className="min-h-0 flex-1 overflow-y-auto">
    <div className="space-y-4 px-5 py-4">
      <div className="rounded-panel border border-border-subtle bg-bg-app p-3">
        <div className="text-xs font-medium text-text">{preview.diff.summary}</div>
        <p className="mt-1 break-all font-mono text-[11px] leading-4 text-text-faint">{preview.pluginId}</p>
        <div className="mt-3 space-y-2">{preview.diff.files.map((file) => <div key={file.path} className="flex items-start gap-2 text-xs text-text-muted">
          <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-ok/10 text-ok"><Check size={11} /></span>
          <span className="min-w-0 break-all font-mono text-[11px] leading-4">{file.path}</span>
        </div>)}</div>
      </div>
      <div>
        <div className="mb-2 text-xs font-medium text-text">Claude CLI actions</div>
        <div className="overflow-hidden rounded-control border border-border-subtle bg-bg-app">
          {preview.commands.map((command) => <div key={command.join("\u0000")}
            className="border-b border-border-subtle px-3 py-2 font-mono text-[11px] leading-4 text-text-faint last:border-b-0">
            $ {command.join(" ")}
          </div>)}
        </div>
      </div>
      {preview.warnings.map((warning) => <div key={warning}
        className="flex items-start gap-2 rounded-control border border-warn/30 bg-warn/5 px-3 py-2 text-xs leading-5 text-warn">
        <AlertTriangle size={14} className="mt-0.5 shrink-0" /><span>{warning}</span>
      </div>)}
      <div className="rounded-control border border-border-subtle px-3 py-2 text-xs leading-5 text-text-faint">
        The plugin is available in a <b className="font-medium text-text-muted">new Claude session</b>. Its plugin toggle becomes this server’s enable/disable control.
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
        {busy ? "Adding…" : "Add custom LSP"}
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

function NumberField({ id, label, value, onChange }: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return <div>
    <FieldLabel htmlFor={id}>{label}</FieldLabel>
    <input id={id} inputMode="numeric" value={value} onChange={(event) => onChange(event.target.value)}
      placeholder="Default"
      className="touch-control h-9 w-full rounded-control border border-border bg-bg-raised px-2.5 font-mono text-ui text-text placeholder:text-text-faint focus:border-border-strong focus:outline-none" />
  </div>;
}

function ScopeSummary({ label, detail }: { label: string; detail: string }) {
  return <div className="flex min-h-9 items-center gap-2 rounded-control border border-border-subtle bg-bg-app px-3">
    <span className="text-xs font-medium text-text">{label}</span>
    <span className="truncate text-[11px] text-text-faint">{detail}</span>
  </div>;
}

function parseMappings(value: string): Record<string, string> {
  const mappings: Record<string, string> = {};
  for (const line of value.split("\n")) {
    const separator = line.indexOf("=");
    if (separator < 0) continue;
    const extension = line.slice(0, separator).trim();
    const language = line.slice(separator + 1).trim();
    if (extension) mappings[extension] = language;
  }
  return mappings;
}

function optionalInteger(value: string): number | undefined {
  return value.trim() ? Number(value) : undefined;
}
