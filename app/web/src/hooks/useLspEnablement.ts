import { useCallback } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { scopeProjectDir, useAppScope } from "../contexts/ScopeContext";
import type { UndoToastState } from "../components/skills/UndoToast";
import type { LspServerListItem } from "../lib/lsp-api";
import { applyPluginState, dryRunPluginState } from "../lib/plugins-api";
import { reverseDiff } from "../lib/skills-api";

const AFFECTED_QUERY_ROOTS = [
  "lsp",
  "plugins",
  "skills",
  "commands",
  "agents",
  "workflows",
  "mcp",
] as const;

export function useLspEnablement(showToast: (toast: UndoToastState | null) => void) {
  const queryClient = useQueryClient();
  const { scope } = useAppScope();
  const projectDir = scopeProjectDir(scope);

  const refresh = useCallback(async () => {
    await Promise.all(AFFECTED_QUERY_ROOTS.map((queryKey) =>
      queryClient.invalidateQueries({ queryKey: [queryKey] })
    ));
  }, [queryClient]);

  const toggle = useCallback(async (item: LspServerListItem) => {
    if (!item.canToggle || item.installScope === "managed") return;
    const writeScope = item.installScope;
    const state = item.effectiveEnabled ? "disabled" : "enabled";
    try {
      const preview = await dryRunPluginState(item.pluginId, state, {
        scope: writeScope,
        projectDir,
      });
      const result = await applyPluginState(item.pluginId, preview.diff, {
        scope: writeScope,
        projectDir,
      });
      if (result.status === "conflict") throw new Error("The plugin changed after the preview.");
      await refresh();
      showToast({
        message: `${state === "enabled" ? "Enabled" : "Disabled"} '${item.pluginDisplayName}' as a whole plugin. Its LSP definitions update in new sessions.`,
        onUndo: () => {
          void (async () => {
            try {
              const undo = reverseDiff(preview.diff, `Restore '${item.pluginId}' plugin state`);
              const undoResult = await applyPluginState(item.pluginId, undo, {
                scope: writeScope,
                projectDir,
              });
              if (undoResult.status === "conflict") throw new Error("conflict");
              await refresh();
              showToast({ message: `Restored '${item.pluginDisplayName}'.`, onUndo: () => {} });
            } catch {
              showToast({ message: `Could not restore '${item.pluginDisplayName}'.`, onUndo: () => {} });
            }
          })();
        },
      });
    } catch (error) {
      const detail = error instanceof Error ? error.message : "Could not change this plugin.";
      showToast({
        message: `${detail} Open Plugins to review dependencies or managed policy.`,
        onUndo: () => {},
      });
    }
  }, [projectDir, refresh, showToast]);

  return { toggle };
}
