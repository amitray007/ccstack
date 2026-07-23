import { useMemo, useState } from "react";
import { AlertTriangle } from "lucide-react";
import type {
  EditableMcpDefinition,
  McpServerListItem,
} from "../../lib/mcp-api";

function initialDefinition(item: McpServerListItem): EditableMcpDefinition | undefined {
  const definition = item.safeDefinition;
  if (definition.type === "connector" || definition.type === "unknown") return undefined;
  return {
    type: definition.type,
    command: definition.command,
    args: definition.args,
    url: definition.url,
    timeout: definition.timeout ?? null,
    alwaysLoad: definition.alwaysLoad ?? null,
  };
}

function FieldLabel({ children }: { children: string }) {
  return <span className="mb-2 block text-[11px] font-medium uppercase tracking-[0.08em] text-text-faint">{children}</span>;
}

const inputClass = "touch-control h-9 w-full rounded-control border border-border bg-bg-app px-3 text-xs text-text outline-none focus:border-text-faint focus:ring-2 focus:ring-focus";

export function McpEditorForm({
  item,
  draft,
  onCancel,
  onReview,
  busy,
  supportsAdvancedFields = true,
}: {
  item: McpServerListItem;
  draft?: EditableMcpDefinition;
  onCancel: () => void;
  onReview: (definition: EditableMcpDefinition) => void;
  busy: boolean;
  supportsAdvancedFields?: boolean;
}) {
  const initial = useMemo(() => draft ?? initialDefinition(item), [draft, item]);
  const [command, setCommand] = useState(initial?.command ?? "");
  const [url, setUrl] = useState(initial?.url ?? "");
  const [args, setArgs] = useState((initial?.args ?? []).join("\n"));
  const [timeout, setTimeoutValue] = useState(initial?.timeout?.toString() ?? "");
  const [alwaysLoad, setAlwaysLoad] = useState(initial?.alwaysLoad === true ? "true" : initial?.alwaysLoad === false ? "false" : "default");
  const [validation, setValidation] = useState<string | null>(null);

  if (!initial) {
    return <div className="px-4 py-5 text-xs leading-5 text-text-faint">
      This transport cannot be edited with the structured MCP editor yet.
    </div>;
  }

  const submit = () => {
    const parsedTimeout = timeout.trim() ? Number(timeout) : null;
    if (parsedTimeout !== null && (!Number.isInteger(parsedTimeout) || parsedTimeout < 1000)) {
      setValidation("Timeout must be an integer of at least 1000 milliseconds.");
      return;
    }
    if (initial.type === "stdio" && !command.trim()) {
      setValidation("A stdio server requires a command.");
      return;
    }
    if (initial.type !== "stdio" && !url.trim()) {
      setValidation("A remote server requires a URL.");
      return;
    }
    setValidation(null);
    onReview({
      type: initial.type,
      command: initial.type === "stdio" ? command : undefined,
      args: initial.type === "stdio" ? args.split("\n").map((entry) => entry.trim()).filter(Boolean) : undefined,
      url: initial.type === "stdio" ? undefined : url,
      timeout: supportsAdvancedFields ? parsedTimeout : undefined,
      alwaysLoad: supportsAdvancedFields
        ? alwaysLoad === "default" ? null : alwaysLoad === "true"
        : undefined,
    });
  };

  return <div className="min-h-0 flex-1 overflow-y-auto">
    <div className="border-b border-border-subtle bg-bg-raised px-5 py-4">
      <div className="text-ui font-medium text-text">Edit configuration</div>
      <p className="mt-1.5 text-xs leading-5 text-text-faint">{supportsAdvancedFields
        ? "Hidden environment, header, OAuth, and unknown fields are preserved without being sent to this editor."
        : "Claude CLI will replace this simple definition after you review it. Definitions with hidden or unsupported fields remain read-only."}</p>
    </div>
    <div className="space-y-5 px-5 py-5">
      <label className="block">
        <FieldLabel>Transport</FieldLabel>
        <input value={initial.type} readOnly className={`${inputClass} cursor-default text-text-muted`} />
        <span className="mt-2 block text-[11px] leading-4 text-text-faint">Transport is fixed because changing it could discard hidden transport-specific fields.</span>
      </label>

      {initial.type === "stdio" ? <>
        <label className="block">
          <FieldLabel>Command</FieldLabel>
          <input value={command} onChange={(event) => setCommand(event.target.value)} className={inputClass} spellCheck={false} />
        </label>
        <label className="block">
          <FieldLabel>Arguments</FieldLabel>
          <textarea value={args} onChange={(event) => setArgs(event.target.value)} rows={5} spellCheck={false}
            placeholder="One argument per line"
            className="w-full resize-y rounded-control border border-border bg-bg-app px-3 py-2.5 font-mono text-[11px] leading-5 text-text outline-none placeholder:text-text-faint focus:border-text-faint focus:ring-2 focus:ring-focus" />
          <span className="mt-2 block text-[11px] leading-4 text-text-faint">One argument per line. Shell parsing is not applied.</span>
        </label>
      </> : <label className="block">
        <FieldLabel>URL</FieldLabel>
        <input value={url} onChange={(event) => setUrl(event.target.value)} className={`${inputClass} font-mono text-[11px]`} spellCheck={false} />
      </label>}

      {supportsAdvancedFields ? <label className="block">
        <FieldLabel>Tool timeout</FieldLabel>
        <div className="relative">
          <input value={timeout} onChange={(event) => setTimeoutValue(event.target.value.replace(/[^\d]/g, ""))}
            inputMode="numeric" placeholder="Default" className={`${inputClass} pr-10`} />
          <span className="pointer-events-none absolute right-3 top-2.5 text-[11px] text-text-faint">ms</span>
        </div>
      </label> : null}

      {supportsAdvancedFields ? <label className="block">
        <FieldLabel>Always load tools</FieldLabel>
        <select value={alwaysLoad} onChange={(event) => setAlwaysLoad(event.target.value)}
          className={`${inputClass} appearance-none`}>
          <option value="default">Use Claude default</option>
          <option value="true">Yes</option>
          <option value="false">No</option>
        </select>
      </label> : null}

      <div className="flex items-start gap-2.5 rounded-control border border-warn/30 bg-warn/5 px-3 py-2.5 text-xs leading-5 text-warn">
        <AlertTriangle size={14} className="mt-0.5 shrink-0" />
        <span>{initial.type === "stdio"
          ? "Saving a command changes what Claude can execute when this server connects."
          : "Saving a URL changes where Claude sends MCP network requests."}</span>
      </div>
      {validation ? <p role="alert" className="text-xs text-danger">{validation}</p> : null}
    </div>
    <div className="sticky bottom-0 flex items-center justify-end gap-2.5 border-t border-border-subtle bg-bg-app px-5 py-4">
      <button type="button" onClick={onCancel} disabled={busy}
        className="touch-control h-9 min-w-20 rounded-control border border-border px-3.5 text-xs text-text-muted transition-transform duration-150 hover:bg-bg-hover active:scale-[0.97] disabled:opacity-50">Cancel</button>
      <button type="button" onClick={submit} disabled={busy}
        className="touch-control h-9 min-w-32 rounded-control bg-text px-4 text-xs font-medium text-bg-app transition-transform duration-150 active:scale-[0.97] disabled:opacity-50">
        {busy ? "Reviewing…" : "Review changes"}
      </button>
    </div>
  </div>;
}
