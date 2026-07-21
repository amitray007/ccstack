import { useEffect, useRef, useState } from "react";

/**
 * Cascade / destructive confirm modal — THREE kinds now, deliberately NOT one generic shape,
 * per skills-rework-critique.md's honesty requirement: "group headers must not be identical."
 *
 *   - kind: "plugin"        — disabling a PLUGIN source is a cross-surface config change
 *     (skills-rework-critique.md's verified finding): disabling `compound-engineering` also
 *     removes 43 agents; `superpowers` 4 hooks; `shopify-plugin` an MCP server. ONE
 *     `enabledPlugins` write, but it silently takes everything else with it — this modal
 *     enumerates every surface the plugin provides before that write happens.
 *
 *   - kind: "personal-bulk" — disabling every personal skill is NOT a plugin enablement flip.
 *     It is N discrete `skillOverrides` writes (one per skill), which is why the copy below
 *     says "N discrete writes" and needs a dry-run diff, not a single-toggle framing. Reusing
 *     the plugin copy here ("this plugin also provides…") would be a straightforward
 *     factual lie for a source that isn't a plugin at all — this was caught in testing
 *     (the modal briefly said "Disable Personal? / This plugin also provides…" verbatim,
 *     which is exactly the bug the critique's honesty rule exists to prevent).
 *
 *   - kind: "skill-delete"  — W4's real, working delete: a single skill directory, destructive
 *     and irreversible (Apple HIG: confirm only for uncommon+irreversible actions — a toggle
 *     gets undo, a file deletion gets a confirm). UNLIKE the two kinds above, this one's
 *     confirm button is NOT a disabled stub — W4 built the write path (skill-crud.ts, routed
 *     through W1's dry-run/apply engine), so Delete here performs a real, applied deletion.
 *     Reusing this modal shell (rather than adding a third modal component) per the unit brief.
 *
 * R1u-b wired the UI only for "plugin"/"personal-bulk" — their writes (enabledPlugins, N
 * skillOverrides writes) are W3/W2's job, still future units, so those two kinds keep their
 * disabled-stub confirm button and explanatory copy unchanged.
 */
export type CascadeConfirmData =
  | {
      kind: "plugin";
      sourceName: string;
      skillCount: number;
      agentCount: number;
      hookCount: number;
      hasMcpServer: boolean;
      commandCount: number;
    }
  | {
      kind: "personal-bulk";
      sourceName: string;
      skillCount: number;
    }
  | {
      kind: "skill-delete";
      skillName: string;
      /** File paths the dry-run diff would remove — shown so the user sees exactly what
       * disappears (a skill with scripts/reference.md removes more than just SKILL.md). */
      filePaths: string[];
      onConfirm: () => Promise<void>;
    };

