import { useCallback } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { scopeProjectDir, useAppScope } from "../contexts/ScopeContext";
import type { UndoToastState } from "../components/skills/UndoToast";
import {
  applyPluginOperation,
  previewPluginOperation,
  type PluginInstallRecord,
  type PluginListItem,
  type PluginOperationAction,
  type PluginOperationPreview,
} from "../lib/plugins-api";

export function usePluginOperations(showToast: (toast: UndoToastState | null) => void) {
  const queryClient = useQueryClient();
  const { scope } = useAppScope();
  const projectDir = scopeProjectDir(scope);

  const refresh = useCallback(async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["plugins"] }),
      queryClient.invalidateQueries({ queryKey: ["skills"] }),
      queryClient.invalidateQueries({ queryKey: ["skill-content"] }),
    ]);
  }, [queryClient]);

  const previewOperation = useCallback((
    item: PluginListItem,
    install: PluginInstallRecord,
    action: PluginOperationAction,
  ) => {
    return previewPluginOperation(item.id, action, install, { projectDir, keepData: true });
  }, [projectDir]);

  const applyOperation = useCallback(async (
    preview: PluginOperationPreview,
    keepData: boolean,
  ) => {
    const result = await applyPluginOperation(preview, { projectDir, keepData });
    await refresh();
    const message = preview.action === "uninstall"
      ? `Uninstalled '${preview.displayName}' from ${preview.installScope} scope.`
      : result.changed
        ? `Updated '${preview.displayName}'. Reload plugins to use the new version.`
        : `Checked '${preview.displayName}'. ${lastOutputLine(result.output) || "Claude reported no version change."}`;
    showToast({ message });
    return result;
  }, [projectDir, refresh, showToast]);

  return { previewOperation, applyOperation };
}

function lastOutputLine(output: string): string {
  return output.split("\n").map((line) => line.trim()).filter(Boolean).at(-1)?.slice(0, 180) ?? "";
}
