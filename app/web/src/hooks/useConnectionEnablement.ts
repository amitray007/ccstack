import { useCallback } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { scopeProjectDir, useAppScope } from "../contexts/ScopeContext";
import type { UndoToastState } from "../components/skills/UndoToast";
import { applyPluginState, dryRunPluginState } from "../lib/plugins-api";
import { reverseDiff } from "../lib/skills-api";

export interface ConnectionToggleItem {
  pluginId: string;
  pluginDisplayName: string;
  installScope: "user" | "project" | "local" | "managed";
  effectiveEnabled: boolean;
  canToggle: boolean;
}

const AFFECTED_QUERY_ROOTS = [
  "plugins",
  "skills",
  "commands",
  "agents",
  "workflows",
  "mcp",
  "lsp",
  "monitors",
  "channels",
] as const;

export function useConnectionEnablement(
  kind: "monitor" | "channel",
  showToast: (toast: UndoToastState | null) => void,
) {
  const queryClient = useQueryClient();
  const { scope } = useAppScope();
  const projectDir = scopeProjectDir(scope);

  const refresh = useCallback(async () => {
    await Promise.all(AFFECTED_QUERY_ROOTS.map((queryKey) =>
      queryClient.invalidateQueries({ queryKey: [queryKey] })
    ));
  }, [queryClient]);

  const toggle = useCallback(async (item: ConnectionToggleItem) => {
    if (!item.canToggle || item.installScope === "managed") return;
    const state = item.effectiveEnabled ? "disabled" : "enabled";
    try {
      const preview = await dryRunPluginState(item.pluginId, state, {
        scope: item.installScope,
        projectDir,
      });
      const result = await applyPluginState(item.pluginId, preview.diff, {
        scope: item.installScope,
        projectDir,
      });
      if (result.status === "conflict") throw new Error("The plugin changed after review.");
      await refresh();
      const timing = kind === "monitor"
        ? "Running monitors continue until their session ends."
        : "Channel availability changes in new sessions.";
      showToast({
        message: `${state === "enabled" ? "Enabled" : "Disabled"} '${item.pluginDisplayName}' as a whole plugin. ${timing}`,
        onUndo: () => {
          void (async () => {
            try {
              const undo = reverseDiff(preview.diff, `Restore '${item.pluginId}' plugin state`);
              const undoResult = await applyPluginState(item.pluginId, undo, {
                scope: item.installScope as "user" | "project" | "local",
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
      showToast({
        message: error instanceof Error ? error.message : "Could not change this plugin.",
        onUndo: () => {},
      });
    }
  }, [kind, projectDir, refresh, showToast]);

  return { toggle };
}
