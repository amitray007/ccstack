import { useCallback } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { scopeProjectDir, useAppScope } from "../contexts/ScopeContext";
import type { UndoToastState } from "../components/skills/UndoToast";
import {
  applyPluginInstall,
  fetchPluginCatalog,
  previewPluginInstall,
  type PluginInstallPreview,
  type PluginInstallScope,
} from "../lib/plugins-api";

export function usePluginCatalog(enabled: boolean) {
  return useQuery({
    queryKey: ["plugin-catalog"],
    queryFn: fetchPluginCatalog,
    enabled,
  });
}

export function usePluginInstall(showToast: (toast: UndoToastState | null) => void) {
  const queryClient = useQueryClient();
  const { scope } = useAppScope();
  const projectDir = scopeProjectDir(scope);

  const preview = useCallback((pluginId: string, installScope: PluginInstallScope) => {
    return previewPluginInstall(pluginId, installScope, { projectDir });
  }, [projectDir]);

  const apply = useCallback(async (installPreview: PluginInstallPreview) => {
    await applyPluginInstall(installPreview, { projectDir });
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["plugin-catalog"] }),
      queryClient.invalidateQueries({ queryKey: ["plugins"] }),
      queryClient.invalidateQueries({ queryKey: ["skills"] }),
      queryClient.invalidateQueries({ queryKey: ["skill-content"] }),
    ]);
    showToast({
      message: `Installed '${installPreview.displayName}' in ${installPreview.installScope} scope. Start a new session to use it.`,
    });
  }, [projectDir, queryClient, showToast]);

  return { preview, apply };
}
