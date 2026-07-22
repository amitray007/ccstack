import { useCallback, useMemo } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { UndoToastState } from "../components/skills/UndoToast";
import { scopeProjectDir, scopeWriteTarget, useAppScope } from "../contexts/ScopeContext";
import {
  applyAgentSourceState,
  applyAgentState,
  dryRunAgentSourceState,
  dryRunAgentState,
  type AgentListItem,
} from "../lib/agents-api";
import { reverseDiff } from "../lib/skills-api";

export function useAgentControls(showToast: (toast: UndoToastState | null) => void) {
  const queryClient = useQueryClient();
  const { scope } = useAppScope();
  const requestScope = useMemo(() => ({ scope: scopeWriteTarget(scope), projectDir: scopeProjectDir(scope) }), [scope]);
  const refresh = useCallback(() => queryClient.invalidateQueries({ queryKey: ["agents"] }), [queryClient]);

  const toggle = useCallback(async (item: AgentListItem) => {
    const enabled = item.disabled;
    try {
      const { diff } = await dryRunAgentState(item.surface.path, enabled, requestScope);
      const result = await applyAgentState(item.surface.path, diff, requestScope);
      if (result.status === "conflict") throw new Error("conflict");
      await refresh();
      showToast({
        message: `${enabled ? "Enabled" : "Disabled"} '${item.invocationName}'.`,
        onUndo: () => void (async () => {
          try {
            const undo = reverseDiff(diff, `Restore '${item.invocationName}' state`);
            const undoResult = await applyAgentState(item.surface.path, undo, requestScope);
            if (undoResult.status === "conflict") throw new Error("conflict");
            await refresh();
            showToast({ message: `Restored '${item.invocationName}'.` });
          } catch { showToast({ message: `Could not restore '${item.invocationName}'.` }); }
        })(),
      });
    } catch { showToast({ message: `Could not update '${item.invocationName}'.` }); }
  }, [refresh, requestScope, showToast]);

  const setSourceEnabled = useCallback(async (key: string, heading: string, enabled: boolean) => {
    try {
      const { diff, affectedCount = 0 } = await dryRunAgentSourceState(key, enabled, requestScope);
      const result = await applyAgentSourceState(key, diff, requestScope);
      if (result.status === "conflict") throw new Error("conflict");
      await refresh();
      showToast({
        message: `${enabled ? "Enabled" : "Disabled"} ${affectedCount} agent${affectedCount === 1 ? "" : "s"} in '${heading}'.`,
        onUndo: () => void (async () => {
          try {
            const undo = reverseDiff(diff, `Restore '${heading}' agent states`);
            const undoResult = await applyAgentSourceState(key, undo, requestScope);
            if (undoResult.status === "conflict") throw new Error("conflict");
            await refresh();
            showToast({ message: `Restored '${heading}' agent states.` });
          } catch { showToast({ message: `Could not restore '${heading}' agent states.` }); }
        })(),
      });
    } catch { showToast({ message: `Could not update '${heading}' agents.` }); }
  }, [refresh, requestScope, showToast]);

  return { toggle, setSourceEnabled };
}
