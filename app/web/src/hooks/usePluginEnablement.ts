import { useCallback, useMemo } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { scopeProjectDir, scopeWriteTarget, useAppScope } from "../contexts/ScopeContext";
import type { UndoToastState } from "../components/skills/UndoToast";
import {
  applyPluginState,
  dryRunPluginState,
  type PluginListItem,
  type PluginWriteState,
} from "../lib/plugins-api";
import { reverseDiff } from "../lib/skills-api";

export function usePluginEnablement(showToast: (toast: UndoToastState | null) => void) {
  const queryClient = useQueryClient();
  const { scope } = useAppScope();
  const requestScope = useMemo(
    () => ({ scope: scopeWriteTarget(scope), projectDir: scopeProjectDir(scope) }),
    [scope],
  );

  const refresh = useCallback(async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["plugins"] }),
      queryClient.invalidateQueries({ queryKey: ["skills"] }),
    ]);
  }, [queryClient]);

  const applyState = useCallback(async (
    item: PluginListItem,
    state: PluginWriteState,
    opts: { cascade?: boolean } = {},
  ) => {
    const preview = await dryRunPluginState(item.id, state, { ...requestScope, cascade: opts.cascade });
    const result = await applyPluginState(item.id, preview.diff, requestScope);
    if (result.status === "conflict") throw new Error(`${item.displayName} changed elsewhere. Reload and try again.`);
    await refresh();

    const verb = state === "inherit" ? "Restored inherited state for" : state === "enabled" ? "Enabled" : "Disabled";
    const extra = preview.affectedPluginIds.length > 1
      ? ` and ${preview.affectedPluginIds.length - 1} ${state === "enabled" ? "dependency" : "dependent"}${preview.affectedPluginIds.length === 2 ? "" : "s"}`
      : "";
    showToast({
      message: `${verb} '${item.displayName}'${extra}. Reload plugins to update running sessions.`,
      onUndo: () => {
        void (async () => {
          try {
            const undo = reverseDiff(preview.diff, `Restore '${item.id}' plugin state`);
            const undoResult = await applyPluginState(item.id, undo, requestScope);
            if (undoResult.status === "conflict") throw new Error("conflict");
            await refresh();
            showToast({ message: `Restored '${item.displayName}'.`, onUndo: () => {} });
          } catch {
            showToast({ message: `Could not restore '${item.displayName}'.`, onUndo: () => {} });
          }
        })();
      },
    });
    return preview;
  }, [refresh, requestScope, showToast]);

  return { applyState, requestScope };
}
