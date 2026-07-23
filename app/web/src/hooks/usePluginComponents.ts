import { useQuery } from "@tanstack/react-query";
import { scopeProjectDir, useAppScope } from "../contexts/ScopeContext";
import { fetchPluginComponents } from "../lib/plugins-api";

export function usePluginComponents(pluginId: string) {
  const { scope } = useAppScope();
  const projectDir = scopeProjectDir(scope);
  return useQuery({
    queryKey: ["plugin-components", scope.kind, projectDir ?? null, pluginId],
    queryFn: () => fetchPluginComponents(pluginId, { projectDir }),
  });
}
