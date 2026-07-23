import { useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowRight,
  Braces,
  Check,
  FileKey2,
  LockKeyhole,
  Network,
  ShieldCheck,
  ShieldOff,
  Terminal,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { scopeProjectDir, useAppScope } from "../../contexts/ScopeContext";
import { useModalFocus } from "../../hooks/useModalFocus";
import type { EditableSettingsScope } from "../../lib/hooks-api";
import {
  applyPermissionOperation,
  previewPermissionOperation,
  type PermissionMutationOperation,
  type PermissionsInventory,
} from "../../lib/permissions-api";
import {
  addCommonCredentialProtection,
  asSandboxObject,
  commonCredentialCoverage,
  permissionSandboxEffects,
  readSandboxBoolean,
  readSandboxStringList,
  resolveSandboxPath,
  sandboxFindings,
  setSandboxBoolean,
  setSandboxStringList,
  unknownSandboxFields,
  type SandboxFinding,
  type SandboxObject,
} from "../../lib/sandbox-safety";
import {
  applySettingsMutation,
  previewSettingsMutation,
  type SettingsInventory,
  type SettingsMutationOperation,
} from "../../lib/settings-api";
import type { SettingsMutationPreview } from "../../lib/settings-operations-api";
import { SettingsReview } from "./SettingsReview";

const ESCAPE_CHECKPOINT_RULE = "Bash(dangerouslyDisableSandbox:true)";

export function SandboxSafetyCard({ inventory, permissions, onConfigure, onOpenPermissions }: {
  inventory: SettingsInventory;
  permissions?: PermissionsInventory;
  onConfigure: () => void;
  onOpenPermissions: () => void;
}) {
  const item = inventory.settings.find((setting) => setting.key === "sandbox");
  const effective = asSandboxObject(item?.value);
  const configured = item !== undefined;
  const findings = sandboxFindings(effective);
  const permissionEffects = permissionSandboxEffects(permissions?.rules ?? []);
  const enabled = readSandboxBoolean(effective, "enabled");
  const strict = effective.allowUnsandboxedCommands === false;
  const topFindings = findings.filter((finding) => finding.level !== "ok").slice(0, 2);

  return <section className="mb-4 overflow-hidden rounded-panel border border-border-subtle bg-bg-raised">
    <div className="flex flex-wrap items-start gap-3 px-4 py-3.5">
      <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-control ${
        enabled ? "bg-ok/10 text-ok" : "bg-warn/10 text-warn"
      }`}>
        {enabled ? <ShieldCheck size={16} /> : <ShieldOff size={16} />}
      </span>
      <div className="min-w-[220px] flex-1">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <h2 className="text-ui font-medium text-text">Bash sandbox safety</h2>
          <StatusPill tone={enabled ? "ok" : "warn"}>{enabled ? "Enabled" : "Not enabled"}</StatusPill>
          {strict ? <StatusPill tone="ok">Strict</StatusPill> : <StatusPill tone="neutral">Escape available</StatusPill>}
        </div>
        <p className="mt-1 text-xs leading-5 text-text-faint">
          Constrains Bash subprocesses only. Read, Edit, and Write tools remain governed by Permissions.
        </p>
      </div>
      <button type="button" onClick={onConfigure}
        className="touch-control flex h-9 shrink-0 items-center gap-1.5 rounded-control border border-border px-3.5 text-ui font-medium text-text-muted hover:border-border-strong hover:text-text active:scale-[0.97]">
        {configured ? "Review safety" : "Configure"} <ArrowRight size={13} />
      </button>
    </div>
    <div className="grid border-t border-border-subtle min-[720px]:grid-cols-3">
      <SafetySummary
        icon={<Terminal size={13} />}
        label="Unsandboxed commands"
        value={`${readSandboxStringList(effective, null, "excludedCommands").length} excluded`}
      />
      <button type="button" onClick={onOpenPermissions}
        className="touch-control flex min-h-14 items-center gap-2 border-border-subtle px-4 text-left hover:bg-bg-hover min-[720px]:border-l active:scale-[0.998]">
        <LockKeyhole size={13} className="shrink-0 text-text-faint" />
        <span>
          <span className="block text-[10px] uppercase tracking-[0.1em] text-text-faint">Permission effects</span>
          <span className="mt-0.5 block text-xs text-text-muted">{permissionEffects.length} feed the sandbox</span>
        </span>
      </button>
      <SafetySummary
        icon={<FileKey2 size={13} />}
        label="Credential coverage"
        value={credentialSummary(effective)}
      />
    </div>
    {topFindings.length ? <div className="border-t border-border-subtle px-4 py-3">
      <div className="grid gap-2 min-[720px]:grid-cols-2">
        {topFindings.map((finding) => <FindingRow key={finding.title} finding={finding} />)}
      </div>
    </div> : null}
  </section>;
}

export function SandboxSafetyModal({ open, inventory, permissions, onClose }: {
  open: boolean;
  inventory: SettingsInventory;
  permissions?: PermissionsInventory;
  onClose: () => void;
}) {
  const { scope } = useAppScope();
  const projectDir = scopeProjectDir(scope);
  const queryClient = useQueryClient();
  const dialogRef = useRef<HTMLDivElement>(null);
  const initialFocusRef = useRef<HTMLButtonElement>(null);
  const [target, setTarget] = useState<EditableSettingsScope>(
    scope.kind === "project" ? "project" : "user",
  );
  const [mode, setMode] = useState<"guided" | "json">("guided");
  const [draft, setDraft] = useState("{}");
  const [preview, setPreview] = useState<ReviewState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const item = inventory.settings.find((setting) => setting.key === "sandbox");
  const source = item?.sources.find((entry) => entry.scope === target);
  const sourceFile = inventory.files.find((file) => file.scope === target);
  const sourcePath = source?.path ?? sourceFile?.path ?? "";
  const sourceSeed = JSON.stringify(asSandboxObject(source?.value), null, 2);
  const sandbox = parseSandbox(draft);
  const initial = sourceSeed;
  const dirty = sandbox !== null && stableJson(sandbox) !== stableJson(parseSandbox(initial) ?? {});
  const unknown = sandbox ? unknownSandboxFields(sandbox) : [];
  const effects = permissionSandboxEffects(permissions?.rules ?? []);
  const checkpointExists = permissions?.rules.some((rule) =>
    rule.active && rule.bucket === "ask" && rule.rule === ESCAPE_CHECKPOINT_RULE
  ) ?? false;
  const homeDir = inferHomeDir(inventory);

  useEffect(() => {
    if (!open) return;
    setTarget(scope.kind === "project" ? "project" : "user");
    setMode("guided");
    setPreview(null);
    setError(null);
  }, [open, scope.kind]);
  useEffect(() => {
    if (!open) return;
    setDraft(sourceSeed);
    setPreview(null);
    setError(null);
  }, [open, sourceSeed, target]);
  useModalFocus({
    open,
    dialogRef,
    initialFocusRef,
    onClose,
    canClose: !busy,
  });

  const draftFindings = useMemo(
    () => sandbox ? sandboxFindings(sandbox) : [],
    [sandbox],
  );

  if (!open) return null;

  function update(next: SandboxObject) {
    setDraft(JSON.stringify(next, null, 2));
    setError(null);
  }

  async function reviewSandbox() {
    if (!sandbox || !dirty || busy) return;
    setBusy(true);
    setError(null);
    try {
      const operation: SettingsMutationOperation = {
        action: "set",
        scope: target,
        key: "sandbox",
        value: sandbox,
      };
      setPreview({
        kind: "sandbox",
        preview: await previewSettingsMutation(operation, projectDir),
      });
    } catch (reason) {
      setError(errorMessage(reason, "Could not prepare the sandbox change."));
    } finally {
      setBusy(false);
    }
  }

  async function reviewCheckpoint() {
    if (checkpointExists || busy) return;
    setBusy(true);
    setError(null);
    try {
      const operation: PermissionMutationOperation = {
        action: "create",
        scope: target,
        bucket: "ask",
        rule: ESCAPE_CHECKPOINT_RULE,
      };
      setPreview({
        kind: "permission",
        preview: await previewPermissionOperation(operation, projectDir),
      });
    } catch (reason) {
      setError(errorMessage(reason, "Could not prepare the escape checkpoint."));
    } finally {
      setBusy(false);
    }
  }

  async function apply() {
    if (!preview || busy) return;
    setBusy(true);
    setError(null);
    try {
      if (preview.kind === "sandbox") {
        await applySettingsMutation(preview.preview, projectDir);
      } else {
        await applyPermissionOperation(preview.preview, projectDir);
      }
      await queryClient.invalidateQueries();
      onClose();
    } catch (reason) {
      setError(errorMessage(reason, "Could not apply this change."));
    } finally {
      setBusy(false);
    }
  }

  return <div
    className="fixed inset-0 z-[var(--z-dialog)] flex items-center justify-center bg-black/40 p-4"
    onMouseDown={(event) => {
      if (!busy && event.target === event.currentTarget) onClose();
    }}
  >
    <div
      ref={dialogRef}
      role="dialog"
      tabIndex={-1}
      aria-modal="true"
      aria-labelledby="sandbox-safety-title"
      className="flex min-h-0 flex-col overflow-hidden rounded-modal border border-border bg-bg-raised shadow-[var(--shadow-high)]"
      style={{
        maxHeight: "min(860px, calc(100vh - 32px))",
        width: "min(900px, calc(100vw - 32px))",
      }}
    >
      <div className="flex items-start gap-3 border-b border-border-subtle px-5 py-4">
        <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-control bg-bg-active text-text-muted">
          <ShieldCheck size={16} />
        </span>
        <div className="min-w-0 flex-1">
          <h2 id="sandbox-safety-title" className="text-title font-semibold text-text">Bash sandbox safety</h2>
          <p className="mt-1 text-xs leading-5 text-text-faint">
            Edit one scope opinion without dropping advanced fields. Changes apply to new Bash calls, but ccstack cannot verify the runtime boundary.
          </p>
        </div>
      </div>

      {preview ? preview.kind === "sandbox" ? <SettingsReview
          preview={preview.preview}
          busy={busy}
          error={error}
          onBack={() => { setPreview(null); setError(null); }}
          onApply={() => void apply()}
        /> : <SettingsReview
          preview={preview.preview}
          busy={busy}
          error={error}
          onBack={() => { setPreview(null); setError(null); }}
          onApply={() => void apply()}
        /> : <>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            {scope.kind === "project" ? <ScopeTabs
              target={target}
              onChange={(next) => setTarget(next)}
            /> : <div className="rounded-control border border-border-subtle px-3 py-2 text-xs text-text-muted">
              Global · User settings
            </div>}
            <div className="grid grid-cols-2 rounded-control border border-border bg-bg-app p-0.5">
              <ModeButton
                buttonRef={initialFocusRef}
                active={mode === "guided"}
                onClick={() => setMode("guided")}
                icon={<ShieldCheck size={13} />}
              >
                Guided
              </ModeButton>
              <ModeButton active={mode === "json"} onClick={() => setMode("json")} icon={<Braces size={13} />}>
                Advanced JSON
              </ModeButton>
            </div>
          </div>

          <div className="mb-4 rounded-control border border-border-subtle bg-bg-app px-3 py-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium text-text-muted">Writing {scopeLabel(target)}</span>
              <span className="font-mono text-[10px] text-text-faint">{unknown.length} advanced {unknown.length === 1 ? "field" : "fields"} preserved</span>
            </div>
            <div className="mt-1 break-all font-mono text-[10px] leading-4 text-text-faint">{sourcePath}</div>
          </div>

          {mode === "json" ? <div>
            <label htmlFor="sandbox-json" className="mb-1.5 flex items-center gap-2 text-xs text-text-faint">
              <Braces size={13} /> Exact scope value
            </label>
            <textarea
              id="sandbox-json"
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              spellCheck={false}
              className="min-h-[420px] w-full resize-y rounded-control border border-border bg-bg-app px-3 py-2.5 font-mono text-xs leading-5 text-text focus:border-border-strong focus:outline-none"
            />
            {!sandbox ? <p role="alert" className="mt-2 text-xs leading-5 text-danger">
              Enter a valid JSON object. Arrays and scalar values are not valid sandbox settings.
            </p> : null}
            {unknown.length ? <p className="mt-2 text-[11px] leading-5 text-text-faint">
              Preserved outside the guided form: <span className="font-mono">{unknown.join(", ")}</span>
            </p> : null}
          </div> : sandbox ? <div className="space-y-4">
            <section className="rounded-panel border border-border-subtle">
              <SectionHeading icon={<Terminal size={14} />} title="Execution posture"
                detail="The sandbox limits what Bash can touch after a command is allowed to run." />
              <div className="grid gap-px bg-border-subtle min-[680px]:grid-cols-2">
                <ToggleField
                  label="Enable Bash sandbox"
                  detail="Constrain Bash subprocesses with the configured boundary."
                  checked={readSandboxBoolean(sandbox, "enabled")}
                  onChange={(value) => update(setSandboxBoolean(sandbox, "enabled", value))}
                />
                <ToggleField
                  label="Strict sandbox mode"
                  detail="Block the dangerouslyDisableSandbox escape hatch."
                  checked={sandbox.allowUnsandboxedCommands === false}
                  onChange={(value) => update(setSandboxBoolean(sandbox, "allowUnsandboxedCommands", !value))}
                />
                <ToggleField
                  label="Auto-allow sandboxed Bash"
                  detail="Skip permission prompts only when the command stays sandboxed."
                  checked={readSandboxBoolean(sandbox, "autoAllowBashIfSandboxed")}
                  onChange={(value) => update(setSandboxBoolean(sandbox, "autoAllowBashIfSandboxed", value))}
                />
                <ToggleField
                  label="Fail if unavailable"
                  detail="Prevent startup instead of falling back when isolation is unavailable."
                  checked={readSandboxBoolean(sandbox, "failIfUnavailable")}
                  onChange={(value) => update(setSandboxBoolean(sandbox, "failIfUnavailable", value))}
                />
              </div>
              <div className="border-t border-border-subtle p-3.5">
                <ListField
                  id="sandbox-excluded"
                  label="Commands excluded from the sandbox"
                  detail="One executable name per line. Every entry runs outside the sandbox and merges across scopes."
                  tone="danger"
                  value={readSandboxStringList(sandbox, null, "excludedCommands")}
                  onChange={(values) => update(setSandboxStringList(sandbox, null, "excludedCommands", values))}
                />
              </div>
            </section>

            <section className="rounded-panel border border-border-subtle">
              <SectionHeading icon={<FileKey2 size={14} />} title="Filesystem boundary"
                detail="Sandbox paths use / for absolute paths and resolve bare paths from the settings source." />
              <div className="grid gap-4 p-3.5 min-[720px]:grid-cols-2">
                <PathListField
                  id="sandbox-allow-write"
                  label="Allow writes"
                  detail="Widens the default write boundary."
                  tone="warn"
                  values={readSandboxStringList(sandbox, "filesystem", "allowWrite")}
                  sourcePath={sourcePath}
                  target={target}
                  projectDir={projectDir}
                  homeDir={homeDir}
                  onChange={(values) => update(setSandboxStringList(sandbox, "filesystem", "allowWrite", values))}
                />
                <PathListField
                  id="sandbox-deny-read"
                  label="Deny reads"
                  detail="Protect secrets that are readable by default."
                  values={readSandboxStringList(sandbox, "filesystem", "denyRead")}
                  sourcePath={sourcePath}
                  target={target}
                  projectDir={projectDir}
                  homeDir={homeDir}
                  onChange={(values) => update(setSandboxStringList(sandbox, "filesystem", "denyRead", values))}
                />
                <PathListField
                  id="sandbox-deny-write"
                  label="Deny writes"
                  detail="Blocks writes inside otherwise writable areas."
                  values={readSandboxStringList(sandbox, "filesystem", "denyWrite")}
                  sourcePath={sourcePath}
                  target={target}
                  projectDir={projectDir}
                  homeDir={homeDir}
                  onChange={(values) => update(setSandboxStringList(sandbox, "filesystem", "denyWrite", values))}
                />
                <div className="rounded-control border border-border-subtle bg-bg-app px-3 py-3">
                  <div className="flex items-center gap-2 text-xs font-medium text-text">
                    <FileKey2 size={13} className="text-text-faint" /> Common credential protection
                  </div>
                  <p className="mt-1 text-[11px] leading-5 text-text-faint">
                    Adds deny entries for SSH, AWS credentials, and common token environment variables. Existing entries remain unchanged.
                  </p>
                  <div className="mt-2 text-[11px] text-text-muted">{credentialSummary(sandbox)}</div>
                  <button type="button" onClick={() => update(addCommonCredentialProtection(sandbox))}
                    className="touch-control mt-3 flex h-9 items-center gap-1.5 rounded-control border border-border px-3 text-xs text-text-muted hover:border-border-strong hover:text-text active:scale-[0.97]">
                    <Check size={13} /> Protect common credentials
                  </button>
                </div>
              </div>
            </section>

            <section className="rounded-panel border border-border-subtle">
              <SectionHeading icon={<Network size={14} />} title="Network boundary"
                detail="Permission WebFetch rules and these domains combine into the final boundary." />
              <div className="grid gap-4 p-3.5 min-[720px]:grid-cols-2">
                <ListField
                  id="sandbox-allowed-domains"
                  label="Allowed domains"
                  detail="Widens network access. One domain per line."
                  tone="warn"
                  value={readSandboxStringList(sandbox, "network", "allowedDomains")}
                  onChange={(values) => update(setSandboxStringList(sandbox, "network", "allowedDomains", values))}
                />
                <ListField
                  id="sandbox-denied-domains"
                  label="Denied domains"
                  detail="Explicitly blocks matching network destinations."
                  value={readSandboxStringList(sandbox, "network", "deniedDomains")}
                  onChange={(values) => update(setSandboxStringList(sandbox, "network", "deniedDomains", values))}
                />
              </div>
            </section>

            <section className="rounded-panel border border-border-subtle">
              <SectionHeading icon={<LockKeyhole size={14} />} title="Permission-derived effects"
                detail="These active permission rules also alter the sandbox. They are not duplicated into this JSON." />
              {effects.length ? <div className="divide-y divide-border-subtle">
                {effects.map((effect, index) => <div key={`${effect.rule}:${index}`}
                  className="grid gap-1 px-3.5 py-2.5 text-xs min-[620px]:grid-cols-[120px_minmax(0,1fr)_100px]">
                  <span className={effect.kind.endsWith("allow") ? "text-warn" : "text-ok"}>
                    {permissionEffectLabel(effect.kind)}
                  </span>
                  <span className="min-w-0 break-all font-mono text-[11px] text-text-muted">{effect.value}</span>
                  <span className="text-text-faint min-[620px]:text-right">{effect.sourceLabel}</span>
                </div>)}
              </div> : <div className="px-3.5 py-4 text-xs text-text-faint">
                No active Edit, Read, or WebFetch rules currently feed the sandbox.
              </div>}
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border-subtle bg-bg-app px-3.5 py-3">
                <div className="min-w-[220px] flex-1">
                  <div className="text-xs font-medium text-text-muted">
                    {checkpointExists ? "Unsandboxed retry checkpoint is active" : "Require approval before unsandboxed retries"}
                  </div>
                  <div className="mt-0.5 font-mono text-[10px] text-text-faint">{ESCAPE_CHECKPOINT_RULE}</div>
                </div>
                <button type="button" disabled={checkpointExists || busy} onClick={() => void reviewCheckpoint()}
                  className="touch-control h-9 rounded-control border border-border px-3 text-xs text-text-muted hover:border-border-strong hover:text-text active:scale-[0.97] disabled:cursor-default disabled:opacity-55">
                  {checkpointExists ? "Already protected" : "Review permission"}
                </button>
              </div>
            </section>

            <section className="rounded-panel border border-border-subtle px-3.5 py-3">
              <div className="text-[10px] font-medium uppercase tracking-[0.1em] text-text-faint">Draft opinion checks</div>
              <div className="mt-2 grid gap-2 min-[680px]:grid-cols-2">
                {draftFindings.slice(0, 6).map((finding) => <FindingRow key={finding.title} finding={finding} />)}
              </div>
            </section>
          </div> : null}

          {error ? <p role="alert" className="mt-3 text-xs leading-5 text-danger">{error}</p> : null}
        </div>
        <div className="flex flex-none items-center justify-between gap-3 border-t border-border-subtle px-5 py-3">
          <p className="max-w-[520px] text-[11px] leading-4 text-text-faint max-[620px]:hidden">
            Review shows the exact file diff. Advanced fields are preserved, but runtime behavior is not automatically probed.
          </p>
          <div className="ml-auto flex gap-2">
            <button type="button" disabled={busy} onClick={onClose}
              className="touch-control h-9 rounded-control border border-border px-3.5 text-ui text-text-muted active:scale-[0.97] disabled:opacity-60">
              Cancel
            </button>
            <button type="button" disabled={!sandbox || !dirty || busy} onClick={() => void reviewSandbox()}
              className="touch-control h-9 rounded-control bg-primary px-3.5 text-ui font-medium text-primary-fg active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50">
              {busy ? "Preparing…" : "Review sandbox"}
            </button>
          </div>
        </div>
      </>}
    </div>
  </div>;
}

type ReviewState =
  | {
      kind: "sandbox";
      preview: SettingsMutationPreview<SettingsMutationOperation>;
    }
  | {
      kind: "permission";
      preview: SettingsMutationPreview<PermissionMutationOperation>;
    };

function ToggleField({ label, detail, checked, onChange }: {
  label: string;
  detail: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return <label className="flex min-h-[76px] cursor-pointer items-start gap-3 bg-bg-raised px-3.5 py-3">
    <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)}
      className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--color-primary)]" />
    <span>
      <span className="block text-xs font-medium text-text">{label}</span>
      <span className="mt-1 block text-[11px] leading-4 text-text-faint">{detail}</span>
    </span>
  </label>;
}

function ListField({ id, label, detail, value, tone = "neutral", onChange }: {
  id: string;
  label: string;
  detail: string;
  value: string[];
  tone?: "neutral" | "warn" | "danger";
  onChange: (value: string[]) => void;
}) {
  return <div>
    <label htmlFor={id} className={`block text-xs font-medium ${
      tone === "danger" ? "text-danger" : tone === "warn" ? "text-warn" : "text-text"
    }`}>{label}</label>
    <p className="mt-1 text-[11px] leading-4 text-text-faint">{detail}</p>
    <textarea id={id} value={value.join("\n")}
      onChange={(event) => onChange(lines(event.target.value))}
      spellCheck={false}
      placeholder="None"
      className="mt-2 min-h-20 w-full resize-y rounded-control border border-border bg-bg-app px-3 py-2 font-mono text-[11px] leading-5 text-text placeholder:text-text-faint focus:border-border-strong focus:outline-none" />
  </div>;
}

function PathListField({ id, label, detail, values, tone = "neutral", sourcePath, target, projectDir, homeDir, onChange }: {
  id: string;
  label: string;
  detail: string;
  values: string[];
  tone?: "neutral" | "warn";
  sourcePath: string;
  target: EditableSettingsScope;
  projectDir?: string;
  homeDir?: string;
  onChange: (value: string[]) => void;
}) {
  return <div>
    <ListField id={id} label={label} detail={detail} value={values} tone={tone} onChange={onChange} />
    {values.length ? <div className="mt-2 space-y-1">
      {values.map((value) => <div key={value} className="rounded border border-border-subtle bg-bg-app px-2 py-1">
        <div className="truncate font-mono text-[10px] text-text-faint" title={resolveSandboxPath(value, sourcePath, target, projectDir, homeDir)}>
          → {resolveSandboxPath(value, sourcePath, target, projectDir, homeDir)}
        </div>
      </div>)}
    </div> : null}
  </div>;
}

function SectionHeading({ icon, title, detail }: { icon: ReactNode; title: string; detail: string }) {
  return <div className="flex items-start gap-2.5 border-b border-border-subtle px-3.5 py-3">
    <span className="mt-0.5 text-text-faint">{icon}</span>
    <div>
      <h3 className="text-xs font-medium text-text">{title}</h3>
      <p className="mt-1 text-[11px] leading-4 text-text-faint">{detail}</p>
    </div>
  </div>;
}

const ModeButton = function ModeButton({ active, onClick, icon, children, buttonRef }: {
  active: boolean;
  onClick: () => void;
  icon: ReactNode;
  children: ReactNode;
  buttonRef?: RefObject<HTMLButtonElement | null>;
}) {
  return <button ref={buttonRef} type="button" aria-pressed={active} onClick={onClick}
    className={`touch-control flex h-8 items-center gap-1.5 rounded-[5px] px-3 text-xs font-medium active:scale-[0.98] ${
      active ? "bg-bg-active text-text" : "text-text-faint hover:text-text-muted"
    }`}>
    {icon} {children}
  </button>;
};

function ScopeTabs({ target, onChange }: {
  target: EditableSettingsScope;
  onChange: (target: "project" | "local") => void;
}) {
  return <div className="grid grid-cols-2 rounded-control border border-border bg-bg-app p-0.5">
    {(["project", "local"] as const).map((option) => <button
      key={option}
      type="button"
      aria-pressed={target === option}
      onClick={() => onChange(option)}
      className={`touch-control h-8 rounded-[5px] px-3 text-xs font-medium active:scale-[0.98] ${
        target === option ? "bg-bg-active text-text" : "text-text-faint hover:text-text-muted"
      }`}
    >
      {option === "project" ? "Project · shared" : "Local · private"}
    </button>)}
  </div>;
}

function SafetySummary({ icon, label, value }: { icon: ReactNode; label: string; value: string }) {
  return <div className="flex min-h-14 items-center gap-2 border-border-subtle px-4 min-[720px]:border-l first:border-l-0">
    <span className="shrink-0 text-text-faint">{icon}</span>
    <span>
      <span className="block text-[10px] uppercase tracking-[0.1em] text-text-faint">{label}</span>
      <span className="mt-0.5 block text-xs text-text-muted">{value}</span>
    </span>
  </div>;
}

function FindingRow({ finding }: { finding: SandboxFinding }) {
  const tone = finding.level === "danger" ? "text-danger"
    : finding.level === "warn" ? "text-warn"
      : finding.level === "ok" ? "text-ok"
        : "text-text-faint";
  return <div className="flex items-start gap-2 rounded-control border border-border-subtle bg-bg-app px-3 py-2">
    {finding.level === "ok"
      ? <ShieldCheck size={13} className={`mt-0.5 shrink-0 ${tone}`} />
      : <AlertTriangle size={13} className={`mt-0.5 shrink-0 ${tone}`} />}
    <span>
      <span className={`block text-[11px] font-medium ${tone}`}>{finding.title}</span>
      <span className="mt-0.5 block text-[10px] leading-4 text-text-faint">{finding.detail}</span>
    </span>
  </div>;
}

function StatusPill({ tone, children }: { tone: "ok" | "warn" | "neutral"; children: ReactNode }) {
  const style = tone === "ok" ? "border-ok/30 text-ok"
    : tone === "warn" ? "border-warn/30 text-warn"
      : "border-border text-text-faint";
  return <span className={`rounded border px-1.5 py-0.5 text-[9px] uppercase tracking-wide ${style}`}>{children}</span>;
}

function parseSandbox(value: string) {
  try {
    const parsed = JSON.parse(value) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? parsed as SandboxObject
      : null;
  } catch {
    return null;
  }
}

function lines(value: string) {
  return value.split("\n").map((line) => line.trim()).filter(Boolean);
}

function stableJson(value: SandboxObject) {
  return JSON.stringify(value);
}

function credentialSummary(sandbox: SandboxObject) {
  const coverage = commonCredentialCoverage(sandbox);
  return `${coverage.protectedFiles.length}/2 files · ${coverage.protectedEnvVars.length}/4 env vars`;
}

function permissionEffectLabel(kind: ReturnType<typeof permissionSandboxEffects>[number]["kind"]) {
  return {
    "write-allow": "Allows writes",
    "read-deny": "Denies reads",
    "write-deny": "Denies writes",
    "domain-allow": "Allows domain",
    "domain-deny": "Denies domain",
  }[kind];
}

function scopeLabel(scope: EditableSettingsScope) {
  return scope === "user" ? "Global" : scope === "project" ? "Project" : "Local";
}

function inferHomeDir(inventory: SettingsInventory) {
  const userPath = inventory.files.find((file) => file.scope === "user")?.path
    ?? inventory.settings.flatMap((item) => item.sources).find((source) => source.scope === "user")?.path;
  return userPath?.match(/^\/Users\/[^/]+/)?.[0] ?? userPath?.match(/^\/home\/[^/]+/)?.[0];
}

function errorMessage(reason: unknown, fallback: string) {
  return reason instanceof Error ? reason.message : fallback;
}