export function CascadeConfirmModal({
  data,
  onClose,
}: {
  data: CascadeConfirmData | null;
  onClose: () => void;
}) {
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!data) return;
    closeButtonRef.current?.focus();
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [data, onClose]);

  if (!data) return null;

  const isPlugin = data.kind === "plugin";
  const isSkillDelete = data.kind === "skill-delete";
  const title = isPlugin
    ? `Disable ${data.sourceName}?`
    : isSkillDelete
      ? `Delete '${data.skillName}'?`
      : `Disable all ${data.sourceName} skills?`;

  const provides: string[] = [];
  if (isPlugin) {
    if (data.skillCount > 0) provides.push(`${data.skillCount} skill${data.skillCount === 1 ? "" : "s"}`);
    if (data.agentCount > 0) provides.push(`${data.agentCount} agent${data.agentCount === 1 ? "" : "s"}`);
    if (data.hookCount > 0) provides.push(`${data.hookCount} hook${data.hookCount === 1 ? "" : "s"}`);
    if (data.commandCount > 0) provides.push(`${data.commandCount} command${data.commandCount === 1 ? "" : "s"}`);
    if (data.hasMcpServer) provides.push("an MCP server");
  }

  return (
    <div
      className="fixed inset-0 z-dialog flex items-center justify-center bg-black/40"
      onMouseDown={(e) => {
        if (!deleting && e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="cascade-confirm-title"
        aria-describedby="cascade-confirm-desc"
        className="w-[440px] rounded-modal border border-border bg-bg-raised p-5 shadow-[var(--shadow-high)]"
      >
        <h2 id="cascade-confirm-title" className="text-title font-semibold text-text">
          {title}
        </h2>

        {isPlugin ? (
          <>
            <p id="cascade-confirm-desc" className="mt-2 text-ui text-text-muted">
              This plugin also provides, beyond the Skills screen:
            </p>
            <ul className="mt-2 list-inside list-disc text-ui text-text-muted">
              {provides.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
            <p className="mt-3 text-xs text-text-faint">
              Disabling here would silently remove all of it, not just the skills — this is a
              cross-surface config change (one <span className="font-mono">enabledPlugins</span>{" "}
              write) routed through the normal dry-run diff, not a skill toggle.
            </p>
          </>
        ) : isSkillDelete ? (
          <>
            <p id="cascade-confirm-desc" className="mt-2 text-ui text-text-muted">
              This permanently removes {data.filePaths.length} file
              {data.filePaths.length === 1 ? "" : "s"} from disk. This cannot be undone.
            </p>
            <ul className="mt-2 max-h-32 list-inside list-disc overflow-y-auto text-xs text-text-faint">
              {data.filePaths.map((p) => (
                <li key={p} className="truncate font-mono">
                  {p}
                </li>
              ))}
            </ul>
          </>
        ) : (
          <>
            <p id="cascade-confirm-desc" className="mt-2 text-ui text-text-muted">
              This is <span className="font-mono">{data.skillCount}</span> discrete{" "}
              <span className="font-mono">skillOverrides</span> writes, not one plugin-enablement
              flip — there is no single switch that turns off every personal skill at once.
            </p>
            <p className="mt-3 text-xs text-text-faint">
              A bulk operation this size needs a dry-run diff before it applies, same as any
              other multi-file write — you would review exactly which {data.skillCount} entries
              change before anything is written.
            </p>
          </>
        )}

        {!isSkillDelete ? (
          <div className="mt-4 rounded-control border border-border-subtle bg-bg-app px-3 py-2 text-xs text-warn">
            {isPlugin ? (
              <>
                Writing this change ships in a later unit (W3 — plugin enable/disable + the
                dependency guard). This dialog explains the cascade; it does not write{" "}
                <span className="font-mono">enabledPlugins</span> yet.
              </>
            ) : (
              <>
                Writing this change ships in a later unit (W2 — skill toggle, with the dry-run
                diff). This dialog explains the scope; it does not write any{" "}
                <span className="font-mono">skillOverrides</span> yet.
              </>
            )}
          </div>
        ) : deleteError ? (
          <div className="mt-4 rounded-control border border-border-subtle bg-bg-app px-3 py-2 text-xs text-danger">
            {deleteError}
          </div>
        ) : null}

        <div className="mt-4 flex items-center justify-end gap-2">
          <button
            ref={closeButtonRef}
            type="button"
            disabled={deleting}
            onClick={onClose}
            className="h-8 rounded-control border border-border px-3 text-ui text-text-muted hover:border-border-strong hover:text-text disabled:cursor-not-allowed disabled:opacity-60"
          >
            Cancel
          </button>
          {isSkillDelete ? (
            <button
              type="button"
              disabled={deleting}
              onClick={() => {
                setDeleteError(null);
                setDeleting(true);
                data
                  .onConfirm()
                  .then(() => onClose())
                  .catch((err: unknown) => {
                    setDeleteError(err instanceof Error ? err.message : "Delete failed.");
                  })
                  .finally(() => setDeleting(false));
              }}
              className="h-8 rounded-control bg-danger/20 px-3 text-ui font-medium text-danger hover:bg-danger/30 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {deleting ? "Deleting…" : "Delete"}
            </button>
          ) : (
            <button
              type="button"
              disabled
              title="Write paths ship in a later unit — this screen is read-only."
              className="h-8 cursor-not-allowed rounded-control bg-danger/20 px-3 text-ui font-medium text-danger opacity-70"
            >
              {isPlugin ? "Disable plugin" : `Disable ${data.skillCount} skills`}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
