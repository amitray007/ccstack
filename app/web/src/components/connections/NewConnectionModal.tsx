import { useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, ArrowLeft, Check, ChevronDown, Plus, RadioTower } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { scopeProjectDir, useAppScope } from "../../contexts/ScopeContext";
import { useModalFocus } from "../../hooks/useModalFocus";
import type { ChannelListItem } from "../../lib/channels-api";
import {
  applyCustomConnection,
  previewCustomConnection,
  type CustomConnectionKind,
  type CustomConnectionOperation,
  type CustomConnectionPreview,
  type CustomConnectionScope,
} from "../../lib/custom-connections-api";
import type { MonitorListItem } from "../../lib/monitors-api";

type EditableConnection = MonitorListItem | ChannelListItem;

export function NewConnectionModal({ kind, open, initial, onClose }: {
  kind: CustomConnectionKind;
  open: boolean;
  initial?: EditableConnection;
  onClose: () => void;
}) {
  const { scope } = useAppScope();
  const projectDir = scopeProjectDir(scope);
  const queryClient = useQueryClient();
  const dialogRef = useRef<HTMLDivElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const [target, setTarget] = useState<CustomConnectionScope>("user");
  const [name, setName] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [command, setCommand] = useState("");
  const [description, setDescription] = useState("");
  const [trigger, setTrigger] = useState<"always" | "skill">("always");
  const [skillName, setSkillName] = useState("");
  const [transport, setTransport] = useState<"stdio" | "http">("stdio");
  const [argsText, setArgsText] = useState("");
  const [url, setUrl] = useState("");
  const [preview, setPreview] = useState<CustomConnectionPreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const initialScope = initial && initial.installScope !== "managed"
      ? initial.installScope
      : scope.kind === "project" ? "project" : "user";
    setTarget(initialScope);
    setName(initial ? ("name" in initial ? initial.name : initial.server) : "");
    setDisplayName(initial && "server" in initial ? initial.displayName : "");
    setCommand(initial
      ? "command" in initial
        ? initial.command
        : initial.configuration.command ?? ""
      : "");
    setDescription(initial && "description" in initial ? initial.description : "");
    setTrigger(initial && "when" in initial && initial.when !== "always" ? "skill" : "always");
    setSkillName(initial && "when" in initial && initial.when !== "always"
      ? initial.when.slice("on-skill-invoke:".length)
      : "");
    setTransport(initial && "server" in initial && initial.configuration.transport === "http"
      ? "http"
      : "stdio");
    setArgsText(initial && "server" in initial ? initial.configuration.args.join("\n") : "");
    setUrl(initial && "server" in initial ? initial.configuration.url ?? "" : "");
    setPreview(null);
    setError(null);
  }, [initial, open, scope.kind]);

  useModalFocus({ open, dialogRef, initialFocusRef: nameRef, onClose, canClose: !busy });

  const operation = useMemo<CustomConnectionOperation>(() => ({
    kind,
    mode: initial ? "update" : "create",
    scope: target,
    projectDir: target === "user" ? undefined : projectDir,
    marketplaceName: initial?.marketplace,
    pluginName: initial?.pluginName,
    definition: kind === "monitor"
      ? {
          name: name.trim(),
          command: command.trim(),
          description: description.trim(),
          when: trigger === "always"
            ? "always"
            : `on-skill-invoke:${skillName.trim()}` as const,
        }
      : {
          name: name.trim(),
          displayName: displayName.trim(),
          transport,
          command: transport === "stdio" ? command.trim() : undefined,
          args: transport === "stdio"
            ? argsText.split("\n").map((value) => value.trim()).filter(Boolean)
            : [],
          url: transport === "http" ? url.trim() : undefined,
        },
  }), [
    argsText, command, description, displayName, initial, kind, name, projectDir,
    skillName, target, transport, trigger, url,
  ]);

  if (!open) return null;
  const canReview = kind === "monitor"
    ? Boolean(name.trim() && command.trim() && description.trim() &&
        (trigger === "always" || skillName.trim()))
    : Boolean(name.trim() && displayName.trim() &&
        (transport === "stdio" ? command.trim() : url.trim()));

  async function review() {
    if (!canReview || busy) return;
    setBusy(true);
    setError(null);
    try {
      setPreview(await previewCustomConnection(operation));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not prepare this connection.");
    } finally {
      setBusy(false);
    }
  }

  async function apply() {
    if (!preview || busy) return;
    setBusy(true);
    setError(null);
    try {
      await applyCustomConnection(preview);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: [kind === "monitor" ? "monitors" : "channels"] }),
        queryClient.invalidateQueries({ queryKey: ["plugins"] }),
      ]);
      onClose();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not apply this connection.");
    } finally {
      setBusy(false);
    }
  }

  const noun = kind === "monitor" ? "monitor" : "channel";
  return <div className="fixed inset-0 z-[var(--z-dialog)] flex items-center justify-center bg-black/40 p-4"
    onMouseDown={(event) => { if (!busy && event.target === event.currentTarget) onClose(); }}>
    <div ref={dialogRef} role="dialog" tabIndex={-1} aria-modal="true"
      aria-labelledby="new-connection-title"
      className="flex max-h-[min(760px,calc(100vh-32px))] w-[min(620px,calc(100vw-32px))] min-h-0 flex-col overflow-hidden rounded-modal border border-border bg-bg-raised shadow-[var(--shadow-high)]">
      <div className="flex items-start gap-3 border-b border-border-subtle px-5 py-4">
        <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-control bg-bg-active text-text-muted"><RadioTower size={16} /></span>
        <div className="min-w-0">
          <h2 id="new-connection-title" className="text-title font-semibold text-text">
            {initial ? `Edit ${noun}` : `Add custom ${noun}`}
          </h2>
          <p className="mt-1 text-xs leading-5 text-text-faint">
            {kind === "monitor"
              ? "Author a focused plugin for one persistent background command. Review every file and CLI action before applying."
              : "Bind one MCP server that already implements Claude’s experimental channel protocol, then launch it explicitly in a new session."}
          </p>
        </div>
      </div>

      {preview
        ? <Review preview={preview} busy={busy} error={error}
            onBack={() => { setPreview(null); setError(null); }}
            onApply={() => void apply()} />
        : <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
            <FieldLabel htmlFor="connection-name">{kind === "monitor" ? "Monitor name" : "Server name"}</FieldLabel>
            <input ref={nameRef} id="connection-name" value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder={kind === "monitor" ? "ci-watch" : "telegram"}
              className="touch-control h-9 w-full rounded-control border border-border bg-bg-app px-2.5 font-mono text-ui text-text placeholder:text-text-faint focus:border-border-strong focus:outline-none" />
            <p className="mt-1.5 text-[11px] leading-4 text-text-faint">
              Lowercase letters, numbers, and single hyphens. The generated plugin contains only this {noun}.
            </p>

            <div className="mt-4">
              <div className="mb-1.5 text-xs text-text-faint">Install scope</div>
              {initial || scope.kind === "user"
                ? <ScopeSummary label={target === "user" ? "Global · User" : target === "project" ? "Project · shared" : "Local · private"}
                    detail={initial ? "Scope is fixed while editing" : "Available across projects"} />
                : <div className="grid grid-cols-2 rounded-control border border-border bg-bg-app p-0.5">
                    {(["project", "local"] as const).map((option) => <button key={option}
                      type="button" aria-pressed={target === option}
                      onClick={() => setTarget(option)}
                      className={`h-8 rounded-[5px] text-xs font-medium active:scale-[0.98] ${target === option ? "bg-bg-active text-text" : "text-text-faint hover:text-text-muted"}`}>
                      {option === "project" ? "Project · shared" : "Local · private"}
                    </button>)}
                  </div>}
              {projectDir && target !== "user" ? <p className="mt-1.5 truncate font-mono text-[11px] text-text-faint" title={projectDir}>{projectDir}</p> : null}
            </div>

            {kind === "monitor"
              ? <>
                  <FieldLabel htmlFor="monitor-description" className="mt-4">Description</FieldLabel>
                  <textarea id="monitor-description" value={description}
                    onChange={(event) => setDescription(event.target.value)}
                    placeholder="Reports CI status changes for the current branch"
                    className="min-h-20 w-full resize-y rounded-control border border-border bg-bg-app px-2.5 py-2 text-ui leading-5 text-text placeholder:text-text-faint focus:border-border-strong focus:outline-none" />
                  <FieldLabel htmlFor="monitor-command" className="mt-3">Persistent shell command</FieldLabel>
                  <textarea id="monitor-command" value={command}
                    onChange={(event) => setCommand(event.target.value)}
                    placeholder={'cd "${CLAUDE_PLUGIN_ROOT}" && ./bin/watch-ci.sh'}
                    className="min-h-20 w-full resize-y rounded-control border border-border bg-bg-app px-2.5 py-2 font-mono text-ui leading-5 text-text placeholder:text-text-faint focus:border-border-strong focus:outline-none" />
                  <div className="mt-3 grid grid-cols-2 gap-3 max-[520px]:grid-cols-1">
                    <div>
                      <FieldLabel htmlFor="monitor-trigger">Arm trigger</FieldLabel>
                      <SelectShell>
                        <select id="monitor-trigger" value={trigger}
                          onChange={(event) => setTrigger(event.target.value as "always" | "skill")}
                          className="touch-control h-9 w-full appearance-none rounded-control border border-border bg-bg-app pl-2.5 pr-9 text-ui text-text focus:border-border-strong focus:outline-none">
                          <option value="always">Always · session start</option>
                          <option value="skill">On first skill invoke</option>
                        </select>
                      </SelectShell>
                    </div>
                    {trigger === "skill" ? <div>
                      <FieldLabel htmlFor="monitor-skill">Skill name</FieldLabel>
                      <input id="monitor-skill" value={skillName}
                        onChange={(event) => setSkillName(event.target.value)}
                        placeholder="deploy"
                        className="touch-control h-9 w-full rounded-control border border-border bg-bg-app px-2.5 font-mono text-ui text-text placeholder:text-text-faint focus:border-border-strong focus:outline-none" />
                    </div> : null}
                  </div>
                  <Warning>
                    The command is unsandboxed, lives for the whole session, and injects every stdout line into Claude context. A disabled plugin cannot stop a monitor already running.
                  </Warning>
                </>
              : <>
                  <FieldLabel htmlFor="channel-display-name" className="mt-4">Display name</FieldLabel>
                  <input id="channel-display-name" value={displayName}
                    onChange={(event) => setDisplayName(event.target.value)}
                    placeholder="Telegram"
                    className="touch-control h-9 w-full rounded-control border border-border bg-bg-app px-2.5 text-ui text-text placeholder:text-text-faint focus:border-border-strong focus:outline-none" />
                  <div className="mt-3">
                    <FieldLabel htmlFor="channel-transport">Transport</FieldLabel>
                    <SelectShell>
                      <select id="channel-transport" value={transport}
                        onChange={(event) => setTransport(event.target.value as "stdio" | "http")}
                        className="touch-control h-9 w-full appearance-none rounded-control border border-border bg-bg-app pl-2.5 pr-9 text-ui text-text focus:border-border-strong focus:outline-none">
                        <option value="stdio">stdio · local command</option>
                        <option value="http">HTTP · remote endpoint</option>
                      </select>
                    </SelectShell>
                  </div>
                  {transport === "stdio" ? <>
                    <FieldLabel htmlFor="channel-command" className="mt-3">Command</FieldLabel>
                    <input id="channel-command" value={command}
                      onChange={(event) => setCommand(event.target.value)}
                      placeholder="node"
                      className="touch-control h-9 w-full rounded-control border border-border bg-bg-app px-2.5 font-mono text-ui text-text placeholder:text-text-faint focus:border-border-strong focus:outline-none" />
                    <FieldLabel htmlFor="channel-args" className="mt-3">Arguments <span className="text-text-faint">— one per line</span></FieldLabel>
                    <textarea id="channel-args" value={argsText}
                      onChange={(event) => setArgsText(event.target.value)}
                      placeholder="./channel-server.js"
                      className="min-h-20 w-full resize-y rounded-control border border-border bg-bg-app px-2.5 py-2 font-mono text-ui leading-5 text-text placeholder:text-text-faint focus:border-border-strong focus:outline-none" />
                  </> : <>
                    <FieldLabel htmlFor="channel-url" className="mt-3">Server URL</FieldLabel>
                    <input id="channel-url" value={url}
                      onChange={(event) => setUrl(event.target.value)}
                      placeholder="https://channel.example.com/mcp"
                      className="touch-control h-9 w-full rounded-control border border-border bg-bg-app px-2.5 font-mono text-ui text-text placeholder:text-text-faint focus:border-border-strong focus:outline-none" />
                  </>}
                  <Warning>
                    This does not turn a normal MCP server into a channel. The server must implement <span className="font-mono">claude/channel</span>; selection takes effect only through <span className="font-mono">--channels</span> in a new session.
                  </Warning>
                </>}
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
  preview: CustomConnectionPreview;
  busy: boolean;
  error: string | null;
  onBack: () => void;
  onApply: () => void;
}) {
  return <div className="min-h-0 flex-1 overflow-y-auto">
    <div className="space-y-4 px-5 py-4">
      <div className="rounded-panel border border-border-subtle bg-bg-app p-3">
        <div className="text-xs font-medium text-text">{preview.diff.summary}</div>
        <div className="mt-2 space-y-1.5">{preview.diff.files.map((file) =>
          <div key={file.path} className="flex items-center gap-2 text-[11px]">
            <span className={`rounded px-1.5 py-0.5 ${file.before === undefined ? "bg-ok/10 text-ok" : "bg-bg-active text-text-muted"}`}>
              {file.before === undefined ? "create" : "update"}
            </span>
            <span className="min-w-0 flex-1 truncate font-mono text-text-faint" title={file.path}>{file.path}</span>
          </div>)}</div>
      </div>
      <div>
        <h3 className="mb-2 text-[11px] font-medium uppercase tracking-[0.12em] text-text-faint">Claude CLI actions</h3>
        <div className="overflow-hidden rounded-control border border-border-subtle">
          {preview.commands.map((command, index) => <div key={command.join("\0")}
            className="flex gap-2 border-b border-border-subtle px-3 py-2 last:border-b-0">
            <span className="text-[11px] tabular-nums text-text-faint">{index + 1}</span>
            <span className="min-w-0 break-all font-mono text-[11px] text-text-muted">{command.join(" ")}</span>
          </div>)}
        </div>
      </div>
      <div className="space-y-2">{preview.warnings.map((warning) =>
        <div key={warning} className="flex gap-2 rounded-control border border-warn/20 bg-warn/5 px-3 py-2 text-[11px] leading-4 text-text-muted">
          <AlertTriangle size={13} className="mt-0.5 shrink-0 text-warn" /><span>{warning}</span>
        </div>)}</div>
      {error ? <p role="alert" className="text-xs leading-5 text-danger">{error}</p> : null}
    </div>
    <div className="sticky bottom-0 flex justify-end gap-2 border-t border-border-subtle bg-bg-raised px-5 py-3">
      <button type="button" disabled={busy} onClick={onBack}
        className="touch-control flex h-9 items-center gap-1.5 rounded-control border border-border px-3.5 text-ui text-text-muted active:scale-[0.97] disabled:opacity-60">
        <ArrowLeft size={14} /> Back
      </button>
      <button type="button" disabled={busy} onClick={onApply}
        className="touch-control flex h-9 items-center gap-1.5 rounded-control bg-primary px-3.5 text-ui font-medium text-primary-fg active:scale-[0.97] disabled:opacity-60">
        <Check size={14} />{busy ? "Applying…" : "Apply change"}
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
  return <div className="flex h-9 items-center gap-2 rounded-control border border-border bg-bg-app px-3 text-xs">
    <span className="font-medium text-text">{label}</span>
    <span className="text-text-faint">{detail}</span>
  </div>;
}

function SelectShell({ children }: { children: ReactNode }) {
  return <div className="relative">{children}<ChevronDown aria-hidden="true" size={14}
    className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-text-faint" /></div>;
}

function Warning({ children }: { children: ReactNode }) {
  return <div className="mt-4 flex gap-2 rounded-control border border-warn/20 bg-warn/5 px-3 py-2.5">
    <AlertTriangle size={14} className="mt-0.5 shrink-0 text-warn" />
    <p className="text-[11px] leading-4 text-text-muted">{children}</p>
  </div>;
}
